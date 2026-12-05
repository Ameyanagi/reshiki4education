"""Exports from the ReShiki app that its CLI cannot make yet: animations, orbital pictures, localized orbitals.

reactions/<id>/app.toml names them and reactions/<id>/app/ holds them. build.py applies them after each
build; to apply them to an existing build:

    uv run pipeline/app_exports.py <reaction-id>
"""

import json
import shutil
import sys
import tomllib
from pathlib import Path

import ibo_path

ROOT = Path(__file__).resolve().parent.parent


def apply(rxn_dir: Path, out: Path, manifest: dict) -> None:
    """Copy the app's files into out/ and name them in the manifest (changed in place)."""
    spec_path = rxn_dir / "app.toml"
    if not spec_path.exists():
        return
    spec = tomllib.loads(spec_path.read_text())
    src = rxn_dir / "app"
    copied = []
    for f in sorted(src.iterdir()):
        shutil.copy2(f, out / f.name)
        copied.append(f.name)
    figures = manifest["figures"]
    if "animation" in spec:
        figures["animation"] = spec["animation"]
    if "orbitals" in spec:
        figures["orbitals"] = spec["orbitals"]
    if "ibo" in spec:
        figures["ibo"] = spec["ibo"]
    if "run" in spec:
        ibo_path.write(src / spec["run"], out)
        manifest["ibo_path"] = "ibo-path.json"
    manifest["files"] = [f for f in manifest["files"] if f not in copied] + copied


if __name__ == "__main__":
    rid = sys.argv[1]
    out = ROOT / "site" / "public" / "data" / rid
    manifest = json.loads((out / "manifest.json").read_text())
    apply(ROOT / "reactions" / rid, out, manifest)
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
