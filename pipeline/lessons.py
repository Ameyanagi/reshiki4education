"""Lessons: places where the book argues from an energy it never shows (a more stable cation, a better leaving
group, a lower barrier), calculated. Each lessons/<id>/lesson.toml names its molecules by SMILES and its paths: one
path per option the book weighs, each a row of levels, each level a sum of molecules. Every level is an energy
relative to the lesson's zero, the first level of the first path, so all paths share one scale; with
`zero = "each"`, each path starts from its own first level (a series of separate reactions, such as acidities).
Every level of a path must hold the same atoms and charge as the level its energy is measured from.

Usage: uv run pipeline/lessons.py [lesson-id ...] [--force] [--check]

Each molecule is calculated as on the scheme pages (pipeline/species.py: RDKit starts, g-xTB minimum, orbitals), at
the lesson's level: g-xTB in water (ALPB) unless the lesson says `solvent = "gas"`, from `conformers` force-field
starts (default 3), with g-xTB frequencies for the free energy. Each level gets ΔE (electronic) and ΔG (298.15 K;
each solute at 1 M, water at 55.5 M in a water lesson; 1 atm in the gas phase). ReShiki draws each molecule and
its MO diagram, and one placed energy profile per path. --check only validates the specs. Output, in
site/public/data/lessons/:
- species/<key>/: as species/<key>/ for the schemes; the key adds the level to the SMILES hash.
- <id>/lesson.json: the spec with each level's energy and molecule keys; <id>/profile-<n>.rsk/.svg/.png.
- index.json: every lesson's id, title, chapter and section, for the chapter lists.
"""

import hashlib
import json
import math
import re
import shutil
import sys
import tomllib
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import build
import drawings
import models
import species
from rdkit import Chem

ROOT = build.ROOT
OUT = ROOT / "site" / "public" / "data" / "lessons"
SPECIES = OUT / "species"
WORK = ROOT / "work" / "lessons"


def level_of(spec: dict) -> str | None:
    return None if spec.get("solvent") == "gas" else spec.get("solvent", "water")


def key(smiles: str, solvent: str | None, uhf: int | None = None, start: str | None = None) -> str:
    return (
        f"{species.key(smiles)}-{solvent or 'gas'}"
        + ("" if uhf is None else f"-u{uhf}")
        + ("" if start is None else f"-x{hashlib.sha256(start.encode()).hexdigest()[:6]}")
    )


# Standard states for ΔG: g-xTB's free energies are for an ideal gas at 1 atm. A solute at 1 M is RT ln(24.46)
# higher; water as the solvent (55.5 M) RT ln(1361) higher.
RT = 0.0019872 * 298.15  # kcal/mol
TO_1M = RT * math.log(24.46)
TO_WATER = RT * math.log(24.46 * 55.5)
DRAWN = ("structure.rsk", "structure.svg", "input.rsk", "mo.rsk", "mo.svg")
ORBITAL = re.compile(r"^(HOMO|LUMO)([+−-]\d+)?$")


def molecule(entry: str | dict) -> tuple[str, int | None]:
    """A [molecules] entry: a SMILES, or {smiles, unpaired, label, xyz}: `unpaired` sets the unpaired electrons
    (0: a singlet carbene), `label` the short name students see (the systematic name otherwise), `xyz` a file in
    the lesson's folder to start from instead of RDKit's structures (a chosen chair, an amide's cis form, a
    hydrogen-bonded pair, whose SMILES then has several parts)."""
    return (entry, None) if isinstance(entry, str) else (entry["smiles"], entry.get("unpaired"))


def start_of(entry: str | dict, lid: str) -> str | None:
    return None if isinstance(entry, str) or "xyz" not in entry else (ROOT / "lessons" / lid / entry["xyz"]).read_text()


def key_of(entry: str | dict, lid: str, solvent: str | None) -> str:
    return key(*molecule(entry)[:1], solvent, molecule(entry)[1], start_of(entry, lid))


Todo = dict[str, tuple[str, str | None, int | None, int, str | None]]  # key → smiles, solvent, uhf, tried, start


