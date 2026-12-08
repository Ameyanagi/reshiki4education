"""ReShiki drawings: the scheme, the mechanism and the 2D structures from reactions/<id>/drawings.toml,
and the energy profile and MO level diagrams from the calculated data.

Every figure keeps ReShiki's default drawing style; this module only supplies content and positions.

Each drawing is a ReShiki sketch (MCP `compose` with `proposal.sketch`) in bond-length units, x right, y down.
The sketch schema has no curved arrows, lone pairs, partial charges, brackets or reaction roles, so those
are added to the native .rsk JSON that ReShiki saved, and the result goes back through MCP `import` for the
final .rsk, .svg and .png. The energy profile and the MO diagrams are ReShiki's own placed figures (the app's
"Place energy profile" and "Place MO diagram"), written as native graphics and laid out by ReShiki. All coordinates in the TOML are sketch coordinates and all indices are zero-based.

    atoms    = [[element, x, y, charge?, hydrogens?]]  hydrogens default to a filled valence on carbon, 0 elsewhere
    bonds    = [[a, b, order?, display?]]         display: plain, bold, wedge, hash, hashed, wavy;
                                                   order 7 is a partial double bond, drawn solid plus dashed;
                                                   order 5 with display dashed is the forming or breaking bond of a
                                                   TS: one dashed line that still holds the species together
    arrows   = [[x1, y1, x2, y2]]                  straight reaction arrows
    captions = [[text, x, y]]                      top-left corner
    carbons  = [atom]                              carbons drawn with a "C" label
    hide_charge = [atom]                           atoms whose charge counts but is not printed (a TS drawn with δ marks)
    steps    = [{arrow, reactants, products}]      ReShiki reaction records: `arrow` indexes `arrows`, and reactants
                                                   and products are lists of species, each a list of atoms. A mechanism
                                                   has one record, reactants to products; the drawn TS takes no role.
                                                   An arrow without a record of its own repeats the first one, so
                                                   ReShiki never takes the drawn TS for the other side of an arrow
    maps     = [[atom, number]]                    reaction atom-map numbers: the same number on a reactant atom and
                                                   the product atom it becomes (needed when both are one compound)
    show_maps = true                               print the map numbers (ReShiki's default; off here unless asked)
    lone_pairs = [[atom, angle, ...]]              degrees, 0 right, 90 down; only where the reaction is about a lone
                                                   pair (nitrogen inversion): curved arrows start at the atom instead
    partial  = [[atom, "+" or "-", angle]]         δ+ / δ− marks
    charge_at = [[atom, angle]]                    where an atom's charge is printed, to keep it off an arrow or bond
    curved   = [[x1, y1, x2, y2, bend]]            electron-pair arrows; bend is the bulge as a fraction of the
                                                   length, positive to the left of the direction of travel;
                                                   or [x1, y1, cx1, cy1, cx2, cy2, x2, y2] with Bézier controls
    brackets = [[x1, y1, x2, y2, superscript]]
"""

import json
import math
from pathlib import Path

WORLD = 42.0  # drawing units per bond length in ReShiki's default style


