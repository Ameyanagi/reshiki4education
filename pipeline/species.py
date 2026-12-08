"""Every molecule of the problem schemes (examples/ch*.toml), calculated: a g-xTB minimum, its canonical orbitals,
and ReShiki drawings of its structure and orbital energies. Run after pipeline/examples.py.

Usage: uv run pipeline/species.py [--force]

ReShiki's CLI has no SMILES-to-3D step, so RDKit embeds a few conformers (ETKDG, MMFF); g-xTB optimizes the
lowest three and keeps the lowest. Ions and zwitterions are calculated in water (ALPB), other molecules in the gas phase. A
structure whose bonds change on optimization is dropped. A salt is calculated without its counter-ion.

Output, in site/public/data/species/:
- <key>/ (key: a hash of the canonical SMILES): input.xyz, structure.xyz, orbitals.json, structure.rsk/.svg
  (the 2D drawing) and mo.rsk/.svg (ReShiki's MO diagram).
- species.json: per key the SMILES, name, formula, charge, energy, frontier orbitals and view; per scheme its
  species keys and, for a balanced scheme of uncharged molecules (all in the gas phase), the reaction energy.
Molecules already calculated are kept unless --force.
"""

import hashlib
import json
import math
import random
import shutil
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import build
import drawings
import models
from rdkit import Chem, rdBase
from rdkit.Chem import Descriptors, rdDistGeom, rdForceFieldHelpers, rdMolDescriptors

import molecules

rdBase.DisableLog("rdApp.*")
ROOT = build.ROOT
DATA = ROOT / "site" / "public" / "data"
OUT = DATA / "species"
WORK = ROOT / "work" / "species"
TRIED = 3  # MMFF conformers optimized with g-xTB


def species_of(m: str | dict) -> str:
    return m if isinstance(m, str) else m["smiles"]


def key(smiles: str) -> str:
    return hashlib.sha256(Chem.MolToSmiles(Chem.MolFromSmiles(smiles)).encode()).hexdigest()[:12]


def charged(mol: Chem.Mol) -> bool:
    """An ion, or a zwitterion: a charged atom with no opposite charge next to it (a nitro group is neither)."""
    return Chem.GetFormalCharge(mol) != 0 or any(
        a.GetFormalCharge() and not any(n.GetFormalCharge() * a.GetFormalCharge() < 0 for n in a.GetNeighbors())
        for a in mol.GetAtoms()
    )


def xyz_text(mol: Chem.Mol, conf: int) -> str:
    """The start as XYZ, each atom nudged by up to 0.05 Å: RDKit makes some molecules exactly linear (a carbene, a
    vinyl anion), and the optimizer would stay on that symmetric saddle point."""
    rng = random.Random(conf)
    lines = Chem.MolToXYZBlock(mol, confId=conf).splitlines()
    atoms = [
        f"{el} " + " ".join(f"{float(v) + rng.uniform(-0.05, 0.05):.6f}" for v in xyz)
        for el, *xyz in (line.split() for line in lines[2:])
    ]
    return "\n".join([*lines[:2], *atoms]) + "\n"