def calculated(todo: Todo, force: bool) -> dict[str, dict]:
    """Each molecule's numbers (species.calculate), from SPECIES/<key>/molecule.json when already done from as
    many starts; a saved molecule without frequencies gets them."""
    done: dict[str, dict] = {}

    def one(item: tuple[str, tuple[str, str | None, int | None, int, str | None]]) -> tuple[str, dict]:
        k, (smiles, solvent, uhf, tried, start) = item
        saved = SPECIES / k / "molecule.json"
        s = json.loads(saved.read_text()) if saved.exists() and not force else None
        try:
            if s is None or s.get("tried", species.TRIED) < tried:
                s = species.calculate(
                    k, smiles, solvent, SPECIES, WORK / "species", uhf, tried, frequencies=True, start=start
                )
                s["name"] = species.name(s["smiles"])
            elif "gibbs_correction_hartree" not in s:
                mol = Chem.AddHs(Chem.MolFromSmiles(smiles))
                options = species.options_of(s["charge"], s.get("unpaired", 0), solvent)
                s |= species.thermo(SPECIES / k / "structure.xyz", options, mol.GetNumAtoms() == 1)
            else:
                return k, s
        except RuntimeError as err:
            print(f"  ! {smiles}: {str(err)[-300:]}", flush=True)
            return k, {"input_smiles": smiles, "error": str(err).splitlines()[0][:200]}
        saved.write_text(json.dumps(s, ensure_ascii=False, indent=1) + "\n")
        return k, s

    with ThreadPoolExecutor(4) as pool:
        done.update(pool.map(one, todo.items()))
    return done


def problems(spec: dict, lid: str) -> list[str]:
    """What is wrong with a spec before anything is calculated: a SMILES RDKit cannot read, or with several parts
    and no start structure; a start structure whose atoms are not the SMILES'; an undefined or unused molecule; an
    orbital name the page cannot show; a configuration (E/Z, or one of two or more stereocentres) left open without
    a start structure; an unbalanced level."""
    out = []
    mols = spec["molecules"]
    for n, e in mols.items():
        smiles = molecule(e)[0]
        mol = Chem.MolFromSmiles(smiles)
        xyz = None if isinstance(e, str) else e.get("xyz")
        if mol is None or ("." in smiles and not xyz):
            out.append(f"{n}: {smiles} is not one molecule RDKit can read (several parts need an xyz start)")
            continue
        if xyz:
            path = ROOT / "lessons" / lid / xyz
            lines = path.read_text().strip().splitlines()[2:] if path.exists() else []
            if sorted(line.split()[0] for line in lines) != sorted(a.GetSymbol() for a in Chem.AddHs(mol).GetAtoms()):
                out.append(f"{n}: {xyz} is missing, or its atoms are not those of {smiles} with hydrogens")
            continue
        # A ring fixes its own double bonds and a three-membered ring its two centres' relative configuration.
        found = [
            f for f in Chem.FindPotentialStereo(mol)
            if not (f.type == Chem.StereoType.Bond_Double and mol.GetBondWithIdx(f.centeredOn).IsInRing())
            and not (f.type == Chem.StereoType.Atom_Tetrahedral and mol.GetRingInfo().IsAtomInRingOfSize(f.centeredOn, 3))
        ]  # fmt: skip
        open_ = [f for f in found if f.specified != Chem.StereoSpecified.Specified]
        if any(f.type == Chem.StereoType.Bond_Double for f in open_) or (open_ and len(found) > 1):
            out.append(f"{n}: {smiles} leaves a configuration open (give E/Z, or every stereocentre)")
    used = {m for p in spec["paths"] for lv in p["levels"] for m in lv["molecules"]}
    out += [f"{m}: used in a level but not in [molecules]" for m in sorted(used - set(mols))]
    out += [f"{m}: in [molecules] but in no level" for m in sorted(set(mols) - used)]
    for o in spec.get("orbitals", []):
        if o["molecule"] not in mols or not ORBITAL.match(o["orbital"]):
            out.append(f"orbital {o['molecule']} {o['orbital']}: no such molecule, or not HOMO/LUMO(±n)")
    if spec.get("winner") and spec["winner"] not in [p["name"] for p in spec["paths"]]:
        out.append(f"winner {spec['winner']}: not a path name")
    return out if out else unbalanced(spec)


def unbalanced(spec: dict) -> list[str]:
    """Levels whose atoms or charge differ from their path's first level, or, with one zero for all paths
    (the default; `zero = "each"` gives each path its own), from the first path's first level."""

    def content(parts: list[str]) -> tuple:
        atoms, charge = Counter(), 0
        for n in parts:
            mol = Chem.AddHs(Chem.MolFromSmiles(molecule(spec["molecules"][n])[0]))
            atoms += Counter(a.GetSymbol() for a in mol.GetAtoms())
            charge += Chem.GetFormalCharge(mol)
        return tuple(sorted(atoms.items())), charge

    out = []
    ref = content(spec["paths"][0]["levels"][0]["molecules"])
    for path in spec["paths"]:
        start = content(path["levels"][0]["molecules"]) if spec.get("zero") == "each" else ref
        out += [f"{path['name']}: {lv['label']}" for lv in path["levels"] if content(lv["molecules"]) != start]
    return out


