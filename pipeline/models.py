"""ReShiki files for the calculated structures: every XYZ the site offers gets a .rsk beside it, holding ReShiki's 2D
drawing of the structure with the calculated geometry linked to it as a 3D model (the app's "3D model", shown
beside the drawing; open it in ReShiki to turn it, restyle it or calculate on it).

The agent API cannot place a 3D model, so the model is written into the drawing's native JSON and the result read
back through MCP `import`, which validates it. ReShiki links a model to drawing atoms by ID: the drawing's atoms are
matched to the XYZ atoms by element and bonding (a TS drawing's dashed bonds are long, so bonds are read with a
wider reach there), and the XYZ hydrogens the drawing leaves implicit become the model's hydrogens on their atoms.

Usage: uv run pipeline/models.py   (every page, from the data already built)
"""

from __future__ import annotations

import json
import math
import tomllib
from pathlib import Path

import build
import drawings
from rdkit import Chem

ROOT = Path(__file__).resolve().parent.parent  # build.py imports this module, so not build.ROOT
DATA = ROOT / "site" / "public" / "data"
UNITS_PER_ANGSTROM = drawings.WORLD / 1.5  # a drawn bond is about a C–C bond


def graph(elements: list[str], bonds: list[tuple[int, int]]) -> Chem.RWMol:
    mol = Chem.RWMol()
    for el in elements:
        mol.AddAtom(Chem.Atom(el))
    for a, b in bonds:
        mol.AddBond(a, b, Chem.BondType.SINGLE)
    mol.UpdatePropertyCache(strict=False)
    return mol


def attach(mcp: build.Mcp, drawing: dict, xyz: Path, out: Path, view: list[float] | None = None, reach: float = 1.25) -> None:
    """Save `out` (.rsk): the native drawing `drawing` with the first frame of `xyz` linked as one 3D model per drawn
    molecule. `reach`: bonds of the XYZ are atoms closer than this times their covalent radii."""
    doc = json.loads(json.dumps(drawing))
    frame = build.read_xyz_frames(xyz)[0]["atoms"]
    els, pos = [a[0] for a in frame], [[float(v) for v in a[1:4]] for a in frame]
    near = lambda i, j, f: math.dist(pos[i], pos[j]) < f * (drawings.RADII[els[i]] + drawings.RADII[els[j]])
    pairs = [(i, j) for i in range(len(frame)) for j in range(i + 1, len(frame))]
    ids = [a["id"] for a in doc["atoms"]]
    index = {i: k for k, i in enumerate(ids)}
    drawn = [(index[b["a"]], index[b["b"]]) for b in doc["bonds"]]
    query = graph([a["element"] for a in doc["atoms"]], drawn)
    match = graph(els, [p for p in pairs if near(*p, reach)]).GetSubstructMatch(query)
    if not match:
        raise RuntimeError(f"{xyz.name}: the drawing does not match the structure")
    drawing_of = {x: ids[k] for k, x in enumerate(match)}
    rest = [i for i in range(len(frame)) if i not in drawing_of]
    if any(els[i] != "H" for i in rest):
        raise RuntimeError(f"{xyz.name}: atoms other than hydrogen are not drawn")
    # Each implicit hydrogen on the drawn atom nearest to it.
    parent = {h: drawing_of[min(drawing_of, key=lambda i: math.dist(pos[h], pos[i]))] for h in rest}

    # One model per drawn molecule (connected drawn atoms), below its drawing.
    groups: list[set[int]] = []
    for k in range(len(ids)):
        joined = [g for g in groups if any((k, m) in drawn or (m, k) in drawn for m in g)]
        merged = {k}.union(*joined)
        groups = [g for g in groups if g not in joined] + [merged]
    xy = {a["id"]: (a["position"]["x"], a["position"]["y"]) for a in doc["atoms"]}
    rotation = view or drawings.flat_view([{"xyz": p} for p in pos])
    models = []
    for g in groups:
        members = sorted(ids[k] for k in g)
        atoms = [{"id": drawing_of[x], "xyz": pos[x]} for x in sorted(drawing_of, key=lambda x: drawing_of[x]) if drawing_of[x] in members]
        hydrogens = [{"parent": parent[h], "xyz": pos[h]} for h in rest if parent[h] in members]
        every = [a["xyz"] for a in atoms] + [h["xyz"] for h in hydrogens]
        centre = [sum(c) / len(every) for c in zip(*every)]
        size = (max(math.dist(p, centre) for p in every) + 0.6) * UNITS_PER_ANGSTROM / 0.44
        ys = [xy[i][1] for i in members]
        models.append({
            "display": "both", "atoms": atoms, "hydrogens": hydrogens, "linked_atoms": members, "rotation": rotation,
            "offset": {"x": 0.0, "y": (max(ys) - min(ys)) / 2 + size / 2 + drawings.WORLD}, "size": size,
            "style": "ball_stick", "look": "flat", "depth_fade": 0.35, "perspective": 0.2, "show_hydrogens": "all",
            "background": "none", "force_field": "mmff94s",
        })
    doc["models"] = models
    handle = mcp.tool("import", {"format": "reshiki", "text": json.dumps(doc)})["value"]["document"]
    drawings.save(mcp, handle, out.parent, out.stem, ("rsk",))


