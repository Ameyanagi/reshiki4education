"""SN1 and SN2 compared in energy: Cl⁻ + R–Br → R–Cl + Br⁻ for R = CH₃ and (CH₃)₃C, in implicit water.

Level: g-xTB with ALPB water (ReShiki adds the GFN2-xTB solvation energy, as the app does). Energies are
electronic (ΔE: no zero-point energy, no entropy), relative to separated R–Br + Cl⁻, each optimized in water.

- SN2 (one step, chloride attacks from the back): `ts` from a backside complex R–Br···Cl⁻ (GFN2-xTB
  search, g-xTB refinement). Methyl gives a verified saddle; for tert-butyl the search finds none.
- SN1 (two steps, no nucleophile in the first): R–Br → R⁺ + Br⁻, then R⁺ + Cl⁻ → R–Cl. Each species is
  optimized on its own. At this level the C–Br bond has no saddle and no ion-pair minimum in water: ion
  pairs started at 3.4 Å, bare or with water molecules on the bromide, return to R–Br (`ion_pair_tests`).
  Ionization is uphill all the way to the separated ions, and the cation takes chloride without a barrier,
  so the two SN1 steps are drawn between optimized levels with no transition state.

Usage: RESHIKI=/path/to/reshiki uv run pipeline/sn1_sn2.py   (writes site/public/data/sn1-sn2/)
"""

import json
import math
import shutil
import subprocess
from pathlib import Path

import drawings
import numpy as np
from build import HARTREE_KCAL, ROOT, Mcp, cli, read_xyz_frames, run

ID = "sn1-sn2"
WORK, OUT = ROOT / "work" / ID, ROOT / "site" / "public" / "data" / ID
SOLVENT = "water"
TS = ["--charge", "-1", "--alpb", SOLVENT, "--workers", "2"]
Atoms = list[tuple[str, np.ndarray]]


def directions(axis: np.ndarray) -> list[np.ndarray]:
    """Three unit vectors at the tetrahedral angle to `axis`, on the side away from it."""
    axis = axis / np.linalg.norm(axis)
    u = np.cross(axis, [1.0, 0, 0] if abs(axis[0]) < 0.9 else [0, 1.0, 0])
    u /= np.linalg.norm(u)
    v = np.cross(axis, u)
    tilt = math.acos(-1 / 3)
    return [
        math.cos(tilt) * axis + math.sin(tilt) * (math.cos(t) * u + math.sin(t) * v)
        for t in (0, 2 * math.pi / 3, 4 * math.pi / 3)
    ]


def alkyl_halide(group: str, x: str, cx: float) -> Atoms:
    """C first, the halogen second (along +z), then the rest."""
    c = np.zeros(3)
    atoms: Atoms = [("C", c), (x, np.array([0, 0, cx]))]
    for d in directions(np.array([0, 0, 1.0])):
        if group == "methyl":
            atoms.append(("H", 1.09 * d))
        else:
            atoms.append(("C", 1.53 * d))
            atoms += [("H", 1.53 * d + 1.09 * h) for h in directions(-d)]
    return atoms


def xyz(atoms: Atoms, title: str) -> str:
    return f"{len(atoms)}\n{title}\n" + "".join(f"{el} {p[0]:.6f} {p[1]:.6f} {p[2]:.6f}\n" for el, p in atoms)


def parse(text: str) -> Atoms:
    return [(t[0], np.array([float(v) for v in t[1:4]])) for t in (ln.split() for ln in text.strip().splitlines()[2:])]


def calculate(path: Path, charge: int, task: str, fix: str | None = None) -> dict:
    args = [
        "calculate",
        "--task",
        task,
        "--method",
        "gxtb",
        "--solvent",
        SOLVENT,
        "--charge",
        str(charge),
        "--threads",
        "2",
    ]
    out = json.loads(run(cli(*args, *(["--fix", fix] if fix else []), str(path))))["value"]
    if task == "optimize" and not out["optimization"]["converged"]:
        raise RuntimeError(f"{path}: optimization did not converge")
    return out


def species(name: str, atoms: Atoms, charge: int) -> dict:
    """Optimized in water; a lone halide is a single point."""
    path = WORK / f"{name}.xyz"
    path.write_text(xyz(atoms, name))
    out = calculate(path, charge, "energy" if len(atoms) == 1 else "optimize")
    text = out["optimization"]["xyz"] if len(atoms) > 1 else path.read_text()
    return {"energy": out["energy_hartree"], "atoms": parse(text), "xyz": text}


