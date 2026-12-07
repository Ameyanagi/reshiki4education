"""Schemes from the book's worked examples and problems: examples/ch<NN>.toml, drawn by ReShiki from SMILES.

Usage: uv run pipeline/examples.py [--force]

Each [[example]] gives id, section, source, title, reactants, products (SMILES strings, or tables with
`smiles` and a short `label`), conditions and note. ReShiki lays out each scheme (MCP `compose`); the
.svg and the editable .rsk go to site/public/data/examples/<id>.*, and examples.json lists them for the
chapter pages. A scheme is redrawn only when its entry changed, unless --force.
"""

import hashlib
import json
import re
import sys
import tomllib

from build import ROOT, Mcp, scheme

OUT = ROOT / "site" / "public" / "data" / "examples"
SECTIONS = json.loads((ROOT / "site" / "src" / "lib" / "sections.json").read_text())


def mol(m: str | dict) -> dict:
    return m if isinstance(m, dict) else {"smiles": m}


def main() -> None:
    force = "--force" in sys.argv
    entries = [e for f in sorted((ROOT / "examples").glob("ch*.toml")) for e in tomllib.loads(f.read_text())["example"]]
    ids = [e["id"] for e in entries]
    if dupes := {i for i in ids if ids.count(i) > 1}:
        raise SystemExit(f"duplicate ids: {sorted(dupes)}")
    for e in entries:
        if not re.fullmatch(r"[a-z0-9-]+", e["id"]) or e["section"] not in SECTIONS:
            raise SystemExit(f"{e['id']}: bad id or unknown section {e['section']}")

    OUT.mkdir(parents=True, exist_ok=True)
    index = OUT / "examples.json"
    old = {e["id"]: e["hash"] for e in json.loads(index.read_text())} if index.exists() else {}
    listed = []
    mcp = Mcp(OUT)
    try:
        for e in entries:
            spec = {
                "reactants": [mol(m) for m in e["reactants"]],
                "products": [mol(m) for m in e["products"]],
                "conditions": e.get("conditions", ""),
            }
            digest = hashlib.sha256(json.dumps(spec, sort_keys=True).encode()).hexdigest()[:16]
            svg = OUT / f"{e['id']}.svg"
            if force or old.get(e["id"]) != digest or not svg.exists():
                print("drawing", e["id"], flush=True)
                scheme(mcp, {"scheme": spec}, OUT)
                for ext in ("svg", "rsk"):
                    (OUT / f"scheme.{ext}").replace(OUT / f"{e['id']}.{ext}")
                (OUT / "scheme.png").unlink()
            box = re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg.read_text()[:600])
            assert box, f"{svg}: no viewBox"
            w, h = map(float, box.groups())
            section = SECTIONS[e["section"]]
            listed.append(
                {
                    **e,
                    "chapter": int(e["section"].split(".")[0]),
                    "section_title": section["title"],
                    "openstax": section["openstax"],
                    "svg": f"{e['id']}.svg",
                    "rsk": f"{e['id']}.rsk",
                    "aspect": round(w / h, 3),
                    "hash": digest,
                }
            )
    finally:
        mcp.close()
    for stale in set(old) - set(ids):
        for ext in ("svg", "rsk"):
            (OUT / f"{stale}.{ext}").unlink(missing_ok=True)
    index.write_text(json.dumps(listed, ensure_ascii=False, indent=1) + "\n")
    print(f"{len(listed)} schemes")


if __name__ == "__main__":
    main()
