"""ChemDraw copies of every ReShiki file on the site: <name>.cdxml beside each <name>.rsk, by `reshiki --cli convert`.

CDXML cannot hold everything a .rsk does: placed energy profiles and MO diagrams become plain lines and text,
3D models and calculation results are dropped, and some drawings (a TS drawn with hidden charges) cannot be
exported at all. The site offers each CDXML that exists as "not fully supported"; this script lists the ones
ReShiki refused. Run it after the other pipeline steps. Usage: uv run pipeline/cdxml.py
"""

import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import build

DATA = build.ROOT / "site" / "public" / "data"


def convert(rsk: Path) -> str | None:
    """Write the CDXML if it is missing or older than the .rsk; ReShiki's reason when it cannot."""
    out = rsk.with_suffix(".cdxml")
    if out.exists() and out.stat().st_mtime >= rsk.stat().st_mtime:
        return None
    proc = subprocess.run(build.cli("convert", str(rsk), "-o", str(out), "--force"), capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        out.unlink(missing_ok=True)
        return proc.stderr.strip().splitlines()[-1]
    return None


def main() -> None:
    files = sorted(DATA.rglob("*.rsk"))
    with ThreadPoolExecutor(6) as pool:
        refused = [(f, why) for f, why in zip(files, pool.map(convert, files)) if why]
    for f, why in refused:
        print(f"  ! {f.relative_to(DATA)}: {why}")
    print(f"{len(files)} ReShiki files, {len(files) - len(refused)} with CDXML")


if __name__ == "__main__":
    main()
