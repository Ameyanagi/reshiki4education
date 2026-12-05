"""Localized orbitals along the IRC, read from a ReShiki full-results .rsk, as the site's ibo-path.json.

The ReShiki app computes intrinsic bond orbitals (IBOs) along an IRC; the CLI does not expose them
yet (Ameyanagi/ReShiki#1580). Save the app's run as a .rsk with full results, then:

    uv run pipeline/ibo_path.py <reaction-id> <full-results.rsk>

The app's run numbers and orients the atoms its own way, and its IRC is a separate calculation from
the site's. This finds the atom mapping and rotation onto the site's TS, rotates the p coefficients
with it, and pins each sampled structure to the nearest step of the site's IRC (or, where the two runs drift
apart on a flat end, to the same share of that side). The explorer draws each sample's own atoms.
"""

import base64
import itertools
import json
import re
import sys
import zlib
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
ELEMENTS = {
    1: "H",
    6: "C",
    7: "N",
    8: "O",
    9: "F",
    15: "P",
    16: "S",
    17: "Cl",
    35: "Br",
}


def f32(text: str) -> np.ndarray:
    """ReShiki's compact array: 'f32:' + base64(raw DEFLATE(byte planes of little-endian f32))."""
    if not text:
        return np.zeros(0)
    planes = np.frombuffer(zlib.decompress(base64.b64decode(text.removeprefix("f32:")), -15), np.uint8)
    return planes.reshape(4, -1).T.copy().view("<f4").ravel().astype(float)


def read_xyz(path: Path) -> list[tuple[list[str], np.ndarray]]:
    lines, frames = path.read_text().splitlines(), []
    while lines and lines[0].strip():
        n = int(lines[0])
        rows = [line.split() for line in lines[2 : 2 + n]]
        frames.append(([r[0] for r in rows], np.array([[float(v) for v in r[1:4]] for r in rows])))
        lines = lines[2 + n :]
    return frames


def kabsch(a: np.ndarray, b: np.ndarray) -> tuple[np.ndarray, np.ndarray, float]:
    """Orthogonal R and t minimizing |R a + t - b| (reflections allowed: orbitals follow either)."""
    ca, cb = a.mean(0), b.mean(0)
    u, _, vt = np.linalg.svd((a - ca).T @ (b - cb))
    r = (u @ vt).T
    t = cb - r @ ca
    return r, t, float(np.sqrt((((a @ r.T + t) - b) ** 2).sum(1).mean()))


def match(els: list[str], xyz: np.ndarray, site_els: list[str], site_xyz: np.ndarray):
    """Atom mapping perm (app atom i -> site atom perm[i]) and R, t that put the app's TS on the site's."""
    heavy = [i for i, e in enumerate(els) if e != "H"]
    site_heavy = [i for i, e in enumerate(site_els) if e != "H"]
    best = None
    for order in itertools.permutations(site_heavy):
        if any(els[i] != site_els[j] for i, j in zip(heavy, order)):
            continue
        r, t, _ = kabsch(xyz[heavy], site_xyz[list(order)])
        moved = xyz @ r.T + t
        perm = dict(zip(heavy, order))
        free = [j for j, e in enumerate(site_els) if e == "H"]
        for i in (i for i, e in enumerate(els) if e == "H"):
            j = min(free, key=lambda j: np.linalg.norm(moved[i] - site_xyz[j]))
            free.remove(j)
            perm[i] = j
        p = [perm[i] for i in range(len(els))]
        r, t, rmsd = kabsch(xyz, site_xyz[p])
        if best is None or rmsd < best[3]:
            best = (p, r, t, rmsd)
    return best


