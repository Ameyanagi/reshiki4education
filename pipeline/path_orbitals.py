"""Orbitals along the IRC: g-xTB orbitals on about 30 frames, followed from frame to frame by overlap."""

import math
import re
from collections.abc import Callable
from pathlib import Path

FRAMES = 31


def sample(n: int, ts: int) -> list[int]:
    """About FRAMES indices of an n-frame path, four times denser around the TS than at the ends."""
    weight = [1 + 3 * math.exp(-(((i - ts) / (n / 10)) ** 2)) for i in range(n)]
    total, cumulative = 0.0, []
    for w in weight:
        total += w
        cumulative.append(total)
    picked = {0, ts, n - 1}
    for k in range(FRAMES):
        target = cumulative[0] + (total - cumulative[0]) * k / (FRAMES - 1)
        picked.add(min(range(n), key=lambda i: abs(cumulative[i] - target)))
    return sorted(picked)


def inverse(m: list[list[float]]) -> list[list[float]]:
    n = len(m)
    a = [row[:] + [float(i == k) for i in range(n)] for k, row in enumerate(m)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(a[r][col]))
        a[col], a[pivot] = a[pivot], a[col]
        p = a[col][col]
        a[col] = [v / p for v in a[col]]
        for r in range(n):
            if r != col and a[r][col]:
                f = a[r][col]
                a[r] = [v - f * w for v, w in zip(a[r], a[col])]
    return [row[n:] for row in a]


def orbital_index(label: str, homo: int) -> int:
    """'HOMO−1' or 'LUMO+2' as an orbital index."""
    m = re.fullmatch(r"(HOMO|LUMO)(?:([+−-])(\d+))?", label)
    offset = int(m[3]) * (1 if m[2] == "+" else -1) if m[2] else 0
    return homo + (m[1] == "LUMO") + offset


def build(irc: list[dict], ts: int, key_orbitals: list[dict], work: Path, orbitals: Callable[[Path], dict]) -> dict:
    """The path-orbitals.json content. `orbitals` runs ReShiki on one XYZ file."""
    frames = sample(len(irc), ts)
    work.mkdir(parents=True, exist_ok=True)
    results = []
    for i in frames:
        xyz = work / f"frame-{i:03d}.xyz"
        xyz.write_text(f"{len(irc[i]['atoms'])}\n{irc[i]['comment']}\n" + "".join(" ".join(a) + "\n" for a in irc[i]["atoms"]))
        results.append(orbitals(xyz))
    shells, homo = results[0]["shells"], results[0]["homo"]

    def layout(r: dict) -> list:
        return [(s["atom"], s["l"], s["pure"], s["exp"]) for s in r["shells"]]

    if any(layout(r) != layout(results[0]) or r["homo"] != homo for r in results):
        raise RuntimeError("the basis or the occupation changes along the path")

    # Row j of expand[k] expresses any orbital c (in AO coefficients) in the orbitals of frame k:
    # c · C_k⁻¹ = c · S_k · C_kᵀ, the overlap with each orbital of frame k under that frame's AO overlap.
    expand = [inverse(r["coefficients"]) for r in results]

    def overlaps(c: list[float], k: int) -> list[float]:
        n = len(c)
        return [sum(c[i] * expand[k][i][j] for i in range(n)) for j in range(n)]

    def follow(start: int, index: int | None) -> tuple[list[int], list[list[float]], list[float]]:
        """Orbital index, sign-aligned coefficients and |overlap| with the neighbour, per frame.
        With `index` None the track is the fixed orbital number given by `start`."""
        count = len(frames)
        indices, coefs, quality = [0] * count, [[]] * count, [1.0] * count
        anchor = 0 if index is None else start
        indices[anchor] = start if index is None else index
        coefs[anchor] = results[anchor]["coefficients"][indices[anchor]]
        for step, stop in ((1, count), (-1, -1)):
            for k in range(anchor + step, stop, step):
                s = overlaps(coefs[k - step], k)
                j = start if index is None else max(range(len(s)), key=lambda q: abs(s[q]))
                indices[k], quality[k] = j, abs(s[j])
                coefs[k] = [v if s[j] >= 0 else -v for v in results[k]["coefficients"][j]]
        return indices, coefs, quality

    def track(label: str, caption: str, start: int, index: int | None, anchor: int | None) -> dict:
        indices, coefs, quality = follow(start, index)
        return {
            "label": label,
            "caption": caption,
            "anchor": anchor,
            "indices": indices,
            "overlaps": [round(q, 3) for q in quality],
            "energies_ev": [results[k]["energies_ev"][j] for k, j in enumerate(indices)],
            "coefficients": [[float(f"{v:.5g}") for v in c] for c in coefs],
        }

    anchors = {"reactant": 0, "ts": frames.index(ts), "product": len(frames) - 1}
    names = {"reactant": "Reactant", "ts": "TS", "product": "Product"}
    generic = [
        track("HOMO", "The highest occupied orbital at each frame", homo, None, None),
        track("LUMO", "The lowest unoccupied orbital at each frame", homo + 1, None, None),
    ]
    keyed = []
    for key in key_orbitals:
        a = anchors[key["geometry"]]
        keyed.append(track(f"{names[key['geometry']]} {key['orbital']}", key["caption"], a, orbital_index(key["orbital"], homo), a))
    # Tracks that are the same orbital at every frame are merged: the key orbital with the longest caption stays,
    # and `also` lists the labels it replaces.
    tracks: list[dict] = []
    for t in generic + keyed:
        same = [u for u in generic + keyed if u["indices"] == t["indices"]]
        best = max(same, key=lambda u: (u in keyed, len(u["caption"])))
        if best is t:
            tracks.append(t | {"also": [u["label"] for u in same if u is not t]})
    return {
        "frames": frames,
        "atoms": [r["atoms"] for r in results],
        "shells": shells,
        # g-xTB's q-vSZP basis adapts its contraction coefficients to the atomic charges, so they differ per frame.
        "shell_coefficients": [[[float(f"{v:.5g}") for v in s["coef"]] for s in r["shells"]] for r in results],
        "homo": homo,
        "tracks": tracks,
    }