def ts(out_dir: Path, *args: str, may_fail: bool = False) -> dict:
    """`reshiki --cli ts` into out_dir (kept between runs); returns report.json."""
    if not (out_dir / "report.json").exists():
        shutil.rmtree(out_dir, ignore_errors=True)
        command = cli("ts", *args, *TS, "--out-dir", str(out_dir))
        if may_fail:
            print("  $ reshiki --cli " + " ".join(command[2:]), flush=True)
            subprocess.run(command, capture_output=True, text=True, check=False)
        else:
            run(command)
    return json.loads((out_dir / "report.json").read_text())


def backside(group: str, rbr: Atoms) -> Path:
    """R–Br with Cl⁻ 3.3 Å behind C on the C–Br axis."""
    c, br = rbr[0][1], rbr[1][1]
    path = WORK / f"{group}-backside.xyz"
    path.write_text(xyz([*rbr, ("Cl", c - 3.3 * (br - c) / np.linalg.norm(br - c))], f"Cl- behind {group} bromide"))
    return path


def kcal(e: float, ref: float) -> float:
    return round((e - ref) * HARTREE_KCAL, 2)


def along(irc: list[float]) -> list[dict]:
    """IRC energies on the profile's step coordinate: 0 to 1 with the TS at 0.5."""
    top = irc.index(max(irc))
    return [
        {"x": 0.5 * i / top if i <= top else 0.5 + 0.5 * (i - top) / (len(irc) - 1 - top), "energy_kcal": v}
        for i, v in enumerate(irc)
    ]


def measure(path: Path) -> dict:
    """C–Br and C–Cl distances (Å) and the Cl–C–Br angle (°): C is atom 1, Br atom 2, Cl the last atom."""
    p = [np.array([float(v) for v in a[1:4]]) for a in read_xyz_frames(path)[0]["atoms"]]
    a, b = p[1] - p[0], p[-1] - p[0]
    angle = math.degrees(math.acos(float(a @ b / np.linalg.norm(a) / np.linalg.norm(b))))
    return {
        "c_br": round(float(np.linalg.norm(a)), 2),
        "c_cl": round(float(np.linalg.norm(b)), 2),
        "cl_c_br": round(angle),
    }


def apart(name: str, *parts: Atoms) -> Path:
    """Separated species side by side (3 Å between their outermost atoms), for a profile level's picture.
    An alkyl halide is turned so its C–X bond runs along the row, so the halogen does not hide the carbon."""
    placed: Atoms = []
    x = 0.0
    for part in parts:
        pos = np.array([p for _, p in part]) - np.mean([p for _, p in part], axis=0)
        if len(part) > 1 and part[1][0] in ("Cl", "Br"):
            a = (pos[1] - pos[0]) / np.linalg.norm(pos[1] - pos[0])
            k = np.cross(a, [1.0, 0, 0])
            s, c = float(np.linalg.norm(k)), float(a[0])
            if s > 1e-8:
                k = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]]) / s
                pos = pos @ (np.eye(3) + s * k + (1 - c) * k @ k).T
        shift = x - pos[:, 0].min()
        placed += [(el, q + [shift, 0, 0]) for (el, _), q in zip(part, pos)]
        x = shift + pos[:, 0].max() + 3.0
    path = WORK / f"{name}.xyz"
    path.write_text(xyz(placed, name))
    return path


def waters(x: np.ndarray, axis: np.ndarray, n: int) -> Atoms:
    """n water molecules 3.3 Å from the halide at x, on the side away from carbon, one O–H toward it."""
    u = np.cross(axis, [1.0, 0, 0] if abs(axis[0]) < 0.9 else [0, 1.0, 0])
    u /= np.linalg.norm(u)
    v = np.cross(axis, u)
    out: Atoms = []
    for k in range(n):
        t = 2 * math.pi * k / n
        d = math.cos(1.13) * axis + math.sin(1.13) * (math.cos(t) * u + math.sin(t) * v)
        o, w = x + 3.3 * d, math.cos(t) * v - math.sin(t) * u
        out += [("O", o), ("H", o - 0.97 * d), ("H", o + 0.97 * (0.25 * d + 0.97 * w))]
    return out


