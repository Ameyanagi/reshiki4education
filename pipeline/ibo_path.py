"""Localized orbitals along the IRC, from ReShiki's `path-orbitals` command, as the site's ibo-path.json.

`path-orbitals` reads the `irc-path.json` that `ts --out-dir` writes. The site's IRC came from an earlier
ReShiki without that file, so this reruns the g-xTB refinement from the site's own TS and ends (seconds),
then computes the orbitals on that path. The rerun keeps the atom order and orientation, but its IRC
steps differ, so each sampled structure is pinned to the nearest step by aligned RMSD. Keep the TS
and the longest strictly increasing mapping on each side, dropping conflicting samples on flat ends;
at least three samples must survive on each side. The explorer draws each sample's own atoms.
build.py calls this; to update an existing build:

    RESHIKI=/path/to/reshiki uv run pipeline/ibo_path.py [reaction-id ...]
"""

import json
import shutil
import sys
from collections.abc import Callable
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent


def commands(charge: int, solvent: str | None) -> list[str]:
    """The commands this module runs, as the page lists them."""
    level = f"--charge {charge}" + (f" --alpb {solvent}" if solvent else "")
    return [
        f"reshiki --cli ts --refine gxtb --ts ts.xyz --reactant reactant.xyz --product product.xyz {level} --out-dir ibo",
        "reshiki --cli path-orbitals --from ibo --json path-orbitals-ibo.json --coefficients",
    ]


def read_xyz(path: Path) -> list[tuple[list[str], np.ndarray]]:
    lines, frames = path.read_text().splitlines(), []
    while lines and lines[0].strip():
        n = int(lines[0])
        rows = [line.split() for line in lines[2 : 2 + n]]
        frames.append(([r[0] for r in rows], np.array([[float(v) for v in r[1:4]] for r in rows])))
        lines = lines[2 + n :]
    return frames


def ordered_samples(steps: list[tuple[int, float]], candidates: list[int]) -> list[int]:
    """Longest strictly increasing mapping, breaking ties by total squared RMSD."""
    chains: list[tuple[float, list[int]]] = []
    for i in candidates:
        cost, chain = min(
            (c for c in chains if steps[c[1][-1]][0] < steps[i][0]),
            key=lambda c: (-len(c[1]), c[0]),
            default=(0.0, []),
        )
        chains.append((cost + steps[i][1] ** 2, [*chain, i]))
    return min(chains, key=lambda c: (-len(c[1]), c[0]), default=(0.0, []))[1]