def sketch(spec: dict) -> dict:
    def point(x: float, y: float) -> dict:
        return {"x": x, "y": y}

    # ReShiki takes a sketch's hydrogen counts as exact, so every carbon gets the count that fills its valence;
    # a partial double bond (order 7) counts 1.5 and a forming or breaking bond (order 5) counts 0.5.
    bonded = [0.0] * len(spec["atoms"])
    for bond in spec.get("bonds", []):
        order = bond[2] if len(bond) > 2 else 1
        for end in bond[:2]:
            bonded[end] += {7: 1.5, 5: 0.5}.get(order, order)

    def hydrogens(i: int, a: list) -> int:
        if len(a) > 4:
            return a[4]
        return max(0, round(4 - bonded[i] - abs(a[3] if len(a) > 3 else 0))) if a[0] == "C" else 0

    return {
        "atoms": [
            {
                "element": a[0],
                "x": a[1],
                "y": a[2],
                "charge": a[3] if len(a) > 3 else 0,
                "hydrogens": hydrogens(i, a),
                "isotope": 0,
                "variable": None,
                "color": None,
            }
            for i, a in enumerate(spec["atoms"])
        ],
        "bonds": [
            {
                "a": b[0],
                "b": b[1],
                "order": b[2] if len(b) > 2 else 1,
                "display": b[3] if len(b) > 3 else "plain",
                "ring_arc": False,
            }
            for b in spec.get("bonds", [])
        ],
        "arrows": [{"start": point(a[0], a[1]), "end": point(a[2], a[3])} for a in spec.get("arrows", [])],
        "captions": [{"text": c[0], "position": point(c[1], c[2]), "color": None} for c in spec.get("captions", [])],
        "abbreviations": [],
        "centroids": [],
        "ligands": [],
        "shapes": [],
        "tilts": [],
    }


def subset(spec: dict, keep: list[int]) -> dict:
    """The part of a drawing made of the given atoms: one species or one panel of the mechanism. Lone pairs
    are left out: a structure on its own has no curved arrow that needs one."""
    index = {old: new for new, old in enumerate(keep)}
    xs = [spec["atoms"][i][1] for i in keep]
    bonds = [(k, b) for k, b in enumerate(spec.get("bonds", [])) if b[0] in index and b[1] in index]
    return {
        "atoms": [spec["atoms"][i] for i in keep],
        "bonds": [[index[b[0]], index[b[1]], *b[2:]] for _, b in bonds],
        "captions": [c for c in spec.get("captions", []) if min(xs) < c[1] < max(xs)],
        "carbons": [index[i] for i in spec.get("carbons", []) if i in index],
        "hide_charge": [index[i] for i in spec.get("hide_charge", []) if i in index],
        **{
            k: [[index[m[0]], *m[1:]] for m in spec.get(k, []) if m[0] in index]
            for k in ("partial", "charge_at", "maps")
        },
        "brackets": [b for b in spec.get("brackets", []) if b[0] < min(xs) and max(xs) < b[2]],
    }