def ion_pair_test(group: str, rbr: Atoms, n_water: int) -> dict:
    """Optimize R⁺···Br⁻ started at C–Br 3.4 Å (with n waters on the bromide): an ion-pair minimum keeps
    C–Br long; returning to about 2 Å means there is none."""
    c, br = rbr[0][1], rbr[1][1]
    axis = (br - c) / np.linalg.norm(br - c)
    atoms = [rbr[0], ("Br", c + 3.4 * axis), *rbr[2:]]
    atoms += waters(atoms[1][1], axis, n_water)
    path = WORK / f"{group}-ion-pair-{n_water}w.xyz"
    path.write_text(xyz(atoms, f"{group} cation, bromide at 3.4 Å, {n_water} waters"))
    end = parse(calculate(path, 0, "optimize")["optimization"]["xyz"])
    return {"waters": n_water, "start_c_br": 3.4, "end_c_br": round(float(np.linalg.norm(end[1][1] - end[0][1])), 2)}


def geometry(
    path: Path, charge: int, forming: list[list[int]] | None = None, breaking: list[list[int]] | None = None
) -> dict:
    """An energy-profile model: the structure with its bonds by distance (changing bonds marked at a TS)."""
    forming, breaking = forming or [], breaking or []
    atoms = read_xyz_frames(path)[0]["atoms"]
    els, pos = [a[0] for a in atoms], [[float(v) for v in a[1:4]] for a in atoms]
    changing = [sorted(b) for b in forming + breaking]

    def near(i: int, j: int) -> bool:
        return math.dist(pos[i], pos[j]) < 1.25 * (drawings.RADII[els[i]] + drawings.RADII[els[j]])

    bonds = [[i, j] for i in range(len(els)) for j in range(i + 1, len(els)) if near(i, j) and [i, j] not in changing]
    return {
        "frame": {
            "numbers": [drawings.NUMBERS[e] for e in els],
            "positions_angstrom": pos,
            "charge": charge,
            "multiplicity": 1,
        },
        "bonds": bonds,
        **({"forming": forming, "breaking": breaking} if changing else {}),
    }


def profile(mcp: Mcp, states: list[dict], steps: list[dict], stem: str, reference: dict | None = None) -> None:
    """ReShiki's placed energy profile (the app's "Place energy profile"), saved as .rsk/.svg/.png. Energies
    are relative to the zero: the first state, or `reference` ({offset_kcal: zero minus first state, label})."""
    frame = next((s for s in states if s["kind"] == "transition_state"), states[0])["geometry"]["frame"]
    view = drawings.flat_view([{"xyz": p} for p in frame["positions_angstrom"]])
    content = {
        "source": None, "source_key": "0" * 64, "linked": False, "method": "g-xTB", "energy_kind": "electronic",
        "unit": "kcal_per_mol", "states": states, "steps": steps, "models": "at_levels", "rotation": view,
        **({"reference": reference} if reference else {}),
    }  # fmt: skip
    drawings.placed_figure(mcp, "energy_profile", "energy_profile", content, (110.0 * len(states), 240.0), OUT, stem)


