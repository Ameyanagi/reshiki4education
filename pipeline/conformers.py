"""The lowest form of the product, when the reaction path ends at a higher conformer.

An IRC ends at whichever minimum is downhill from the TS: Diels–Alder's mirror-symmetric path stops at boat
cyclohexene, 5.7 kcal/mol above the half-chair. The reaction energy should use the lowest form, while the
path, its chart and its station buttons keep the structure the path really reaches.

Candidates, in reactant.xyz atom order: reactions/<id>/product.xyz if any, and
reactions/<id>/conformers/product-*.xyz. Each is optimized with g-xTB (tight) and kept only if it is a minimum
(no imaginary frequency) with the same bonds as the path's product, and used if it lies lower. build.py applies this after each build;
for an existing build:

    uv run pipeline/conformers.py <reaction-id>
"""

import json
import os
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RESHIKI = os.environ.get("RESHIKI", "/Applications/ReShiki.app/Contents/MacOS/reshiki")
HARTREE_KCAL = 627.509474
LOWER_BY = 0.1  # kcal/mol: below this, the path's product already is the lowest form found
COVALENT = {"H": 0.32, "C": 0.75, "N": 0.71, "O": 0.63, "F": 0.64, "Cl": 0.99, "Br": 1.14}


def read(path: Path) -> tuple[float, list[list[str]]]:
    """Energy (from the comment's E=) and atoms of a one-frame XYZ file."""
    lines = path.read_text().splitlines()
    energy = next(float(t[2:]) for t in lines[1].split() if t.startswith("E="))
    return energy, [line.split()[:4] for line in lines[2 : 2 + int(lines[0])]]


def bonds(atoms: list[list[str]]) -> set[tuple[int, int]]:
    xyz = [[float(v) for v in a[1:4]] for a in atoms]
    reach = lambda i, j: 1.25 * (COVALENT.get(atoms[i][0], 0.8) + COVALENT.get(atoms[j][0], 0.8))
    return {
        (i, j)
        for i in range(len(atoms))
        for j in range(i + 1, len(atoms))
        if sum((p - q) ** 2 for p, q in zip(xyz[i], xyz[j])) ** 0.5 < reach(i, j)
    }


def minimum(xyz: Path, charge: int) -> dict | None:
    """g-xTB opt+freq of one candidate: {energy, xyz text}, or None if it is not a minimum."""
    args = ["calculate", "--task", "opt+freq", "--method", "gxtb", "--convergence", "tight", "--charge", str(charge)]
    proc = subprocess.run([RESHIKI, "--cli", *args, str(xyz)], capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        print(f"  ! {xyz.name}: {proc.stderr.strip()[-300:]}", flush=True)
        return None
    value = json.loads(proc.stdout)["value"]
    if value["frequencies"]["imaginary"]:
        print(f"  {xyz.name}: not a minimum ({value['frequencies']['imaginary']} imaginary)", flush=True)
        return None
    return {"energy": value["energy_hartree"], "xyz": value["optimization"]["xyz"]}


def apply(rxn_dir: Path, out: Path, manifest: dict, spec: dict) -> None:
    """Add manifest["product_lowest"] and product-lowest.xyz when a lower product form is found."""
    reactant = read(out / "reactant.xyz")[0]
    graph = bonds(read(out / "product.xyz")[1])
    candidates = [rxn_dir / "product.xyz", *sorted(rxn_dir.glob("conformers/product-*.xyz"))]
    best = None
    for path in (p for p in candidates if p.exists()):
        found = minimum(path, spec.get("charge", 0))
        if not found:
            continue
        lines = found["xyz"].splitlines()
        if bonds([line.split()[:4] for line in lines[2 : 2 + int(lines[0])]]) != graph:
            print(f"  {path.name}: different bonds from the path's product, skipped", flush=True)
            continue
        kcal = (found["energy"] - reactant) * HARTREE_KCAL
        print(f"  {path.name}: {kcal:.2f} kcal/mol", flush=True)
        if best is None or kcal < best[0]:
            best = (kcal, found, path)
    end = manifest["energies_kcal"]["product"]
    manifest.pop("product_lowest", None)
    if best is None or best[0] > end - LOWER_BY:
        return
    kcal, found, path = best
    lines = found["xyz"].splitlines()
    lines[1] = f"Product, lowest form found E={found['energy']:.8f} Eh method=gxtb"
    (out / "product-lowest.xyz").write_text("\n".join(lines) + "\n")
    names = spec.get("product_forms", {})
    manifest["product_lowest"] = {
        "kcal": round(kcal, 2),
        "xyz": "product-lowest.xyz",
        "name": names.get("lowest"),
        "path_end_name": names.get("path_end"),
        "source": path.relative_to(rxn_dir).as_posix(),
    }
    if "product-lowest.xyz" not in manifest["files"]:
        manifest["files"].append("product-lowest.xyz")


if __name__ == "__main__":
    rid = sys.argv[1]
    rxn_dir, out = ROOT / "reactions" / rid, ROOT / "site" / "public" / "data" / rid
    spec = tomllib.loads((rxn_dir / "reaction.toml").read_text())
    manifest = json.loads((out / "manifest.json").read_text())
    apply(rxn_dir, out, manifest, spec)
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