def decorate(doc: dict, spec: dict) -> None:
    """Add what the sketch schema cannot express to a native drawing, in place."""
    atoms = doc["atoms"]  # in sketch order
    serial = max(
        o["id"] for kind in ("atoms", "annotations", "arrows", "graphics", "groups") for o in doc.get(kind, [])
    )

    def world(x: float, y: float) -> dict:
        return {"x": round(x * WORLD, 3), "y": round(y * WORLD, 3)}

    def mark(atom: dict, kind: str, angle: float) -> None:
        # Labels are wider than tall, so marks sit on an ellipse around them.
        t = math.radians(angle)
        rx = (0.36 if len(atom["element"]) == 1 else 0.5) * WORLD
        ry = 0.4 * WORLD
        if kind != "lone_pair":
            pad = (0.2 if kind == "charge" else 0.1) * WORLD
            rx, ry = rx + pad, ry + pad
        marks = atom.setdefault("marks", [])
        marks.append(
            {
                "id": len(marks) + 1,
                "kind": kind,
                "offset": {"x": round(rx * math.cos(t), 3), "y": round(ry * math.sin(t), 3)},
                "angle": (angle + 90) % 180 if kind == "lone_pair" else 0.0,
                "size_pt": None,
            }
        )
        atom["mark_serial"] = len(marks)

    for i in spec.get("carbons", []):
        atoms[i].setdefault("display", {})["carbons"] = "all"
    for bond in doc["bonds"]:
        if bond["order"] == 7:  # the sketch draws a partial double bond as two solid lines
            bond["secondary_display"] = "dashed"
    for i, number in spec.get("maps", []):
        atoms[i]["map_num"] = number
    if spec.get("maps"):
        doc["atom_labels"]["maps"] = spec.get("show_maps", False)
    for i in spec.get("hide_charge", []):
        atoms[i].setdefault("display", {})["hide_charge"] = True
    for i, *angles in spec.get("lone_pairs", []):
        for angle in angles:
            mark(atoms[i], "lone_pair", angle)
    for i, sign, angle in spec.get("partial", []):
        mark(atoms[i], "partial_positive" if sign == "+" else "partial_negative", angle)
    for i, angle in spec.get("charge_at", []):
        mark(atoms[i], "charge", angle)
    for curve in spec.get("curved", []):
        if len(curve) == 5:
            x1, y1, x2, y2, bend = curve
            dx, dy = x2 - x1, y2 - y1
            nx, ny = dy * bend, -dx * bend
            curve = [x1, y1, x1 + dx / 3 + nx, y1 + dy / 3 + ny, x2 - dx / 3 + nx, y2 - dy / 3 + ny, x2, y2]
        serial += 1
        doc["arrows"].append(
            {
                "id": serial,
                "start": world(*curve[:2]),
                "end": world(*curve[6:]),
                "kind": "curved",
                "cubic": [world(*curve[2:4]), world(*curve[4:6])],
            }
        )
    straight = [arrow["id"] for arrow in doc["arrows"] if arrow["kind"] != "curved"]  # in sketch order
    steps = spec.get("steps", [])
    covered = {step["arrow"] for step in steps}
    steps = steps + [steps[0] | {"arrow": k} for k in range(len(straight)) if steps and k not in covered]
    for step in steps:

        def species(groups: list[list[int]]) -> list[dict]:
            return [{"atoms": [atoms[i]["id"] for i in group], "coefficient": 1} for group in groups]

        doc.setdefault("reactions", []).append(
            {
                "arrow": straight[step["arrow"]],
                "reactants": species(step["reactants"]),
                "products": species(step["products"]),
                "agents": [],
                "annotations": [],
            }
        )
    for x1, y1, x2, y2, superscript in spec.get("brackets", []):
        serial += 1
        doc.setdefault("graphics", []).append(
            {
                "id": serial,
                "kind": "brackets",
                "origin": world(x1, y1),
                "axis_x": world(x2 - x1, 0),
                "axis_y": world(0, y2 - y1),
                "style": {"stroke": [0, 0, 0], "fill": None, "width_pt": 0.6, "pattern": "solid"},
                "sides": "both",
                "superscript": superscript or None,
                "layer": -32767,
            }
        )


def draw(mcp, spec: dict, out: Path, stem: str, formats: tuple[str, ...] = ("rsk", "svg", "png")) -> None:
    """Compose the sketch, add the decorations and save <stem>.<format> for each format."""

    def save(handle: str, path: Path, fmt: str) -> None:
        mcp.tool(
            "file_save",
            {"document": handle, "path": str(path), "format": fmt, "overwrite": True, "pages": None, "svg_text": None},
        )

    proposal = {
        "explanation": "",
        "replace_ids": [],
        "molecules": [],
        "reactions": [],
        "sketch": sketch(spec),
        "composition": {"arrangement": "rows", "columns": 1, "width_pt": 540, "preserve_details": True},
    }
    handle = mcp.tool("compose", {"proposal": proposal, "style_document": None})["value"]["document"]
    decorated = ("carbons", "hide_charge", "steps", "maps", "lone_pairs", "partial", "charge_at", "curved", "brackets")
    if any(spec.get(k) for k in decorated) or any(b[2:3] == [7] for b in spec.get("bonds", [])):
        native = out / f"{stem}.rsk"
        save(handle, native, "rsk")
        mcp.tool("document_close", {"document": handle})
        doc = json.loads(native.read_text())
        decorate(doc, spec)
        handle = mcp.tool("import", {"format": "reshiki", "text": json.dumps(doc)})["value"]["document"]
        if "rsk" not in formats:
            native.unlink()
    for fmt in formats:
        save(handle, out / f"{stem}.{fmt}", fmt)
    mcp.tool("document_close", {"document": handle})


