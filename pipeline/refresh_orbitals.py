"""Recalculate orbitals and IBOs for existing XYZs without rerunning geometry or path searches.

Do not pair a changed wavefunction with old figures, orbital captions or energies. If a check fails,
inspect that structure and regenerate the affected chemistry before publishing.
"""

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import build
import lessons
import species

DATA = species.DATA


def refresh(item: tuple[Path, dict]) -> None:
    path, meta = item
    old = json.loads(path.read_text())
    solvent = "water" if "water" in meta["level"] else None
    single = path.name == "orbitals.json"
    xyz = "structure" if single else path.stem.removeprefix("orbitals-")
    new = build.orbitals(path.with_name(f"{xyz}.xyz"), meta.get("charge", 0), solvent,
                         meta.get("unpaired", 0), localize=single)
    for field in ("atoms", "shells", "energy_hartree", "homo", "energies_ev", "occupations", "coefficients"):
        if new[field] != old[field]:
            raise ValueError(f"{path}: {field} changed")
    if single:
        if "ibo_warning" in new:
            print(f"  ! {path}: {new['ibo_warning']}", flush=True)
        path.write_text(json.dumps(new, separators=(",", ":")))


def main():
    jobs = []
    for path in lessons.SPECIES.glob("*/molecule.json"):
        jobs.append((path.with_name("orbitals.json"), json.loads(path.read_text())))
    for key, meta in json.loads((species.OUT / "species.json").read_text())["species"].items():
        if "error" not in meta:
            jobs.append((species.OUT / key / "orbitals.json", meta))
    for path in DATA.glob("*/manifest.json"):
        meta = json.loads(path.read_text())
        jobs.extend((f, meta) for f in path.parent.glob("orbitals*.json"))
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(refresh, jobs))
    print(f"Verified {len(jobs)} single-point calculations with ReShiki {build.version()}")


if __name__ == "__main__":
    main()