def calculate(
    k: str,
    smiles: str,
    solvent: str | None | bool = True,
    out_root: Path = OUT,
    work_root: Path = WORK,
    uhf: int | None = None,
) -> dict:
    """The lowest g-xTB minimum of the largest fragment, its orbitals and its numbers; raises if it fails.
    `solvent`: True picks water for ions and zwitterions and the gas phase otherwise; a name or None fixes it.
    A radical is calculated with its unpaired electrons (`uhf` overrides the count, e.g. 0 for a singlet carbene);
    a single atom gets a single-point energy."""
    work = work_root / k
    work.mkdir(parents=True, exist_ok=True)
    frags = Chem.GetMolFrags(Chem.MolFromSmiles(smiles), asMols=True)
    mol = Chem.AddHs(max(frags, key=lambda f: f.GetNumHeavyAtoms()))
    charge = Chem.GetFormalCharge(mol)
    ionic = charged(mol)
    water = ("water" if ionic else None) if solvent is True else solvent or None
    uhf = Descriptors.NumRadicalElectrons(mol) if uhf is None else uhf
    single = mol.GetNumAtoms() == 1
    if single:
        conf = Chem.Conformer(1)
        ids = [mol.AddConformer(conf, assignId=True)]
    else:
        ids = list(rdDistGeom.EmbedMultipleConfs(mol, 12, randomSeed=7))
        if not ids:
            ids = list(rdDistGeom.EmbedMultipleConfs(mol, 4, randomSeed=7, useRandomCoords=True))
    if not ids:
        raise RuntimeError("RDKit could not embed it")
    energies = (
        [e for _, e in rdForceFieldHelpers.MMFFOptimizeMoleculeConfs(mol, maxIters=2000)]
        if not single and rdForceFieldHelpers.MMFFHasAllMoleculeParams(mol)
        else [0.0] * len(ids)
    )
    order = sorted(range(len(ids)), key=lambda i: energies[i])[:TRIED]
    bonded = {tuple(sorted((b.GetBeginAtomIdx(), b.GetEndAtomIdx()))) for b in mol.GetBonds()}
    options = [
        "--method", "gxtb", "--charge", str(charge),
        *(["--uhf", str(uhf)] if uhf else []), *(["--solvent", water] if water else []), "--threads", "2",
    ]  # fmt: skip
    best = None
    for n, i in enumerate(order):
        start = work / f"start-{n}.xyz"
        start.write_text(xyz_text(mol, ids[i]))
        if single:
            value = json.loads(build.run(build.cli("calculate", "--task", "energy", *options, str(start))))["value"]
            value["optimization"] = {"converged": True, "xyz": start.read_text()}
        else:
            value = json.loads(build.run(build.cli("calculate", "--task", "optimize", *options, str(start))))["value"]
        if not value["optimization"]["converged"]:
            continue
        atoms = [line.split()[:4] for line in value["optimization"]["xyz"].strip().splitlines()[2:]]
        if bonds(atoms) != bonded:
            continue
        if best is None or value["energy_hartree"] < best[0]["energy_hartree"]:
            best = (value, start)
    if best is None:
        raise RuntimeError("no start kept its bonds on optimization")
    value, start = best
    out = out_root / k
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    shutil.copy(start, out / "input.xyz")
    atoms = molecules.parse(value["optimization"]["xyz"])
    molecules.write_xyz(out / "structure.xyz", atoms, value["energy_hartree"], "g-xTB minimum")
    orb = build.orbitals(out / "structure.xyz", charge, water, uhf)
    (out / "orbitals.json").write_text(json.dumps(orb, separators=(",", ":")))
    homo = orb["homo"]
    return {
        "smiles": Chem.MolToSmiles(Chem.RemoveHs(mol)),
        "input_smiles": smiles,
        "fragment": len(frags) > 1,
        "formula": rdMolDescriptors.CalcMolFormula(mol),
        "charge": charge,
        "atoms": mol.GetNumAtoms(),
        "level": f"g-xTB, {'water (ALPB)' if water else 'gas phase'}",
        **({"unpaired": uhf} if uhf else {}),
        "energy_hartree": value["energy_hartree"],
        "dipole_debye": None if charge or single else round(value["dipole_debye"], 2),
        "homo_ev": orb["energies_ev"][homo],
        "lumo_ev": orb["energies_ev"][homo + 1] if homo + 1 < len(orb["energies_ev"]) else None,
        "gap_ev": round(value["homo_lumo_gap_ev"], 2) if value.get("homo_lumo_gap_ev") is not None else None,
        "view": [1.0, 0.0, 0.0, 0.0] if single else molecules.view(atoms),
        "commands": [
            f"reshiki --cli calculate --task {'energy' if single else 'optimize'} --method gxtb{f' --charge {charge}' if charge else ''}{f' --uhf {uhf}' if uhf else ''}{f' --solvent {water}' if water else ''} input.xyz",
            f"reshiki --cli calc --task orbitals --method gxtb{f' --charge {charge}' if charge else ''}{f' --uhf {uhf}' if uhf else ''}{f' --alpb {water} --solvent-correction gfn2' if water else ''} structure.xyz",
        ],
    }


def bonds(atoms: list[list[str]]) -> set[tuple[int, int]]:
    """Pairs of atoms closer than 1.25 times the sum of their covalent radii."""
    xyz = [[float(v) for v in a[1:4]] for a in atoms]
    reach = lambda i, j: 1.25 * (drawings.RADII[atoms[i][0]] + drawings.RADII[atoms[j][0]])
    return {
        (i, j) for i in range(len(atoms)) for j in range(i + 1, len(atoms)) if math.dist(xyz[i], xyz[j]) < reach(i, j)
    }


def name(smiles: str) -> str | None:
    try:
        return json.loads(build.run(build.cli("name", "--smiles", smiles, "--json")))["value"]["name"]
    except RuntimeError:
        return None