def save(mcp, handle: str, out: Path, stem: str, formats: tuple[str, ...]) -> None:
    for fmt in formats:
        mcp.tool(
            "file_save",
            {
                "document": handle,
                "path": str(out / f"{stem}.{fmt}"),
                "format": fmt,
                "overwrite": True,
                "pages": None,
                "svg_text": None,
            },
        )
    mcp.tool("document_close", {"document": handle})


def placed_figure(mcp, kind: str, field: str, content: dict, size: tuple[float, float], out: Path, stem: str) -> None:
    """One of ReShiki's placed figures, alone in a drawing, saved as <stem>.rsk, .svg and .png."""
    empty = mcp.tool("document_new", {})["value"]["document"]
    native = out / f"{stem}.rsk"
    mcp.tool(
        "file_save",
        {"document": empty, "path": str(native), "format": "rsk", "overwrite": True, "pages": None, "svg_text": None},
    )
    mcp.tool("document_close", {"document": empty})
    doc = json.loads(native.read_text())
    doc["graphics"] = [
        {
            field: content,
            "id": 1,
            "kind": kind,
            "origin": {"x": 0.0, "y": 0.0},
            "axis_x": {"x": size[0], "y": 0.0},
            "axis_y": {"x": 0.0, "y": size[1]},
            "layer": -1,
        }
    ]
    handle = mcp.tool("import", {"format": "reshiki", "text": json.dumps(doc)})["value"]["document"]
    save(mcp, handle, out, stem, ("rsk", "svg", "png"))


NUMBERS = {
    "H": 1,
    "B": 5,
    "C": 6,
    "N": 7,
    "O": 8,
    "F": 9,
    "Al": 13,
    "Si": 14,
    "P": 15,
    "S": 16,
    "Cl": 17,
    "Br": 35,
    "I": 53,
}
RADII = {
    "H": 0.31,
    "B": 0.84,
    "C": 0.76,
    "N": 0.71,
    "O": 0.66,
    "F": 0.57,
    "Al": 1.21,
    "Si": 1.11,
    "P": 1.07,
    "S": 1.05,
    "Cl": 1.02,
    "Br": 1.20,
    "I": 1.39,
}


def flat_view(atoms: list[dict]) -> list[float]:
    """Quaternion (w, x, y, z) that turns the molecule's two widest directions into the picture plane."""
    n = len(atoms)
    centre = [sum(a["xyz"][k] for a in atoms) / n for k in range(3)]
    pts = [[a["xyz"][k] - centre[k] for k in range(3)] for a in atoms]
    cov = [[sum(p[i] * p[j] for p in pts) for j in range(3)] for i in range(3)]

    def widest(m: list[list[float]]) -> list[float]:
        v = [1.0, 0.7, 0.4]
        for _ in range(200):
            v = [sum(m[i][j] * v[j] for j in range(3)) for i in range(3)]
            norm = math.sqrt(sum(c * c for c in v)) or 1.0
            v = [c / norm for c in v]
        return v

    x = widest(cov)
    lam = sum(x[i] * cov[i][j] * x[j] for i in range(3) for j in range(3))
    y = widest([[cov[i][j] - lam * x[i] * x[j] for j in range(3)] for i in range(3)])
    d = sum(a * b for a, b in zip(x, y))
    y = [b - d * a for a, b in zip(x, y)]
    norm = math.sqrt(sum(c * c for c in y))
    if norm < 1e-9:  # a linear molecule: any direction across it
        y = [-x[1], x[0], 0.0] if abs(x[2]) < 0.9 else [0.0, -x[2], x[1]]
        norm = math.sqrt(sum(c * c for c in y))
    y = [c / norm for c in y]
    z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]
    r = [x, y, z]  # rows: the rotation that takes x, y, z to the picture axes
    w = math.sqrt(max(0.0, 1 + r[0][0] + r[1][1] + r[2][2])) / 2
    if w > 1e-6:
        return [w, (r[2][1] - r[1][2]) / (4 * w), (r[0][2] - r[2][0]) / (4 * w), (r[1][0] - r[0][1]) / (4 * w)]
    qx = math.sqrt(max(0.0, 1 + r[0][0] - r[1][1] - r[2][2])) / 2
    qy = math.sqrt(max(0.0, 1 - r[0][0] + r[1][1] - r[2][2])) / 2
    qz = math.sqrt(max(0.0, 1 - r[0][0] - r[1][1] + r[2][2])) / 2
    return [0.0, qx, math.copysign(qy, r[0][1]), math.copysign(qz, r[0][2])]


