"""SN1 and SN2 compared in energy: Cl⁻ + R–Br → R–Cl + Br⁻ for R = CH₃ and (CH₃)₃C, in implicit water.

Level: g-xTB with ALPB water (ReShiki adds the GFN2-xTB solvation energy, as the app does). Energies are
electronic (ΔE: no zero-point energy, no entropy), relative to each substrate's ion–dipole complex R–Br···Cl⁻.

- Methyl, SN2: `ts` from a backside complex (GFN2-xTB search, g-xTB refinement).
- tert-Butyl, SN1: the same backside start finds no SN2 saddle. The search stops at a saddle where a flat
  carbocation sits between Br and Cl, and its IRC runs to a carbocation–halide ion pair: the ionization step.
  Refined with g-xTB from that saddle and its IRC ends; the second step (chloride bonds to the cation) is a
  g-xTB search from the ion pair.
- Both substrates: the separated, optimized species (R–Br, Cl⁻, R⁺, Br⁻, R–Cl), so the complexes, the
  saddles and full ionization R–Br → R⁺ + Br⁻ can be compared from separated R–Br + Cl⁻.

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


def frame_file(path: Path, index: int, name: str) -> Path:
    frame = read_xyz_frames(path)[index]
    out = WORK / f"{name}.xyz"
    out.write_text(f"{len(frame['atoms'])}\n{frame['comment']}\n" + "".join(" ".join(a) + "\n" for a in frame["atoms"]))
    return out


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


def profile(mcp: Mcp, states: list[dict], steps: list[dict], stem: str) -> None:
    """ReShiki's placed energy profile (the app's "Place energy profile"), saved as .rsk/.svg/.png."""
    frame = next(s for s in states if s["kind"] == "transition_state")["geometry"]["frame"]
    view = drawings.flat_view([{"xyz": p} for p in frame["positions_angstrom"]])
    content = {
        "source": None, "source_key": "0" * 64, "linked": False, "method": "g-xTB", "energy_kind": "electronic",
        "unit": "kcal_per_mol", "states": states, "steps": steps, "models": "at_levels", "rotation": view,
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

    def keep(src: Path, name: str) -> str:
        shutil.copy(src, OUT / name)
        files.append(name)
        geometry_facts[name] = measure(src)
        return name

    for group in ("methyl", "tert-butyl"):
        rbr = species(f"{group}-bromide", alkyl_halide(group, "Br", 1.95), 0)
        rcl = species(f"{group}-chloride", alkyl_halide(group, "Cl", 1.80), 0)
        cation = species(f"{group}-cation", [a for i, a in enumerate(rbr["atoms"]) if i != 1], 1)
        start = backside(group, rbr["atoms"])
        n = len(rbr["atoms"]) + 1
        search = ts(
            WORK / f"{group}-search",
            "--reactant",
            str(start),
            "--form",
            f"1-{n}",
            "--break",
            "1-2",
            may_fail=group != "methyl",
        )
        g: dict = {
            "backside_search": {"verified": search.get("verified"), "failure_reason": search.get("failure_reason")}
        }
        if group == "methyl":
            sn2 = ts(WORK / "methyl-sn2", "--refine", "gxtb", "--from", str(WORK / f"{group}-search"))
            ref = sn2["energies"]["reactant"]
            d = WORK / "methyl-sn2"
            irc = [kcal(f["energy"], ref) for f in read_xyz_frames(d / "irc.xyz")]
            g["sn2"] = {
                "ts": kcal(sn2["energies"]["ts"], ref),
                "product": kcal(sn2["energies"]["product"], ref),
                "imaginary_cm1": round(sn2["frequencies_cm1"][0], 1),
                "irc": irc,
            }
            states = [
                {"kind": "reactant", "label": "R", "energy_kcal": 0.0, "geometry": geometry(d / "reactant.xyz", -1)},
                {
                    "kind": "transition_state",
                    "label": "TS‡",
                    "energy_kcal": g["sn2"]["ts"],
                    "geometry": geometry(d / "ts.xyz", -1, [[0, n - 1]], [[0, 1]]),
                },
                {
                    "kind": "product",
                    "label": "P",
                    "energy_kcal": g["sn2"]["product"],
                    "geometry": geometry(d / "product.xyz", -1),
                },
            ]
            profile(mcp, states, [{"from": 0, "to": 2, "transition": 1, "irc": along(irc)}], "profile-methyl-sn2")
            for name in ("reactant", "ts", "product"):
                g["sn2"][f"{name}_xyz"] = keep(d / f"{name}.xyz", f"methyl-sn2-{name}.xyz")
            commands += [
                f"reshiki --cli ts --reactant methyl-backside.xyz --form 1-{n} --break 1-2 {' '.join(TS)} --out-dir methyl-search",
                f"reshiki --cli ts --refine gxtb --from methyl-search {' '.join(TS)} --out-dir methyl-sn2",
            ]
        else:
            seed = WORK / f"{group}-search"
            ion = ts(
                WORK / "tert-butyl-ionization", "--refine", "gxtb", "--ts", str(seed / "ts.xyz"),
                "--reactant", str(frame_file(seed / "irc.xyz", -1, "tert-butyl-ionization-reactant")),
                "--product", str(frame_file(seed / "irc.xyz", 0, "tert-butyl-ionization-product")),
            )  # fmt: skip
            d1, d2 = WORK / "tert-butyl-ionization", WORK / "tert-butyl-capture"
            cap = ts(d2, "--method", "gxtb", "--reactant", str(d1 / "product.xyz"), "--form", f"1-{n}")
            ref = ion["energies"]["reactant"]
            irc1 = [kcal(f["energy"], ref) for f in read_xyz_frames(d1 / "irc.xyz")]
            irc2 = [kcal(f["energy"], ref) for f in read_xyz_frames(d2 / "irc.xyz")]
            sn1: dict = {
                "ts1": kcal(ion["energies"]["ts"], ref), "intermediate": kcal(ion["energies"]["product"], ref),
                "ts2": kcal(cap["energies"]["ts"], ref), "intermediate_step2": kcal(cap["energies"]["reactant"], ref),
                "product": kcal(cap["energies"]["product"], ref),
                "imaginary_cm1": [round(ion["frequencies_cm1"][0], 1), round(cap["frequencies_cm1"][0], 1)],
                "irc1": irc1, "irc2": irc2,
            }  # fmt: skip
            g["sn1"] = sn1
            states = [
                {"kind": "reactant", "label": "R", "energy_kcal": 0.0, "geometry": geometry(d1 / "reactant.xyz", -1)},
                {
                    "kind": "transition_state",
                    "label": "TS1‡",
                    "energy_kcal": g["sn1"]["ts1"],
                    "geometry": geometry(d1 / "ts.xyz", -1, [], [[0, 1]]),
                },
                {
                    "kind": "intermediate",
                    "label": "I",
                    "energy_kcal": g["sn1"]["intermediate"],
                    "geometry": geometry(d1 / "product.xyz", -1),
                },
                {
                    "kind": "transition_state",
                    "label": "TS2‡",
                    "energy_kcal": g["sn1"]["ts2"],
                    "geometry": geometry(d2 / "ts.xyz", -1, [[0, n - 1]], []),
                },
                {
                    "kind": "product",
                    "label": "P",
                    "energy_kcal": g["sn1"]["product"],
                    "geometry": geometry(d2 / "product.xyz", -1),
                },
            ]

            steps = [
                {"from": 0, "to": 2, "transition": 1, "irc": along(irc1)},
                {"from": 2, "to": 4, "transition": 3, "irc": along(irc2)},
            ]
            profile(mcp, states, steps, "profile-tert-butyl-sn1")
            for stem, src in (
                ("reactant", d1 / "reactant.xyz"),
                ("ts1", d1 / "ts.xyz"),
                ("ion-pair", d1 / "product.xyz"),
                ("ts2", d2 / "ts.xyz"),
                ("product", d2 / "product.xyz"),
            ):
                g["sn1"][f"{stem}_xyz"] = keep(src, f"tert-butyl-sn1-{stem}.xyz")
            g["backside_search"]["saddle_xyz"] = keep(seed / "ts.xyz", "tert-butyl-backside-saddle.xyz")
            commands += [
                f"reshiki --cli ts --reactant tert-butyl-backside.xyz --form 1-{n} --break 1-2 {' '.join(TS)} --out-dir tert-butyl-search",
                f"reshiki --cli ts --refine gxtb --ts tert-butyl-search/ts.xyz --reactant <IRC + end> --product <IRC − end> {' '.join(TS)} --out-dir tert-butyl-ionization",
                f"reshiki --cli ts --method gxtb --reactant tert-butyl-ionization/product.xyz --form 1-{n} {' '.join(TS)} --out-dir tert-butyl-capture",
            ]
        # From separated R–Br + Cl⁻, all optimized in water: the complex the profile starts from, full
        # ionization (R⁺ + Br⁻, Cl⁻ apart) and the products.
        sep = rbr["energy"] + cl["energy"]
        g["from_separated"] = {
            "complex": kcal(ref, sep),
            "ions": kcal(cation["energy"] + br["energy"] + cl["energy"], sep),
            "products": kcal(rcl["energy"] + br["energy"], sep),
        }
        data["groups"][group] = g
        print(group, json.dumps({k: v for k, v in g.items() if k not in ("sn1", "sn2")}), flush=True)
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