def drawings_of(mcp: build.Mcp, k: str, smiles: str, out_root: Path = OUT) -> None:
    """structure.rsk/.svg: the molecule as ReShiki draws it from SMILES; mo.rsk/.svg: its MO diagram."""
    out = out_root / k
    mol = {"smiles": smiles, "label": "", "coefficient": 1, "rotation": 0, "compact": False}
    proposal = {
        "explanation": "",
        "replace_ids": [],
        "molecules": [mol],
        "reactions": [],
        "sketch": None,
        "composition": {"arrangement": "rows", "columns": 1, "width_pt": 540, "preserve_details": True},
    }
    handle = mcp.tool("compose", {"proposal": proposal, "style_document": None})["value"]["document"]
    drawings.save(mcp, handle, out, "structure", ("rsk", "svg"))
    drawings.mo_diagram(mcp, json.loads((out / "orbitals.json").read_text()), out, "mo")
    (out / "mo.png").unlink()
    # Text kept as text: a tenth of the size of outlined glyphs, for a figure shown on the page.
    build.run(build.cli("convert", str(out / "mo.rsk"), "-o", str(out / "mo.svg"), "--svg-text", "live", "--force"))


def atoms_of(smiles: str) -> Counter:
    mol = Chem.AddHs(Chem.MolFromSmiles(smiles))
    return Counter(a.GetSymbol() for a in mol.GetAtoms())


def main() -> None:
    force = "--force" in sys.argv
    examples = json.loads((DATA / "examples" / "examples.json").read_text())
    index = OUT / "species.json"
    old = json.loads(index.read_text())["species"] if index.exists() and not force else {}
    wanted = {key(species_of(m)): species_of(m) for e in examples for m in e["reactants"] + e["products"]}
    todo = {k: s for k, s in wanted.items() if k not in old or not (OUT / k / "orbitals.json").exists()}
    print(f"{len(wanted)} species, {len(todo)} to calculate", flush=True)

    def one(item: tuple[str, str]) -> tuple[str, dict]:
        k, smiles = item
        try:
            return k, calculate(k, smiles)
        except RuntimeError as err:
            print(f"  ! {smiles}: {str(err)[-300:]}", flush=True)
            return k, {"input_smiles": smiles, "error": str(err).splitlines()[0][:200]}

    with ThreadPoolExecutor(4) as pool:
        done = dict(pool.map(one, todo.items()))
    species = {k: old[k] for k in wanted if k in old and k not in done} | done
    mcp = build.Mcp(OUT)
    try:
        for k, s in species.items():
            if "error" not in s and (k in done or not (OUT / k / "mo.rsk").exists()):
                drawings_of(mcp, k, s["smiles"])
                models.species(mcp, k, s)  # structure.rsk and input.rsk: the drawing with the 3D model
            if k in done and "error" not in s:
                s["name"] = name(s["smiles"])
    finally:
        mcp.close()
    for stale in {p.name for p in OUT.iterdir() if p.is_dir()} - set(species):
        shutil.rmtree(OUT / stale)

    schemes = {}
    for e in examples:
        sides = {side: [key(species_of(m)) for m in e[side]] for side in ("reactants", "products")}
        entry: dict = {**sides}
        keys = sides["reactants"] + sides["products"]
        calculated = all("error" not in species[k] for k in keys)
        balanced = sum((atoms_of(species_of(m)) for m in e["reactants"]), Counter()) == sum(
            (atoms_of(species_of(m)) for m in e["products"]), Counter()
        )
        neutral = not any(charged(Chem.MolFromSmiles(species_of(m))) for m in e["reactants"] + e["products"])
        if calculated and balanced and neutral and not any(species[k]["fragment"] for k in keys):
            energy = lambda ks: sum(species[k]["energy_hartree"] for k in ks)
            entry["reaction_kcal"] = round(
                (energy(sides["products"]) - energy(sides["reactants"])) * build.HARTREE_KCAL, 1
            )
        schemes[e["id"]] = entry
    index.write_text(json.dumps({"species": species, "schemes": schemes}, ensure_ascii=False, indent=1) + "\n")
    failed = [s["input_smiles"] for s in species.values() if "error" in s]
    print(f"{len(species) - len(failed)} calculated, {len(failed)} failed: {failed}")
    print(f"{sum('reaction_kcal' in s for s in schemes.values())} schemes with a reaction energy")


if __name__ == "__main__":
    main()