def write(out: Path, work: Path, charge: int, run: Callable[..., str], solvent: str | None = None) -> None:
    """Write out/ibo-path.json for the path in out/ (ts.xyz, reactant.xyz, product.xyz, irc.xyz).

    `run(*args)` runs `reshiki --cli args`; work/ keeps the rerun path and the command's report.
    """
    if not (work / "irc-path.json").exists():
        shutil.rmtree(work, ignore_errors=True)
        ends = [a for name in ("ts", "reactant", "product") for a in (f"--{name}", str(out / f"{name}.xyz"))]
        run("ts", "--refine", "gxtb", *ends, "--charge", str(charge), *(["--alpb", solvent] if solvent else []), "--out-dir", str(work))
    report = work / "path-orbitals.json"
    if not report.exists():
        run("path-orbitals", "--from", str(work), "--json", str(report), "--coefficients")
    doc = json.loads(report.read_text())
    sidecar = json.loads((work / "irc-path.json").read_text())

    els, site_ts = read_xyz(out / "ts.xyz")[0]
    n = len(els)
    path = np.array(sidecar["positions_angstrom"]).reshape(-1, n, 3)
    ts = sidecar["path"]["ts_index"]
    drift = float(np.abs(path[ts] - site_ts).max())
    if drift > 0.01:
        raise ValueError(f"the rerun's TS is {drift:.3f} Å from the site's; the paths differ")
    site_irc = np.array([x for _, x in read_xyz(out / "irc.xyz")])
    site_ts_step = min(range(len(site_irc)), key=lambda i: float(np.abs(site_irc[i] - site_ts).max()))
    centered_irc = site_irc - site_irc.mean(axis=1, keepdims=True)

    steps = []
    for f in doc["frames"]:
        p = f["path_index"]
        centered = path[p] - path[p].mean(axis=0)
        u, _, vh = np.linalg.svd(centered.T @ centered_irc)
        u[:, :, -1] *= np.linalg.det(u @ vh)[:, None]  # proper rotations, never reflections
        rmsd = np.sqrt(((centered @ (u @ vh) - centered_irc) ** 2).sum(axis=2).mean(axis=1))
        step = site_ts_step if p == ts else int(np.argmin(rmsd))
        steps.append((step, float(rmsd[step])))

    ts_sample = next((i for i, f in enumerate(doc["frames"]) if f["path_index"] == ts), None)
    left = ordered_samples(
        steps, [i for i, f in enumerate(doc["frames"]) if f["path_index"] < ts and steps[i][0] < site_ts_step]
    )
    right = ordered_samples(
        steps, [i for i, f in enumerate(doc["frames"]) if f["path_index"] > ts and steps[i][0] > site_ts_step]
    )
    if ts_sample is None or len(left) < 3 or len(right) < 3:
        raise ValueError(
            f"too few ordered orbital samples: TS plus at least 3 on each side required "
            f"(TS present: {ts_sample is not None}, reactant: {len(left)}, product: {len(right)})"
        )
    keep = [*left, ts_sample, *right]
    samples = [doc["frames"][i] for i in keep]
    print(
        "  site IRC step and RMSD (Å) per retained sample:",
        [(steps[i][0], round(steps[i][1], 2)) for i in keep],
        flush=True,
    )
    print(f"  retained {len(keep)}/{len(steps)} orbital samples in IRC order", flush=True)

    frames = []
    for i, f in zip(keep, samples):
        frames.append(
            {
                "frame": steps[i][0],
                "atoms": [{"el": e, "xyz": [round(v, 5) for v in xyz]} for e, xyz in zip(els, path[f["path_index"]])],
                "shell_coefficients": [[round(v, 6) for v in s["coefficients"]] for s in f["basis"]["shells"]],
                "coefficients": [[round(v, 6) for v in t["coefficients"][f["sample"]]] for t in doc["ibos"]["tracks"]],
            }
        )
    shells = doc["frames"][0]["basis"]["shells"]
    data = {
        "source": f"reshiki --cli path-orbitals ({doc['ibos']['status']})",
        "shells": [
            {"atom": s["atom"], "l": s["l"], "pure": s["pure"], "exp": s["exponents_per_bohr2"]} for s in shells
        ],
        "frames": frames,
        "ibos": [
            {
                "name": t["label"].split(" · ")[0],
                "atoms": sorted({a - 1 for c in t["changes"] for a in c["atoms"]}),
                "delta_population": round(t["transferred_electrons"], 3),
                "sparkline": [round(t["population_change"][f["sample"]], 3) for f in samples],
            }
            for t in doc["ibos"]["tracks"]
        ],
    }
    (out / "ibo-path.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))
    print(f"  wrote {out / 'ibo-path.json'}: {len(data['ibos'])} orbitals x {len(frames)} structures", flush=True)


if __name__ == "__main__":
    import tomllib

    import build

    ids = sys.argv[1:] or sorted(p.parent.name for p in (ROOT / "site" / "public" / "data").glob("*/manifest.json"))
    for rid in ids:
        print(f"== {rid}", flush=True)
        out = ROOT / "site" / "public" / "data" / rid
        spec = tomllib.loads((ROOT / "reactions" / rid / "reaction.toml").read_text())
        write(out, ROOT / "work" / rid / "ibo", spec.get("charge", 0), lambda *a: build.run(build.cli(*a)), spec.get("solvent"))
        manifest = json.loads((out / "manifest.json").read_text())
        manifest["ibo_path"] = "ibo-path.json"
        mine = commands(spec.get("charge", 0), spec.get("solvent"))
        manifest["commands"] = [c for c in manifest["commands"] if "--out-dir ibo" not in c and "--from ibo" not in c] + mine
        (out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