def side_by_side(keys: list[str]) -> list[dict]:
    """The molecules of one level in one frame, each shifted along x past the one before."""
    atoms: list[dict] = []
    for k in keys:
        orb = json.loads((SPECIES / k / "orbitals.json").read_text())
        mine = orb["atoms"]
        if atoms:
            shift = max(a["xyz"][0] for a in atoms) + 2.5 - min(a["xyz"][0] for a in mine)
            mine = [{"el": a["el"], "xyz": [a["xyz"][0] + shift, *a["xyz"][1:]]} for a in mine]
        atoms += mine
    return atoms


def profile(mcp: build.Mcp, levels: list[dict], mols: dict[str, dict], out, stem: str) -> None:
    """ReShiki's placed energy profile of one path: its levels, joined in order, with a 3D model at each, in ΔE
    from the path's first level (ReShiki's profiles start at zero)."""
    last = len(levels) - 1
    base = levels[0]["kcal"]
    states = []
    for i, lv in enumerate(levels):
        atoms = side_by_side(lv["keys"])
        charge = sum(mols[k]["charge"] for k in lv["keys"])
        multiplicity = 1 + sum(mols[k].get("unpaired", 0) for k in lv["keys"])
        kind = "reactant" if i == 0 else "product" if i == last else "intermediate"
        states.append(
            {
                "kind": kind,
                "label": lv["label"],
                "energy_kcal": round(lv["kcal"] - base, 1),
                "geometry": drawings.model(atoms, charge, [], [], False, multiplicity),
            }
        )
    steps = [{"from": i, "to": i + 1, "transition": None} for i in range(last)]
    view = drawings.flat_view(side_by_side(levels[0]["keys"]))
    content = {
        "source": None, "source_key": "0" * 64, "linked": False, "method": "g-xTB", "energy_kind": "electronic",
        "unit": "kcal_per_mol", "states": states, "steps": steps, "models": "at_levels", "rotation": view,
    }  # fmt: skip
    drawings.placed_figure(mcp, "energy_profile", "energy_profile", content, (130.0 * len(states), 240.0), out, stem)