def composed(mcp: build.Mcp, smiles: str, work: Path) -> dict:
    """ReShiki's drawing of one molecule from SMILES, as native JSON."""
    mol = {"smiles": smiles, "label": "", "coefficient": 1, "rotation": 0, "compact": False}
    proposal = {"explanation": "", "replace_ids": [], "molecules": [mol], "reactions": [], "sketch": None,
                "composition": {"arrangement": "rows", "columns": 1, "width_pt": 540, "preserve_details": True}}
    handle = mcp.tool("compose", {"proposal": proposal, "style_document": None})["value"]["document"]
    drawings.save(mcp, handle, work, "composed", ("rsk",))
    return json.loads((work / "composed.rsk").read_text())


def add_files(manifest_path: Path, pairs: dict[str, str]) -> None:
    """Record each XYZ's ReShiki file in the page's manifest (`rsk_of`) and its file list."""
    manifest = json.loads(manifest_path.read_text())
    manifest["rsk_of"] = manifest.get("rsk_of", {}) | pairs
    manifest["files"] = list(dict.fromkeys([*manifest["files"], *pairs.values()]))
    manifest_path.write_text(json.dumps(manifest, indent=1, ensure_ascii=False))


def reaction(mcp: build.Mcp, rid: str) -> None:
    out = DATA / rid
    manifest = json.loads((out / "manifest.json").read_text())
    drawn = tomllib.loads((ROOT / "reactions" / rid / "drawings.toml").read_text())
    pairs = {}
    for name, keep in drawn["structures"].items():
        drawings.draw(mcp, drawings.subset(drawn["mechanism"], keep), out, f"{name}-2d", ("rsk",))
        doc = json.loads((out / f"{name}-2d.rsk").read_text())
        (out / f"{name}-2d.rsk").unlink()
        sources = {"reactant": ["reactant.xyz", "input.xyz"], "ts": ["ts.xyz"], "product": ["product.xyz"]}[name]
        if name == "product" and manifest.get("product_lowest"):
            sources.append(manifest["product_lowest"]["xyz"])
        for xyz in sources:
            stem = xyz.removesuffix(".xyz")
            attach(mcp, doc, out / xyz, out / f"{stem}.rsk", reach=1.9 if name == "ts" else 1.25)
            pairs[xyz] = f"{stem}.rsk"
    pairs["irc.xyz"] = "profile.rsk"  # the path's ends and its TS, as 3D models on the energy profile
    add_files(out / "manifest.json", pairs)


def molecule(mcp: build.Mcp, rid: str, smiles: str) -> None:
    out = DATA / rid
    manifest = json.loads((out / "manifest.json").read_text())
    doc = composed(mcp, smiles, out)
    view = manifest.get("view") or manifest.get("views", {}).get("side")
    xyzs = [f for f in manifest["files"] if f.endswith(".xyz") and len(build.read_xyz_frames(out / f)) == 1]
    for xyz in xyzs:
        attach(mcp, doc, out / xyz, out / f"{xyz.removesuffix('.xyz')}.rsk", view)
    (out / "composed.rsk").unlink()
    pairs = {x: f"{x.removesuffix('.xyz')}.rsk" for x in xyzs}
    if manifest["kind"] == "conformation":
        pairs[manifest["frames"]] = "profile.rsk"
    add_files(out / "manifest.json", pairs)


def species(mcp: build.Mcp, key: str, s: dict, root: Path = DATA / "species") -> None:
    out = root / key
    doc = composed(mcp, s["smiles"], out)
    for stem in ("structure", "input"):
        attach(mcp, doc, out / f"{stem}.xyz", out / f"{stem}.rsk", s["view"])
    (out / "composed.rsk").unlink()


def main() -> None:
    mcp = build.Mcp(DATA)
    try:
        for f in sorted(ROOT.glob("reactions/*/drawings.toml")):
            print("==", f.parent.name, flush=True)
            reaction(mcp, f.parent.name)
        for f in sorted([*ROOT.glob("molecules/*/molecule.toml"), *ROOT.glob("conformations/*/conformation.toml")]):
            print("==", f.parent.name, flush=True)
            molecule(mcp, f.parent.name, tomllib.loads(f.read_text())["smiles"])
        for key, s in json.loads((DATA / "species" / "species.json").read_text())["species"].items():
            species(mcp, key, s)
        print("species done")
    finally:
        mcp.close()


if __name__ == "__main__":
    main()