def model(
    atoms: list[dict],
    charge: int,
    forming: list[list[int]],
    breaking: list[list[int]],
    is_ts: bool,
    multiplicity: int = 1,
) -> dict:
    """One level's 3D model in a placed energy profile: bonds by distance; at a TS, the changing bonds as forming
    and breaking; away from it, a changing bond either made or absent by the same distance test."""
    bonded = lambda i, j: (
        math.dist(atoms[i]["xyz"], atoms[j]["xyz"]) < 1.25 * (RADII[atoms[i]["el"]] + RADII[atoms[j]["el"]])
    )
    changing = [sorted(b) for b in forming + breaking]
    bonds = [
        [i, j] for i in range(len(atoms)) for j in range(i + 1, len(atoms)) if [i, j] not in changing and bonded(i, j)
    ]
    made = [b for b in changing if bonded(*b)]
    return {
        "frame": {
            "numbers": [NUMBERS[a["el"]] for a in atoms],
            "positions_angstrom": [a["xyz"] for a in atoms],
            "charge": charge,
            "multiplicity": multiplicity,
        },
        "bonds": bonds if is_ts else bonds + made,
        **({"forming": [sorted(b) for b in forming], "breaking": [sorted(b) for b in breaking]} if is_ts else {}),
    }


def energy_profile(
    mcp,
    manifest: dict,
    geometries: dict[str, list[dict]],
    forming: list[list[int]],
    breaking: list[list[int]],
    out: Path,
) -> None:
    """ReShiki's placed energy profile: R, TS and P levels, the IRC curve and a 3D model at each level."""
    irc = manifest["irc_kcal"]
    ts, last = irc.index(max(irc)), len(irc) - 1
    e = manifest["energies_kcal"]
    states = [("reactant", "R"), ("transition_state", "TS‡"), ("product", "P")]
    names = {"reactant": "reactant", "transition_state": "ts", "product": "product"}
    profile = {
        "source": None,
        "source_key": "0" * 64,
        "linked": False,
        "method": manifest["level"].split(",")[0],
        "energy_kind": "electronic",
        "unit": "kcal_per_mol",
        "states": [
            {
                "kind": kind,
                "label": label,
                "energy_kcal": e[names[kind]],
                "geometry": model(
                    geometries[names[kind]], manifest["charge"], forming, breaking, kind == "transition_state"
                ),
            }
            for kind, label in states
        ],
        "steps": [
            {
                "from": 0,
                "to": 2,
                "transition": 1,
                "irc": [
                    {"x": 0.5 * i / ts if i <= ts else 0.5 + 0.5 * (i - ts) / (last - ts), "energy_kcal": v}
                    for i, v in enumerate(irc)
                ],
            }
        ],
        "models": "at_levels",
        "rotation": flat_view(geometries["ts"]),
    }
    placed_figure(mcp, "energy_profile", "energy_profile", profile, (370.0, 240.0), out, "profile")