def write(rsk: Path, out: Path) -> None:
    """Write out/ibo-path.json from the app's run, fitted to out/ts.xyz and out/irc.xyz."""
    doc = json.loads(rsk.read_text())
    irc = next(
        x["result"]["run"]["transition_state"]["irc"]
        for x in doc["science"]["results"]
        if x["result"].get("run", {}).get("transition_state", {}).get("irc", {}).get("orbitals", {}).get("ibos")
    )
    walsh = irc["orbitals"]
    traj = irc["trajectory"]
    n = len(traj["numbers"])
    els = [ELEMENTS[z] for z in traj["numbers"]]
    path = f32(traj["positions_angstrom"]).reshape(-1, n, 3)

    site_els, site_ts = read_xyz(out / "ts.xyz")[0]
    site_irc = [x for _, x in read_xyz(out / "irc.xyz")]
    site_ts_step = min(range(len(site_irc)), key=lambda i: float(np.abs(site_irc[i] - site_ts).max()))
    perm, r, t, rmsd = match(els, path[irc["ts_index"]], site_els, site_ts)
    print(f"TS fit RMSD {rmsd:.3f} Å; app atom i is site atom {perm}")
    if rmsd > 0.05:
        raise ValueError(f"the app's TS is not the site's (RMSD {rmsd:.2f} Å after fitting)")

    def relabel(name: str) -> str:
        """'π C6=C5' in the app's numbering -> 'π C5=C6' in the site's."""

        def bond(m: re.Match) -> str:
            sep = "=" if "=" in m[0] else "–"
            atoms = sorted((perm[int(n) - 1] + 1, el) for el, n in re.findall(r"([A-Z][a-z]?)(\d+)", m[0]))
            return sep.join(f"{el}{n}" for n, el in atoms)

        return re.sub(r"[A-Z][a-z]?\d+(?:[=–][A-Z][a-z]?\d+)*", bond, name)

    shells = walsh["frames"][0]["basis"]["shells"]
    if any(s["l"] > 1 or (s["l"] == 1 and s["pure"]) for s in shells):
        raise ValueError("only s and Cartesian p shells are rotated; extend rotate() for d shells")
    starts = np.cumsum([0] + [2 * s["l"] + 1 for s in shells])[:-1]

    def rotate(c: np.ndarray) -> np.ndarray:
        c = c.copy()
        for s, k in zip(shells, starts):
            if s["l"] == 1:
                c[k : k + 3] = r @ c[k : k + 3]
        return c

    samples = len(walsh["frames"])
    coefs = [f32(o["coefficients"]).reshape(samples, -1) for o in walsh["ibos"]]
    for c in coefs:  # one sign along the path: flip a sample that overlaps its predecessor negatively
        for k in range(1, samples):
            if c[k] @ c[k - 1] < 0:
                c[k] *= -1

    frames, steps = [], []
    for k, f in enumerate(walsh["frames"]):
        xyz = np.empty((n, 3))
        xyz[perm] = path[f["path_index"]] @ r.T + t
        rmsd = [float(np.sqrt(((g - xyz) ** 2).sum(1).mean())) for g in site_irc]
        step = int(np.argmin(rmsd))
        if rmsd[step] > 0.05:
            # Far out on a flat end the two runs drift apart; place the sample by its share of that side.
            ts, end, p = irc["ts_index"], len(path) - 1, f["path_index"]
            step = (
                round(p * site_ts_step / ts)
                if p <= ts
                else round(site_ts_step + (p - ts) * (len(site_irc) - 1 - site_ts_step) / (end - ts))
            )
        steps.append((step, rmsd[step]))
        frames.append(
            {
                "frame": step,
                "atoms": [{"el": site_els[i], "xyz": [round(v, 5) for v in xyz[i]]} for i in range(n)],
                "shell_coefficients": [[round(v, 6) for v in s["coefficients"]] for s in f["basis"]["shells"]],
                "coefficients": [[round(v, 6) for v in rotate(c[k])] for c in coefs],
            }
        )
    print("site IRC step and RMSD (Å) per sample:", [(s, round(d, 2)) for s, d in steps])
    if any(b[0] < a[0] for a, b in itertools.pairwise(steps)):
        raise ValueError("the samples do not map onto the site's IRC in order; the two paths differ")

    ibos = []
    for o in walsh["ibos"]:
        q = f32(o["charges"]).reshape(samples, n)
        names = [relabel(c["character"]["name"]) for c in o["changes"]]
        atoms = sorted({perm[a] for c in o["changes"] for a in c["character"]["atoms"]})
        ibos.append(
            {
                "name": names[0] if len(names) == 1 else f"{names[0]} → {names[-1]}",
                "atoms": atoms,
                "delta_population": round(o["transferred_charge"], 3),
                # Electrons moved off the starting atoms so far: 0 at the reactant, about 1 for a π → σ shift.
                "sparkline": [round(0.5 * float(np.abs(q[k] - q[0]).sum()), 3) for k in range(samples)],
            }
        )

    data = {
        "source": f"ReShiki app IRC with localized orbitals ({rsk.name})",
        "shells": [
            {
                "atom": perm[s["atom"]],
                "l": s["l"],
                "pure": s["pure"],
                "exp": s["exponents_per_bohr2"],
            }
            for s in shells
        ],
        "frames": frames,
        "ibos": ibos,
    }
    (out / "ibo-path.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))
    print(f"wrote {out / 'ibo-path.json'}: {len(ibos)} orbitals x {samples} structures")


if __name__ == "__main__":
    write(Path(sys.argv[2]), ROOT / "site" / "public" / "data" / sys.argv[1])
