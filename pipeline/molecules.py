"""Site data for the pages about one molecule or one conformational change, with the ReShiki CLI.

- molecules/<id>/molecule.toml + input.xyz: a g-xTB minimum (opt+freq) and its canonical orbitals.
- conformations/<id>/conformation.toml + input.xyz: a relaxed dihedral scan (each angle set by turning one end,
  the four atoms that define it held fixed while the rest relaxes), or a transition-state search between two
  conformers (`ts`), with the minima found on the way.

site/public/data/README.md describes the output. Usage: uv run pipeline/molecules.py [id ...]
Then `bun pipeline/molecule_pictures.ts` draws the key orbitals of the molecule pages.
Every page also gets ReShiki drawings (.rsk, .svg): a molecule its 2D structure and MO diagram, a conformation
its energy profile with a 3D model at each level. `--drawings` redraws only these, from the data already built.
"""

import json
import re
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

import build
import conformers
import drawings
import models
import numpy as np

ROOT = build.ROOT
DATA = ROOT / "site" / "public" / "data"
THREADS = "2"  # the machine is shared
PI = 0.8  # share of an orbital's weight in p functions across the plane (or the axis) that makes it π


def calculate(xyz: Path, task: str, fix: list[int] | None = None, spin: list[str] | None = None) -> dict:
    """`reshiki --cli calculate` with g-xTB, tight convergence; fix holds 0-based atoms in place; spin adds
    `--charge` and `--uhf`."""
    args = ["calculate", "--task", task, "--method", "gxtb", "--convergence", "tight", "--threads", THREADS, *(spin or [])]
    if fix:
        args += ["--fix", ",".join(str(a + 1) for a in fix)]
    value = json.loads(build.run(build.cli(*args, str(xyz))))["value"]
    if not value["optimization"]["converged"]:
        raise RuntimeError(f"{xyz.name}: optimization did not converge")
    if task == "opt+freq" and value["frequencies"]["imaginary"]:
        raise RuntimeError(f"{xyz.name}: not a minimum ({value['frequencies']['imaginary']} imaginary frequencies)")
    return value


def write_xyz(path: Path, atoms: list, energy: float, comment: str = "") -> None:
    rows = [f"{el} {x:.8f} {y:.8f} {z:.8f}" for el, (x, y, z) in atoms]
    path.write_text(f"{len(atoms)}\nE={energy:.10f} {comment}\n" + "\n".join(rows) + "\n")


def parse(xyz_text: str) -> list:
    lines = xyz_text.strip().splitlines()
    return [(a[0], np.array([float(v) for v in a[1:4]])) for a in (ln.split() for ln in lines[2 : 2 + int(lines[0])])]


def read(path: Path) -> list:
    return parse(path.read_text())