def main() -> None:
    force = "--force" in sys.argv
    only = [a for a in sys.argv[1:] if not a.startswith("--")]
    specs = {f.parent.name: tomllib.loads(f.read_text()) for f in sorted(ROOT.glob("lessons/*/lesson.toml"))}
    if unknown := set(only) - set(specs):
        sys.exit(f"No lessons/<id>/lesson.toml for: {', '.join(sorted(unknown))}")
    chosen = {i: s for i, s in specs.items() if not only or i in only}

    found = [f"{lid}: {m}" for lid, spec in chosen.items() for m in problems(spec, lid)]
    if found:
        sys.exit("Fix these first (every level must hold the same atoms and charge as its zero):\n" + "\n".join(found))
    if "--check" in sys.argv:
        print(f"{len(chosen)} lessons checked")
        return

    todo: Todo = {}
    for lid, spec in chosen.items():
        for entry in spec["molecules"].values():
            smiles, uhf = molecule(entry)
            k = key_of(entry, lid, level_of(spec))
            tried = max(spec.get("conformers", species.TRIED), todo[k][3] if k in todo else 0)
            todo[k] = (smiles, level_of(spec), uhf, tried, start_of(entry, lid))
    print(f"{len(chosen)} lessons, {len(todo)} molecules", flush=True)
    mols = calculated(todo, force)
    for k, (smiles, _solvent, _uhf, _tried, start) in todo.items():
        xyz = SPECIES / k / "structure.xyz"
        if "error" not in mols[k] and xyz.exists() and start is None:
            atoms = [line.split()[:4] for line in xyz.read_text().strip().splitlines()[2:]]
            if not species.stereo_kept(Chem.AddHs(Chem.MolFromSmiles(smiles)), atoms):
                print(
                    f"  ! {smiles}: the saved structure lost a configuration of the SMILES; rerun with --force",
                    flush=True,
                )
        if mols[k].get("imaginary"):
            print(
                f"  ! {smiles}: {mols[k]['imaginary']} imaginary frequencies (lowest {mols[k]['lowest_cm1']} cm-1)",
                flush=True,
            )

    version = json.loads(build.run(build.cli("info")))["versions"]["app"]
    mcp = build.Mcp(OUT)
    try:
        for k, s in mols.items():
            if "error" in s or (all((SPECIES / k / f).exists() for f in DRAWN) and not force):
                continue
            try:
                species.drawings_of(mcp, k, s["smiles"], SPECIES)
                models.species(mcp, k, s, SPECIES)
            except RuntimeError as err:  # a drawing that fails leaves the numbers and orbitals usable
                print(f"  ! drawing {s['smiles']}: {str(err)[-200:]}", flush=True)

        for lid, spec in chosen.items():
            out = OUT / f"{lid}.tmp"  # replaces OUT/<id> only once complete
            shutil.rmtree(out, ignore_errors=True)
            out.mkdir(parents=True)
            solvent = level_of(spec)
            names = {n: key_of(e, lid, solvent) for n, e in spec["molecules"].items()}
            failed = [n for n, k in names.items() if "error" in mols[k]]
            # Each molecule's energy in kcal/mol: electronic, and free in the lesson's standard states.
            e_kcal = {n: mols[k].get("energy_hartree", 0.0) * build.HARTREE_KCAL for n, k in names.items()}
            g_kcal = {
                n: e_kcal[n] + mols[k].get("gibbs_correction_hartree", 0.0) * build.HARTREE_KCAL
                + (0.0 if not solvent else TO_WATER if solvent == "water" and mols[k].get("smiles") == "O" else TO_1M)
                for n, k in names.items()
            }  # fmt: skip

            def rel(energy: dict[str, float], level: list[str], first: list[str]) -> float:
                return round(sum(energy[m] for m in level) - sum(energy[m] for m in first), 1) + 0.0  # + 0.0: no -0.0

            paths: list[dict] = []
            for n, path in enumerate(spec["paths"], 1):
                first = (path if spec.get("zero") == "each" else spec["paths"][0])["levels"][0]["molecules"]
                levels: list[dict] = [
                    {**lv, "keys": [names[m] for m in lv["molecules"]],
                     "kcal": None if failed else rel(e_kcal, lv["molecules"], first),
                     "g": None if failed else rel(g_kcal, lv["molecules"], first)}
                    for lv in path["levels"]
                ]  # fmt: skip
                stem = f"profile-{n}"
                if not failed and len(levels) > 1:
                    try:
                        profile(mcp, levels, mols, out, stem)
                    except RuntimeError as err:
                        print(f"  ! {lid} {stem}: {str(err)[-300:]}", flush=True)
                        stem = None
                paths.append({**path, "levels": levels, "profile": stem if not failed and len(levels) > 1 else None})
            lesson = {
                **{k: v for k, v in spec.items() if k not in ("molecules", "paths")},
                "id": lid,
                "level": f"g-xTB, {f'{solvent} (ALPB)' if solvent else 'gas phase'}",
                "molecules": {n: names[n] for n in spec["molecules"]},
                "labels": {n: e["label"] for n, e in spec["molecules"].items() if isinstance(e, dict) and "label" in e},
                "failed": failed,
                "paths": paths,
                "reshiki_version": version,
            }
            (out / "lesson.json").write_text(json.dumps(lesson, ensure_ascii=False, indent=1) + "\n")
            shutil.rmtree(OUT / lid, ignore_errors=True)
            out.rename(OUT / lid)
            print(
                f"== {lid} (ΔE / ΔG): "
                + "; ".join(
                    f"{p['name']}: " + ", ".join(f"{lv['label']} {lv['kcal']} / {lv['g']}" for lv in p["levels"])
                    for p in paths
                ),
                flush=True,
            )
    finally:
        mcp.close()

    index = [
        {k: json.loads((OUT / i / "lesson.json").read_text()).get(k) for k in ("id", "title", "chapter", "section", "section_title", "openstax", "order")}
        for i in specs if (OUT / i / "lesson.json").exists()
    ]  # fmt: skip
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n")
    if only:  # a partial run leaves other lessons' molecules alone
        return
    used = {
        k
        for i in specs
        if (OUT / i / "lesson.json").exists()
        for k in json.loads((OUT / i / "lesson.json").read_text())["molecules"].values()
    }
    for stale in {p.name for p in SPECIES.iterdir() if p.is_dir()} - used if SPECIES.exists() else set():
        shutil.rmtree(SPECIES / stale)


if __name__ == "__main__":
    main()