def mo_diagram(mcp, orb: dict, out: Path, stem: str) -> None:
    """ReShiki's placed MO diagram for HOMO−3 … LUMO+2 of one geometry."""
    column = {
        "spin": "alpha",
        "label": "",
        "energies_ev": orb["energies_ev"],
        "occupations": orb["occupations"],
        "occupied": orb["homo"] + 1,
    }
    content = {
        "molecule": None,
        "result": stem,
        "linked": False,
        "columns": [column],
        "below": 3,
        "above": 2,
        "pictures": [],
    }
    placed_figure(mcp, "mo_diagram", "mo", content, (360.0, 260.0), out, stem)


def conformation_profile(mcp, manifest: dict, frames: list[list[dict]], out: Path) -> None:
    """ReShiki's placed energy profile of a conformational change, saved as profile.rsk/.svg/.png, with a 3D model at
    each level. A scan (periodic, 0° = 360°) is followed from its lowest point round to the next point as low, through
    each turning point; joined transition-state paths keep their stationary points and their IRCs. Levels are named
    after the page's points of the same energy."""
    e = manifest["kcal"]
    scan = bool(manifest["coordinate"].get("atoms"))
    low = lambda i: (
        e[i] <= e[i - 1] and e[i] <= e[(i + 1) % len(e)]
        if scan
        else (i == 0 or e[i] <= e[i - 1]) and (i == len(e) - 1 or e[i] <= e[i + 1])
    )
    if scan:
        g = e.index(min(e))
        seq = [*range(g, len(e)), *range(1, g + 1)]  # frame 0 is frame len - 1 again
        turns = [0]
        for k in range(1, len(seq) - 1):
            a, b, c = e[seq[k - 1]], e[seq[k]], e[seq[k + 1]]
            if (b < a and b <= c) or (b > a and b >= c):
                turns.append(k)
                if b < a and abs(b - e[g]) < 0.05:
                    break
        else:
            turns.append(len(seq) - 1)
    else:
        seq = list(range(len(e)))
        turns = [p["frame"] for p in manifest["points"]]
    # A scan point is named at its grid frame, which can sit one step off the turning point: match by energy.
    name = lambda i: next(
        (
            p["name"]
            for p in sorted(manifest["points"], key=lambda p: abs(p["kcal"] - e[i]))
            if abs(p["kcal"] - e[i]) < 0.1
        ),
        "",
    )
    kind = lambda k, i: (
        "reactant" if k == 0 else "product" if k == len(turns) - 1 else "intermediate" if low(i) else "transition_state"
    )
    base = e[seq[turns[0]]]
    states = [
        {
            "kind": kind(k, seq[i]),
            "label": name(seq[i]),
            "energy_kcal": round(e[seq[i]] - base, 3),
            "geometry": model(frames[seq[i]], 0, [], [], False),
        }
        for k, i in enumerate(turns)
    ]
    steps = []
    for k in range(0, len(turns) - 2, 2):
        a, t, b = turns[k : k + 3]
        # A scan's points are held structures, not a reaction path: ReShiki draws its own curve between the levels.
        irc = (
            []
            if scan
            else [
                {
                    "x": 0.5 * (i - a) / (t - a) if i <= t else 0.5 + 0.5 * (i - t) / (b - t),
                    "energy_kcal": e[seq[i]] - base,
                }
                for i in range(a, b + 1)
            ]
        )
        steps.append({"from": k, "to": k + 2, "transition": k + 1, "irc": irc})
    profile = {
        "source": None,
        "source_key": "0" * 64,
        "linked": False,
        "method": manifest["level"].split(",")[0],
        "energy_kind": "electronic",
        "unit": "kcal_per_mol",
        "states": states,
        "steps": steps,
        "models": "at_levels",
        "rotation": manifest["views"]["side"],
    }
    placed_figure(mcp, "energy_profile", "energy_profile", profile, (150.0 + 110.0 * len(steps), 240.0), out, "profile")