def main(mcp: Mcp) -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    cl = species("chloride", [("Cl", np.zeros(3))], -1)
    br = species("bromide", [("Br", np.zeros(3))], -1)
    data: dict = {"id": ID, "level": f"g-xTB, ALPB {SOLVENT}", "energy_kind": "electronic", "groups": {}}
    commands, files = [], []
    geometry_facts: dict[str, dict] = {}

    def keep(src: Path, name: str, measured: bool = True) -> str:
        shutil.copy(src, OUT / name)
        files.append(name)
        if measured:
            geometry_facts[name] = measure(src)
        return name

    for group in ("methyl", "tert-butyl"):
        rbr = species(f"{group}-bromide", alkyl_halide(group, "Br", 1.95), 0)
        rcl = species(f"{group}-chloride", alkyl_halide(group, "Cl", 1.80), 0)
        cation = species(f"{group}-cation", [a for i, a in enumerate(rbr["atoms"]) if i != 1], 1)
        sep = rbr["energy"] + cl["energy"]  # the zero: R–Br and Cl⁻ apart
        ends = {
            "reactants": apart(f"{group}-reactants", rbr["atoms"], [("Cl", np.zeros(3))]),
            "ions": apart(f"{group}-ions", cation["atoms"], [("Br", np.zeros(3))], [("Cl", np.zeros(3))]),
            "products": apart(f"{group}-products", rcl["atoms"], [("Br", np.zeros(3))]),
        }
        sn1: dict = {
            "ions": kcal(cation["energy"] + br["energy"] + cl["energy"], sep),
            "products": kcal(rcl["energy"] + br["energy"], sep),
        }
        g: dict = {"sn1": sn1}
        for stem in ("ions", "products"):
            sn1[f"{stem}_xyz"] = keep(ends[stem], f"{group}-sn1-{stem}.xyz", measured=False)

        # SN2: chloride 3.3 Å behind C on the C–Br axis.
        n = len(rbr["atoms"]) + 1
        search = ts(WORK / f"{group}-search", "--reactant", str(backside(group, rbr["atoms"])), "--form", f"1-{n}",
                    "--break", "1-2", may_fail=group != "methyl")  # fmt: skip
        commands.append(
            f"reshiki --cli ts --reactant {group}-backside.xyz --form 1-{n} --break 1-2 {' '.join(TS)} --out-dir {group}-search"
        )
        if group == "methyl":
            d = WORK / "methyl-sn2"
            sn2 = ts(d, "--refine", "gxtb", "--from", str(WORK / f"{group}-search"))
            commands.append(f"reshiki --cli ts --refine gxtb --from methyl-search {' '.join(TS)} --out-dir methyl-sn2")
            e = sn2["energies"]
            s2: dict = {
                "complex": kcal(e["reactant"], sep), "ts": kcal(e["ts"], sep),
                "product_complex": kcal(e["product"], sep), "products": sn1["products"],
                "imaginary_cm1": round(sn2["frequencies_cm1"][0], 1),
                "irc": [kcal(f["energy"], sep) for f in read_xyz_frames(d / "irc.xyz")],
            }  # fmt: skip
            for name in ("reactant", "ts", "product"):
                s2[f"{name}_xyz"] = keep(d / f"{name}.xyz", f"methyl-sn2-{name}.xyz")
            g["sn2"] = s2
            # One step, complex → TS → product complex; the zero (reference) is the separated pair.
            states = [
                {"kind": "reactant", "label": "R", "energy_kcal": s2["complex"], "geometry": geometry(d / "reactant.xyz", -1)},
                {"kind": "transition_state", "label": "TS‡", "energy_kcal": s2["ts"],
                 "geometry": geometry(d / "ts.xyz", -1, [[0, n - 1]], [[0, 1]])},
                {"kind": "product", "label": "P", "energy_kcal": s2["product_complex"], "geometry": geometry(d / "product.xyz", -1)},
            ]  # fmt: skip
            steps = [{"from": 0, "to": 2, "transition": 1, "irc": along(s2["irc"])}]
            reference = {"offset_kcal": -s2["complex"], "label": "CH₃Br + Cl⁻ apart"}
            profile(mcp, states, steps, "profile-methyl-sn2", reference)
        else:
            g["sn2"] = {
                "verified": search.get("verified"), "failure_reason": search.get("failure_reason"),
                # An unverified result is candidate.xyz since ReShiki #1666; earlier nightlies wrote ts.xyz.
                "saddle_xyz": keep(next(p for p in (WORK / f"{group}-search" / n for n in ("candidate.xyz", "ts.xyz")) if p.exists()),
                                   "tert-butyl-backside-saddle.xyz"),
            }  # fmt: skip
            g["ion_pair_tests"] = [ion_pair_test(group, rbr["atoms"], w) for w in (0, 3)]
            s1 = g["sn1"]
            states = [
                {"kind": "reactant", "label": "R", "energy_kcal": 0.0, "geometry": geometry(ends["reactants"], -1)},
                {"kind": "intermediate", "label": "I", "energy_kcal": s1["ions"], "geometry": geometry(ends["ions"], -1)},
                {"kind": "product", "label": "P", "energy_kcal": s1["products"], "geometry": geometry(ends["products"], -1)},
            ]  # fmt: skip
            steps = [{"from": 0, "to": 1, "transition": None}, {"from": 1, "to": 2, "transition": None}]
            profile(mcp, states, steps, "profile-tert-butyl-sn1")
        data["groups"][group] = g
        print(group, json.dumps({k: v for k, v in g.items() if k != "sn2" or "irc" not in v}), flush=True)
    commands.append(
        "reshiki --cli calculate --task optimize --method gxtb --solvent water --charge <0, +1 or −1> <each species>.xyz"
    )
    data |= {
        "geometry": geometry_facts,
        "commands": commands,
        "files": [
            *files,
            *(f"profile-{p}.{fmt}" for p in ("methyl-sn2", "tert-butyl-sn1") for fmt in ("svg", "png", "rsk")),
        ],
    }
    (OUT / "comparison.json").write_text(json.dumps(data, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    mcp = Mcp(OUT.parent)
    try:
        main(mcp)
    finally:
        mcp.close()
