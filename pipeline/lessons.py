"""Lessons: places where the book argues from an energy it never shows (a more stable cation, a better leaving
group, a lower barrier), calculated. Each lessons/<id>/lesson.toml names its molecules by SMILES and its paths: one
path per option the book weighs, each a row of levels, each level a sum of molecules. Every level is an energy
relative to the lesson's zero, the first level of the first path, so all paths share one scale; with
`zero = "each"`, each path starts from its own first level (a series of separate reactions, such as acidities).
Every level of a path must hold the same atoms and charge as the level its energy is measured from.

Usage: uv run pipeline/lessons.py [lesson-id ...] [--force]

Each molecule is calculated as on the scheme pages (pipeline/species.py: RDKit starts, g-xTB minimum, orbitals), at
the lesson's level: g-xTB in water (ALPB) unless the lesson says `solvent = "gas"`. ReShiki draws each molecule and
its MO diagram, and one placed energy profile per path. Output, in site/public/data/lessons/:
- species/<key>/: as species/<key>/ for the schemes; the key adds the level to the SMILES hash.
- <id>/lesson.json: the spec with each level's energy and molecule keys; <id>/profile-<n>.rsk/.svg/.png.
- index.json: every lesson's id, title, chapter and section, for the chapter lists.
"""

import json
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


def key(smiles: str, solvent: str | None, uhf: int | None = None) -> str:
    return f"{species.key(smiles)}-{solvent or 'gas'}" + ("" if uhf is None else f"-u{uhf}")


def molecule(entry: str | dict) -> tuple[str, int | None]:
    """A [molecules] entry: a SMILES, or {smiles, unpaired} to set the unpaired electrons (0: a singlet carbene)."""
    return (entry, None) if isinstance(entry, str) else (entry["smiles"], entry.get("unpaired"))


def calculated(todo: dict[str, tuple[str, str | None, int | None]], force: bool) -> dict[str, dict]:
    """Each molecule's numbers (species.calculate), from SPECIES/<key>/molecule.json when already done."""
    done: dict[str, dict] = {}

    def one(item: tuple[str, tuple[str, str | None, int | None]]) -> tuple[str, dict]:
        k, (smiles, solvent, uhf) = item
        saved = SPECIES / k / "molecule.json"
        if saved.exists() and not force:
            return k, json.loads(saved.read_text())
        try:
            s = species.calculate(k, smiles, solvent, SPECIES, WORK / "species", uhf)
        except RuntimeError as err:
            print(f"  ! {smiles}: {str(err)[-300:]}", flush=True)
            return k, {"input_smiles": smiles, "error": str(err).splitlines()[0][:200]}
        s["name"] = species.name(s["smiles"])
        (SPECIES / k / "molecule.json").write_text(json.dumps(s, ensure_ascii=False, indent=1) + "\n")
        return k, s

    with ThreadPoolExecutor(4) as pool:
        done.update(pool.map(one, todo.items()))
    return done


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
    """ReShiki's placed energy profile of one path: its levels, joined in order, with a 3D model at each."""
    last = len(levels) - 1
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
                "energy_kcal": lv["kcal"],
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
    chosen = {i: s for i, s in specs.items() if not only or i in only}

    problems = [f"{lid}: {m}" for lid, spec in chosen.items() for m in unbalanced(spec)]
    if problems:
        sys.exit(
            "Levels that do not hold the same atoms and charge cannot share an energy scale:\n" + "\n".join(problems)
        )

    todo: dict[str, tuple[str, str | None, int | None]] = {}
    for spec in chosen.values():
        for entry in spec["molecules"].values():
            smiles, uhf = molecule(entry)
            todo[key(smiles, level_of(spec), uhf)] = (smiles, level_of(spec), uhf)
    print(f"{len(chosen)} lessons, {len(todo)} molecules", flush=True)
    mols = calculated(todo, force)

    version = json.loads(build.run(build.cli("info")))["versions"]["app"]
    mcp = build.Mcp(OUT)
    try:
        for k, s in mols.items():
            if "error" in s or ((SPECIES / k / "mo.rsk").exists() and not force):
                continue
            try:
                species.drawings_of(mcp, k, s["smiles"], SPECIES)
                models.species(mcp, k, s, SPECIES)
            except RuntimeError as err:  # a drawing that fails leaves the numbers and orbitals usable
                print(f"  ! drawing {s['smiles']}: {str(err)[-200:]}", flush=True)

        for lid, spec in chosen.items():
            out = OUT / lid
            shutil.rmtree(out, ignore_errors=True)
            out.mkdir(parents=True)
            solvent = level_of(spec)
            names = {n: key(*molecule(e)[:1], solvent, molecule(e)[1]) for n, e in spec["molecules"].items()}
            failed = [n for n, k in names.items() if "error" in mols[k]]
            hartree = {n: mols[k].get("energy_hartree", 0.0) for n, k in names.items()}
            paths: list[dict] = []
            for n, path in enumerate(spec["paths"], 1):
                first = (path if spec.get("zero") == "each" else spec["paths"][0])["levels"][0]["molecules"]
                zero = sum(hartree[m] for m in first)
                levels: list[dict] = [
                    {**lv, "keys": [names[m] for m in lv["molecules"]],
                     "kcal": None if failed else round((sum(hartree[m] for m in lv["molecules"]) - zero) * build.HARTREE_KCAL, 1)}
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
                "level": f"g-xTB, {'water (ALPB)' if solvent else 'gas phase'}",
                "molecules": {n: names[n] for n in spec["molecules"]},
                "failed": failed,
                "paths": paths,
                "reshiki_version": version,
            }
            (out / "lesson.json").write_text(json.dumps(lesson, ensure_ascii=False, indent=1) + "\n")
            print(
                f"== {lid}: "
                + "; ".join(
                    f"{p['name']}: " + ", ".join(f"{lv['label']} {lv['kcal']}" for lv in p["levels"]) for p in paths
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