def quaternion(m: np.ndarray) -> list[float]:
    """[w, x, y, z] of the rotation matrix m (rows: where the view's x, y, z axes come from)."""
    w = np.sqrt(max(0.0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    x = np.copysign(np.sqrt(max(0.0, 1 + m[0, 0] - m[1, 1] - m[2, 2])) / 2, m[2, 1] - m[1, 2])
    y = np.copysign(np.sqrt(max(0.0, 1 - m[0, 0] + m[1, 1] - m[2, 2])) / 2, m[0, 2] - m[2, 0])
    z = np.copysign(np.sqrt(max(0.0, 1 - m[0, 0] - m[1, 1] + m[2, 2])) / 2, m[1, 0] - m[0, 1])
    return [round(float(v), 6) for v in (w, x, y, z)]


def view(atoms: list, u: np.ndarray | None = None, tilt: float = 25) -> list[float]:
    """Rotation for pictures and the 3D view: direction `u` (default: the farthest-apart heavy atoms) left to right,
    the molecule's plane (its flattest direction) seen from `tilt` degrees above, so π lobes show above and below."""
    xyz = np.array([p for _, p in atoms])
    if u is None:
        heavy = [i for i, (el, _) in enumerate(atoms) if el != "H"]
        heavy = heavy if len(heavy) > 1 else list(range(len(atoms)))
        a, b = max(((a, b) for a in heavy for b in heavy), key=lambda ab: np.linalg.norm(xyz[ab[1]] - xyz[ab[0]]))
        u = xyz[b] - xyz[a]
    u = u / np.linalg.norm(u)
    centred = xyz - xyz.mean(axis=0)
    flat = np.linalg.svd(centred)[2]  # principal directions, flattest last
    n = next(d - (d @ u) * u for d in flat[::-1] if abs(d @ u) < 0.9)
    n /= np.linalg.norm(n)
    w = np.cross(n, u)
    t = np.radians(tilt)
    # u -> x; n -> (0, cos t, sin t), up and a little towards the viewer; w completes the right-handed set.
    target = np.array([[1, 0, 0], [0, np.sin(t), -np.cos(t)], [0, np.cos(t), np.sin(t)]])
    return quaternion(target.T @ np.array([u, w, n]))


def newman(atoms: list, front: int, back: int, up: int) -> list[float]:
    """Rotation that looks down the front→back bond (a Newman projection), atom `up` on the front carbon at the top."""
    xyz = np.array([p for _, p in atoms])
    z = xyz[front] - xyz[back]  # the front carbon is nearer the viewer (+z)
    z /= np.linalg.norm(z)
    y = xyz[up] - xyz[front]
    y -= (y @ z) * z
    y /= np.linalg.norm(y)
    return quaternion(np.array([np.cross(y, z), y, z]))


def pi_character(orb: dict, atoms: list, linear: bool) -> list[float]:
    """For each orbital, the share of its weight (c²) in p functions across the molecular plane, or, for a linear
    molecule, perpendicular to its axis: about 1 for a π orbital, 0 for σ."""
    xyz = np.array([p for _, p in atoms])
    centred = xyz - xyz.mean(axis=0)
    axis = np.linalg.svd(centred)[2][0 if linear else -1]
    out = []
    for c in orb["coefficients"]:
        c, mu, pi = np.array(c), 0, 0.0
        for s in orb["shells"]:
            n = 2 * s["l"] + 1 if s["pure"] and s["l"] > 1 else (s["l"] + 1) * (s["l"] + 2) // 2
            if s["l"] == 1:  # x, y, z
                along = c[mu : mu + 3] @ axis
                pi += c[mu : mu + 3] @ c[mu : mu + 3] - along**2 if linear else along**2
            mu += n
        out.append(round(float(pi / (c @ c)), 3))
    return out


def p_signs(orb: dict, index: int, atoms: list, pi_atoms: list[int]) -> list[float]:
    """The coefficient of each π atom's p function across the plane (its 2p_z), scaled to the largest."""
    xyz = np.array([p for _, p in atoms])
    normal = np.linalg.svd(xyz - xyz.mean(axis=0))[2][-1]
    c, mu, out = np.array(orb["coefficients"][index]), 0, {}
    for s in orb["shells"]:
        n = 2 * s["l"] + 1 if s["pure"] and s["l"] > 1 else (s["l"] + 1) * (s["l"] + 2) // 2
        if s["l"] == 1 and s["atom"] in pi_atoms:
            out[s["atom"]] = out.get(s["atom"], 0.0) + float(c[mu : mu + 3] @ normal)
        mu += n
    v = np.array([out[a] for a in pi_atoms])
    return [round(float(x), 3) for x in v / np.abs(v).max()]


def p_axis(orb: dict, index: int) -> np.ndarray:
    """The direction of an orbital's p functions (summed over atoms)."""
    c, mu, out = np.array(orb["coefficients"][index]), 0, np.zeros(3)
    for s in orb["shells"]:
        n = 2 * s["l"] + 1 if s["pure"] and s["l"] > 1 else (s["l"] + 1) * (s["l"] + 2) // 2
        if s["l"] == 1:
            out += c[mu : mu + 3]
        mu += n
    return out


def shares(orb: dict, index: int, n_atoms: int) -> list[float]:
    """Share of the orbital's c² on each atom (a rough measure in a non-orthogonal basis, as on the reaction pages)."""
    c, mu, out = np.array(orb["coefficients"][index]), 0, np.zeros(n_atoms)
    for s in orb["shells"]:
        n = 2 * s["l"] + 1 if s["pure"] and s["l"] > 1 else (s["l"] + 1) * (s["l"] + 2) // 2
        out[s["atom"]] += c[mu : mu + n] @ c[mu : mu + n]
        mu += n
    return [round(float(v), 3) for v in out / out.sum()]


def nodes(signs: list[float], ring: bool) -> int:
    """Sign changes between neighbouring π atoms (atoms with < 0.2 of the largest coefficient skipped); a ring's
    nodal planes are half its sign changes."""
    s = [np.sign(v) for v in signs if abs(v) >= 0.2]
    changes = sum(a != b for a, b in zip(s, s[1:] + (s[:1] if ring else [])))
    return int(changes // 2 if ring else changes)


def label(index: int, homo: int) -> str:
    if index <= homo:
        return "HOMO" if index == homo else f"HOMO−{homo - index}"
    return "LUMO" if index == homo + 1 else f"LUMO+{index - homo - 1}"


def index_of(name: str, homo: int) -> int:
    m = re.fullmatch(r"(HOMO|LUMO)(?:([-+−])(\d+))?", name)
    if not m:
        raise RuntimeError(f"bad orbital label {name}")
    return (homo if m[1] == "HOMO" else homo + 1) + (int(m[3]) * (1 if m[2] == "+" else -1) if m[3] else 0)


def measure(atoms: list, idx: list[int]) -> float:
    """Bond length (pm), angle or dihedral (°) between 0-based atoms."""
    p = [atoms[i][1] for i in idx]
    if len(p) == 2:
        return round(float(np.linalg.norm(p[1] - p[0])) * 100, 1)
    if len(p) == 3:
        a, b = p[0] - p[1], p[2] - p[1]
        return round(float(np.degrees(np.arccos(a @ b / np.linalg.norm(a) / np.linalg.norm(b)))), 1)
    return round(dihedral(atoms, idx), 1)


def dihedral(atoms: list, idx: list[int]) -> float:
    """Dihedral angle in [0, 360)."""
    p0, p1, p2, p3 = (atoms[i][1] for i in idx)
    b0, b1, b2 = p0 - p1, p2 - p1, p3 - p2
    b1 = b1 / np.linalg.norm(b1)
    v, w = b0 - (b0 @ b1) * b1, b2 - (b2 @ b1) * b1
    return float(np.degrees(np.arctan2(np.cross(b1, v) @ w, v @ w))) % 360


def turn(atoms: list, idx: list[int], target: float) -> list:
    """Set the dihedral idx to `target` degrees by turning the end on idx[2]'s side about the idx[1]–idx[2] bond."""
    j, k = idx[1], idx[2]
    graph = conformers.bonds([[el, *map(str, p)] for el, p in atoms]) - {(min(j, k), max(j, k))}
    side, todo = {k}, [k]
    while todo:
        a = todo.pop()
        for x, y in graph:
            for b in (y,) if x == a else (x,) if y == a else ():
                if b not in side:
                    side.add(b)
                    todo.append(b)
    if j in side:
        raise RuntimeError("the dihedral's bond is in a ring")
    axis = atoms[k][1] - atoms[j][1]
    axis /= np.linalg.norm(axis)
    t = np.radians(target - dihedral(atoms, idx))
    # Rodrigues' rotation; the sign makes the dihedral increase by t.
    kx = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
    rot = np.eye(3) + np.sin(t) * kx + (1 - np.cos(t)) * kx @ kx
    out = [(el, (rot @ (p - atoms[k][1]) + atoms[k][1]) if i in side else p) for i, (el, p) in enumerate(atoms)]
    if abs((dihedral(out, idx) - target + 180) % 360 - 180) > 0.01:
        raise RuntimeError("turning the end did not set the dihedral")
    return out


def superpose(atoms: list, onto: list) -> list:
    """`atoms` turned and moved onto `onto` (same atom order) by the least-squares fit (Kabsch)."""
    p, q = np.array([v for _, v in atoms]), np.array([v for _, v in onto])
    pc, qc = p.mean(axis=0), q.mean(axis=0)
    u, _, vt = np.linalg.svd((p - pc).T @ (q - qc))
    d = np.sign(np.linalg.det(u @ vt))
    rot = u @ np.diag([1, 1, d]) @ vt
    return [(el, (v - pc) @ rot + qc) for (el, _), v in zip(atoms, p)]


def common(spec: dict, kind: str, rid: str, value: dict, version: str) -> dict:
    keys = ("title", "order", "chapter", "section", "section_title", "openstax", "summary", "look_for")
    return {
        "id": rid,
        "kind": kind,
        **{k: spec[k] for k in keys if k in spec},
        "also": spec.get("also", []),
        "level": "g-xTB, gas phase",
        "reshiki_version": version,
        "engine": f"{value['engine']['name']} {value['engine']['version']}",
    }


def molecule(rid: str, version: str) -> dict:
    src, out = ROOT / "molecules" / rid, DATA / rid
    spec = tomllib.loads((src / "molecule.toml").read_text())
    print(f"== {rid}", flush=True)
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    shutil.copy(src / "input.xyz", out / "input.xyz")
    charge, uhf = spec.get("charge", 0), spec.get("unpaired", 0)  # an ion's charge; a radical's unpaired electrons
    spin = [*(["--charge", str(charge)] if charge else []), *(["--uhf", str(uhf)] if uhf else [])]
    value = calculate(src / "input.xyz", "opt+freq", spin=spin)
    atoms = parse(value["optimization"]["xyz"])
    write_xyz(out / "structure.xyz", atoms, value["energy_hartree"], f"g-xTB minimum, ReShiki {version}")
    orb = build.orbitals(out / "structure.xyz", charge, uhf=uhf, localize=True)  # a radical's: the α-spin orbitals
    (out / "orbitals.json").write_text(json.dumps(orb, separators=(",", ":")))
    planar = spec.get("shape") in ("planar", "linear")
    pi = pi_character(orb, atoms, spec.get("shape") == "linear") if planar else None
    pi_atoms = [a - 1 for a in spec.get("pi_atoms", [])]

    keys = []
    for k in spec.get("key_orbitals", []):
        i = index_of(k["orbital"], orb["homo"])
        entry = {"orbital": label(i, orb["homo"]), "index": i, "caption": k["caption"], "energy_ev": orb["energies_ev"][i]}
        if k.get("pi") is not None and pi is not None and (pi[i] >= PI) != k["pi"]:
            raise RuntimeError(f"{rid} {k['orbital']}: π character {pi[i]}, but the caption says pi = {k['pi']}")
        if pi_atoms:
            entry["p_coefficients"] = p_signs(orb, i, atoms, pi_atoms)
            entry["nodes"] = nodes(entry["p_coefficients"], spec.get("ring", False))
            if "nodes" in k and k["nodes"] != entry["nodes"]:
                raise RuntimeError(f"{rid} {k['orbital']}: {entry['nodes']} nodes, the caption says {k['nodes']}")
        if pi is not None:
            entry["pi"] = pi[i] >= PI
        entry["atom_shares"] = share = shares(orb, i, len(atoms))
        entry["degenerate"] = int(sum(abs(e - orb["energies_ev"][i]) < 0.02 for e in orb["energies_ev"]))
        heavy = [a for a, (el, _) in enumerate(atoms) if el != "H"]
        if "larger_on" in k and max(heavy, key=lambda a: share[a]) != k["larger_on"] - 1:
            raise RuntimeError(f"{rid} {k['orbital']}: not largest on atom {k['larger_on']}: {entry['atom_shares']}")
        keys.append(entry)
        print(f"  {entry['orbital']} {entry['energy_ev']:.2f} eV π={pi[i] if pi else '-'} {entry.get('p_coefficients', '')}", flush=True)

    # A central atom's degenerate orbitals are any mix of the set: view the drawn one along its own p axis.
    along = p_axis(orb, index_of(spec["view_orbital"], orb["homo"])) if "view_orbital" in spec else None
    if "view_axis" in spec:  # left to right: from the centre of the first atoms to the centre of the second
        ends = [np.mean([atoms[a - 1][1] for a in group], axis=0) for group in spec["view_axis"]]
        along = ends[1] - ends[0]
    freqs = value["frequencies"]["frequencies_cm1"]
    manifest = common(spec, "molecule", rid, value, version) | {
        "energy_hartree": value["energy_hartree"],
        **({"charge": charge} if charge else {}),
        **({"unpaired": uhf} if uhf else {}),
        "dipole_debye": round(value["dipole_debye"], 2),
        **{k: spec[k] for k in ("dipole_book", "show_charges", "featured") if k in spec},
        "charges": value["charges"],
        "lowest_frequency_cm1": round(min(freqs), 1),
        "homo_lumo_gap_ev": round(value["homo_lumo_gap_ev"], 2),
        "geometry": [
            {"name": g["name"], "atoms": [a - 1 for a in g["atoms"]], "value": measure(atoms, [a - 1 for a in g["atoms"]]),
             "unit": "pm" if len(g["atoms"]) == 2 else "°", **({"book": g["book"]} if "book" in g else {})}
            for g in spec.get("geometry", [])
        ],
        "key_orbitals": keys,
        "pi_character": pi,
        "view": view(atoms, along, spec.get("tilt", 25)),
        "orbitals": "orbitals.json",
        "commands": [
            " ".join(["reshiki --cli calculate --task opt+freq --method gxtb", *spin, "--convergence tight input.xyz"]),
            " ".join(["reshiki --cli calc --task orbitals --method gxtb --localize ibo", *spin, "structure.xyz"]),
        ],
        "figures": {"orbitals": []},  # filled by molecule_pictures.ts
        "files": ["input.xyz", "structure.xyz", "orbitals.json"],
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
    # The orbital pictures, drawn by ReShiki's headless scene; the script adds them to manifest.json.
    subprocess.run(["bun", str(ROOT / "pipeline" / "molecule_pictures.ts"), rid], check=True)
    print(f"  gap {manifest['homo_lumo_gap_ev']} eV, dipole {manifest['dipole_debye']} D, lowest frequency {min(freqs)} cm-1")
    return manifest


def conformation(rid: str, version: str) -> dict:
    src, out, work = ROOT / "conformations" / rid, DATA / rid, ROOT / "work" / rid
    spec = tomllib.loads((src / "conformation.toml").read_text())
    print(f"== {rid}", flush=True)
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    work.mkdir(parents=True, exist_ok=True)
    shutil.copy(src / "input.xyz", out / "input.xyz")
    relaxed = calculate(src / "input.xyz", "opt+freq")
    e0, start = relaxed["energy_hartree"], parse(relaxed["optimization"]["xyz"])
    kcal = lambda e: round((e - e0) * build.HARTREE_KCAL, 3)
    minima = {}

    def minimum(name: str, atoms: list | None, title: str) -> None:
        """A fully relaxed minimum (opt+freq, no imaginary frequency) started from `atoms`; None: the input's."""
        if atoms is not None:
            write_xyz(work / f"{name}-start.xyz", atoms, 0.0)
        value = relaxed if atoms is None else calculate(work / f"{name}-start.xyz", "opt+freq")
        found = parse(value["optimization"]["xyz"])
        write_xyz(out / f"{name}.xyz", found, value["energy_hartree"], f"{title}, g-xTB minimum")
        minima[name] = {"name": title, "kcal": kcal(value["energy_hartree"]), "xyz": f"{name}.xyz",
                        "lowest_frequency_cm1": round(min(value["frequencies"]["frequencies_cm1"]), 1)}
        if "dihedral" in spec:
            minima[name]["dihedral"] = round(dihedral(found, [a - 1 for a in spec["dihedral"]]), 1) % 360

    idx = [a - 1 for a in spec.get("dihedral", [])]
    transition_states = []

    def search(t: dict, reactant: Path, product: Path) -> Path:
        """A g-xTB transition-state search between two conformers (one verified saddle point and its IRC)."""
        d = work / f"ts-{t['id']}"
        if not (d / "report.json").exists():
            shutil.rmtree(d, ignore_errors=True)
            build.run(build.cli("ts", "--method", "gxtb", "--reactant", str(reactant), "--product", str(product),
                                "--workers", THREADS, "--out-dir", str(d)))
        report = json.loads((d / "report.json").read_text())
        if not report.get("verified"):
            raise RuntimeError(f"{rid} {t['id']}: transition state not verified: {report.get('failure_reason')}")
        shutil.copy(d / "ts.xyz", out / f"ts-{t['id']}.xyz")
        entry = {"name": t["name"], "kcal": kcal(report["energies"]["ts"]), "xyz": f"ts-{t['id']}.xyz",
                 "imaginary_cm1": round(report["frequencies_cm1"][0], 1),
                 "ends_kcal": [kcal(report["energies"]["reactant"]), kcal(report["energies"]["product"])]}
        if idx:  # against the scan's nearest point, where the four atoms were held: their two bond angles
            ts = read(d / "ts.xyz")
            entry["dihedral"] = at = round(dihedral(ts, idx), 1) % 360
            k = min(range(len(angles)), key=lambda k: abs((angles[k] - at + 180) % 360 - 180))
            entry["scan"] = {"frame": k, "kcal": kcal(energies[k]), "angles": [measure(frames[k], idx[:3]), measure(frames[k], idx[1:])]}
            entry["angles"] = [measure(ts, idx[:3]), measure(ts, idx[1:])]
        transition_states.append(entry)
        return d

    if idx:
        angles = list(range(0, 361, spec.get("step", 15)))
        frames, energies, atoms = [], [], start
        for angle in angles:
            write_xyz(work / f"scan-{angle:03d}.xyz", turn(atoms, idx, angle), 0.0)
            value = calculate(work / f"scan-{angle:03d}.xyz", "optimize", fix=idx)
            atoms = parse(value["optimization"]["xyz"])
            write_xyz(work / f"frame-{angle:03d}.xyz", atoms, value["energy_hartree"])
            frames.append(atoms)
            energies.append(value["energy_hartree"])
        with (out / "scan.xyz").open("w") as f:
            for angle, atoms, e in zip(angles, frames, energies):
                f.write(f"{len(atoms)}\nE={e:.10f} dihedral={angle}\n")
                f.write("".join(f"{el} {x:.8f} {y:.8f} {z:.8f}\n" for el, (x, y, z) in atoms))
        for name, m in spec["minima"].items():
            minimum(name, None if m["start"] == "input" else frames[angles.index(m["start"])], m["name"])
        for t in spec.get("transition_states", []):
            search(t, out / f"{t['reactant']}.xyz", work / f"frame-{t['product']:03d}.xyz")
        coordinate = {"label": spec["coordinate"], "unit": "°", "atoms": idx, "names": [f"{start[a][0]}{a + 1}" for a in idx]}
        x = angles
        fixed = ",".join(str(a + 1) for a in idx)
        commands = [
            "reshiki --cli calculate --task opt+freq --method gxtb --convergence tight input.xyz",
            f"reshiki --cli calculate --task optimize --method gxtb --convergence tight --fix {fixed} scan-<angle>.xyz",
        ]
        looks = {"side": view(frames[0], frames[0][idx[2]][1] - frames[0][idx[1]][1], 20), "newman": newman(frames[0], idx[1], idx[2], idx[0])}
        points = [{"name": p["name"], "frame": angles.index(p["at"])} for p in spec.get("points", [])]
    else:  # transition states in a row, each product the next reactant: their IRCs joined are the curve
        frames, energies, points = [], [], []
        for t in spec["transition_states"]:
            d = search(t, src / t["reactant"], src / t["product"])
            irc = build.read_xyz_frames(d / "irc.xyz")
            segment = [[(a[0], np.array([float(v) for v in a[1:4]])) for a in f["atoms"]] for f in irc]
            if frames:  # each search has its own orientation: lay this path onto the end of the last
                segment = [superpose(f, frames[-1]) for f in segment]
            else:
                points.append({"name": spec["ends"][t["reactant"]], "frame": 0})
            e = [f["energy"] for f in irc]
            points += [{"name": t["name"], "frame": len(frames) + e.index(max(e))},
                       {"name": spec["ends"][t["product"]], "frame": len(frames) + len(e) - 1}]
            frames += segment
            energies += e
        for name, m in spec["minima"].items():
            minimum(name, None if m["start"] == "input" else read(src / m["start"]), m["name"])
        with (out / "scan.xyz").open("w") as f:
            for atoms, e in zip(frames, energies):
                f.write(f"{len(atoms)}\nE={e:.10f}\n" + "".join(f"{el} {x:.8f} {y:.8f} {z:.8f}\n" for el, (x, y, z) in atoms))
        for t in spec["transition_states"]:
            for name in (t["reactant"], t["product"]):
                if not (out / name).exists():
                    shutil.copy(src / name, out / name)
        coordinate = {"label": spec["coordinate"], "unit": ""}
        x = list(range(len(frames)))
        commands = []
        looks = {"side": view(frames[0], None, spec.get("tilt", 20))}
    xyz_name = lambda f: f if isinstance(f, str) and f.endswith(".xyz") else f"frame-{f:03d}.xyz" if isinstance(f, int) else f"{f}.xyz"
    commands += [f"reshiki --cli ts --method gxtb --reactant {xyz_name(t['reactant'])} --product {xyz_name(t['product'])} --out-dir ts-{t['id']}"
                 for t in spec.get("transition_states", [])]

    rel = [kcal(e) for e in energies]
    manifest = common(spec, "conformation", rid, relaxed, version) | {
        "coordinate": coordinate,
        "x": x,
        "kcal": rel,
        "frames": "scan.xyz",
        "minima": minima,
        "transition_states": transition_states,
        "points": [p | {"kcal": rel[p["frame"]]} for p in points],
        "book": spec.get("book", []),
        "views": looks,
        "commands": commands,
        "files": list(dict.fromkeys(["input.xyz", "scan.xyz", *(m["xyz"] for m in [*minima.values(), *transition_states]),
                                     *(f for t in spec.get("transition_states", []) for f in (t["reactant"], t["product"])
                                       if isinstance(f, str) and f.endswith(".xyz"))])),
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
    print(f"  {len(x)} frames, highest {max(rel):.2f} kcal/mol; minima " + ", ".join(f"{m['name']} {m['kcal']:.2f}" for m in [*minima.values(), *transition_states]))
    return manifest


def rsk_drawings(rid: str) -> None:
    """The page's ReShiki drawings, added to its manifest's figures and files."""
    out = DATA / rid
    manifest = json.loads((out / "manifest.json").read_text())
    mcp = build.Mcp(out)
    try:
        spec = tomllib.loads(next(ROOT.glob(f"*/{rid}/*.toml")).read_text())
        if manifest["kind"] == "molecule":
            mol = {"smiles": spec["smiles"], "label": "", "coefficient": 1, "rotation": 0, "compact": False}
            proposal = {"explanation": "", "replace_ids": [], "molecules": [mol], "reactions": [], "sketch": None,
                        "composition": {"arrangement": "rows", "columns": 1, "width_pt": 540, "preserve_details": True}}
            handle = mcp.tool("compose", {"proposal": proposal, "style_document": None})["value"]["document"]
            drawings.save(mcp, handle, out, "structure", ("rsk", "svg"))
            drawings.mo_diagram(mcp, json.loads((out / manifest["orbitals"]).read_text()), out, "mo")
            (out / "mo.png").unlink()
            manifest["figures"] |= {"structure": {"svg": "structure.svg", "rsk": "structure.rsk"}, "mo": {"svg": "mo.svg", "rsk": "mo.rsk"}}
            added = ["structure.rsk", "mo.rsk"]
        else:
            frames = [[{"el": a[0], "xyz": [float(v) for v in a[1:4]]} for a in f["atoms"]] for f in build.read_xyz_frames(out / manifest["frames"])]
            drawings.conformation_profile(mcp, manifest, frames, out)
            (out / "profile.png").unlink()
            manifest["figures"] = {"profile": {"svg": "profile.svg", "rsk": "profile.rsk"}}
            added = ["profile.rsk"]
    finally:
        mcp.close()
    manifest["files"] = list(dict.fromkeys([*manifest["files"], *added]))
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
    mcp = build.Mcp(out)
    try:  # each structure's ReShiki file: the drawing with the 3D model
        models.molecule(mcp, rid, spec["smiles"])
    finally:
        mcp.close()


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    every = {p.parent.name: p for p in [*ROOT.glob("molecules/*/molecule.toml"), *ROOT.glob("conformations/*/conformation.toml")]}
    version = json.loads(build.run(build.cli("info")))["versions"]["app"]
    failed = []
    for rid in args or sorted(every):
        try:
            if "--drawings" not in sys.argv:
                (molecule if every[rid].name == "molecule.toml" else conformation)(rid, version)
            rsk_drawings(rid)
        except RuntimeError as err:
            print(f"  ! {rid} failed: {err}", flush=True)
            failed.append(rid)
    build.write_index()
    if failed:
        sys.exit(f"failed: {', '.join(failed)}")


if __name__ == "__main__":
    main()
