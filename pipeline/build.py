"""Generate site data for each reaction in reactions/ with the ReShiki CLI and MCP server.

site/public/data/README.md describes the output.

Usage: uv run pipeline/build.py [reaction-id ...] [--force]

Heavy outputs (raw ts runs) go to work/<id>/; files the site serves go to site/public/data/<id>/.
"""

import json
import os
import shutil
import subprocess
import sys
import tomllib
from functools import cache
from pathlib import Path

import conformers
import drawings
import ibo_path
import models
import path_orbitals

ROOT = Path(__file__).resolve().parent.parent
RESHIKI = os.environ.get("RESHIKI", "/Applications/ReShiki.app/Contents/MacOS/reshiki")
HARTREE_KCAL = 627.509474
HARTREE_EV = 27.211386


def run(args: list[str], cwd: Path | None = None) -> str:
    print("  $ reshiki --cli " + " ".join(args[2:]), flush=True)
    proc = subprocess.run(args, cwd=cwd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"{' '.join(args[1:])} failed ({proc.returncode}):\n{proc.stderr[-2000:]}")
    return proc.stdout


def cli(*args: str) -> list[str]:
    return [RESHIKI, "--cli", *args]


def read_xyz_frames(path: Path) -> list[dict]:
    lines = path.read_text().splitlines()
    frames, i = [], 0
    while i < len(lines) and lines[i].strip():
        n = int(lines[i])
        comment = lines[i + 1]
        atoms = [ln.split()[:4] for ln in lines[i + 2 : i + 2 + n]]
        energy = next((float(t[2:]) for t in comment.split() if t.startswith("E=")), None)
        frames.append({"comment": comment, "energy": energy, "atoms": atoms})
        i += n + 2
    return frames


def transition_state(rid: str, spec: dict, rxn_dir: Path, work: Path, force: bool) -> tuple[Path, list[str]]:
    """GFN2-xTB search, then g-xTB refinement (or one g-xTB search). Returns the directory of the best verified result."""
    gfn2, gxtb = work / "gfn2", work / "gxtb"
    # The level options: the charge, and the implicit solvent (ALPB) when reaction.toml names one.
    charge = ["--charge", str(spec.get("charge", 0)), *(["--alpb", spec["solvent"]] if "solvent" in spec else [])]
    bonds = [a for b in spec.get("form", []) for a in ("--form", b)]
    bonds += [a for b in spec.get("break", []) for a in ("--break", b)]
    # `images`: NEB images for a search that needs a finer band; searches only, a refinement has no band.
    search = [*bonds, *(["--images", str(spec["images"])] if "images" in spec else [])]
    commands = [
        "reshiki --cli ts --reactant reactant.xyz " + " ".join(search + charge) + " --out-dir gfn2",
        "reshiki --cli ts --refine gxtb --from gfn2 " + " ".join(charge) + " --out-dir gxtb",
    ]
    if force:
        shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True, exist_ok=True)
    if spec.get("search") == "gxtb":  # the GFN2-xTB search fails or finds another path: search with g-xTB throughout
        ends = ["--product", str(rxn_dir / "product.xyz"), *search[len(bonds) :]] if (rxn_dir / "product.xyz").exists() else search
        if not (gxtb / "report.json").exists():
            shutil.rmtree(gxtb, ignore_errors=True)
            run(cli("ts", "--method", "gxtb", "--reactant", str(rxn_dir / "reactant.xyz"), *ends, *charge, "--out-dir", str(gxtb)))
        shown = ["--product", "product.xyz", *ends[2:]] if ends[0] == "--product" else search
        return gxtb, ["reshiki --cli ts --method gxtb --reactant reactant.xyz " + " ".join(shown + charge) + " --out-dir gxtb"]
    if not (gfn2 / "report.json").exists():
        shutil.rmtree(gfn2, ignore_errors=True)
        run(cli("ts", "--reactant", str(rxn_dir / "reactant.xyz"), *search, *charge, "--out-dir", str(gfn2)))
    if not (gxtb / "report.json").exists():
        shutil.rmtree(gxtb, ignore_errors=True)
        try:
            run(cli("ts", "--refine", "gxtb", "--from", str(gfn2), *charge, "--out-dir", str(gxtb)))
        except RuntimeError as err:
            print(f"  ! g-xTB refinement failed for {rid}; using GFN2-xTB\n{err}", flush=True)
            return gfn2, commands[:1]
    return gxtb, commands


@cache
def version() -> str:
    return json.loads(run(cli("info")))["versions"]["app"]


def orbitals(xyz: Path, charge: int, solvent: str | None = None, uhf: int = 0, *, localize: bool = False) -> dict:
    """g-xTB orbitals in the compact form the site's evaluator reads; with unpaired electrons (uhf), the α-spin set."""
    water = ["--alpb", solvent, "--solvent-correction", "gfn2"] if solvent else []  # g-xTB takes GFN2-xTB solvation
    spin = ["--uhf", str(uhf)] if uhf else []
    extra = ["--localize", "ibo"] if localize else []
    out = json.loads(run(cli("calc", "--task", "orbitals", "--method", "gxtb", "--charge", str(charge), *spin, *water, *extra, str(xyz))))
    orb = out["orbitals"]
    alpha = orb["alpha"]
    if orb["beta"] != "restricted" and not uhf:
        raise RuntimeError(f"{xyz}: open-shell orbitals are not supported yet")
    n_ao = out["coefficients_alpha"]["shape"][1]
    flat = out["coefficients_alpha"]["values"]
    rows = {r: flat[k * n_ao : (k + 1) * n_ao] for k, r in enumerate(alpha["rows"])}
    frame = read_xyz_frames(xyz)[0]
    result = {
        "atoms": [{"el": a[0], "xyz": [float(v) for v in a[1:4]]} for a in frame["atoms"]],
        "energy_hartree": out["energy"],
        "energies_ev": [round(e * HARTREE_EV, 4) for e in alpha["energies_hartree"]],
        "occupations": alpha["occupations"],
        "homo": max(i for i, o in enumerate(alpha["occupations"]) if o > 0),
        "shells": [
            {
                "atom": s["atom"],
                "l": s["l"],
                "pure": s["pure"],
                "exp": s["exponents_per_bohr2"],
                "coef": s["coefficients"],
            }
            for s in orb["basis"]["shells"]
        ],
        "coefficients": [[float(f"{c:.6g}") for c in rows[i]] for i in range(len(alpha["energies_hartree"]))],
    }

    if localize:
        result["reshiki_version"] = version()
        result["unpaired"] = uhf
        ibos = out["ibos"]
        if ibos["warning"]:
            result["ibo_warning"] = ibos["warning"]
        else:
            # Match the canonical viewer's spin channel. Indices in mo_weights refer to the full spin list.
            indices = [i for i, o in enumerate(ibos["orbitals"]) if o["spin"] != "beta"]
            result["ibos"] = {
                "labels": [ibos["orbitals"][i]["label"] for i in indices],
                "coefficients": [[float(f"{c:.6g}") for c in ibos["orbitals"][i]["coefficients"]] for i in indices],
                "weights": {
                    row["mo"]: {"shares": [row["ibo_weights"][i] for i in indices], "partners": row["degenerate_with"]}
                    for row in ibos["mo_weights"] if row["spin"] != "beta"
                },
            }
    return result


class Mcp:
    """Minimal MCP stdio client for the ReShiki server (newline-delimited JSON-RPC)."""

    def __init__(self, write_dir: Path):
        self.proc = subprocess.Popen(
            [RESHIKI, "--mcp", "--allow-write", str(write_dir)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
        )
        self.next_id = 0
        self.request("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "reshiki4education", "version": "0"}})
        self.notify("notifications/initialized")

    def notify(self, method: str) -> None:
        self.proc.stdin.write(json.dumps({"jsonrpc": "2.0", "method": method}) + "\n")
        self.proc.stdin.flush()

    def request(self, method: str, params: dict) -> dict:
        self.next_id += 1
        self.proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": self.next_id, "method": method, "params": params}) + "\n")
        self.proc.stdin.flush()
        while True:
            msg = json.loads(self.proc.stdout.readline())
            if msg.get("id") == self.next_id:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error']}")
                return msg["result"]

    def tool(self, name: str, args: dict) -> dict:
        result = self.request("tools/call", {"name": name, "arguments": args})
        if result.get("isError"):
            raise RuntimeError(f"{name}: {result['content'][0]['text']}")
        return result.get("structuredContent") or json.loads(result["content"][0]["text"])

    def close(self) -> None:
        self.proc.stdin.close()
        self.proc.wait(timeout=30)


def scheme(mcp: Mcp, spec: dict, out: Path) -> None:
    """The scheme laid out by ReShiki from SMILES, for reactions without a drawn one in drawings.toml."""

    def mol(m: dict) -> dict:
        return {"smiles": m["smiles"], "label": m.get("label", ""), "coefficient": 1, "rotation": 0, "compact": False}

    s = spec["scheme"]
    proposal = {
        "explanation": "",
        "replace_ids": [],
        "molecules": [],
        "sketch": None,
        "composition": {"arrangement": "rows", "columns": 1, "width_pt": 540, "preserve_details": True},
        "reactions": [
            {
                "reactants": [mol(m) for m in s["reactants"]],
                "products": [mol(m) for m in s["products"]],
                "conditions": s.get("conditions", ""),
                "arrow": "forward",
                "title": "",
                "role": "main",
                "direction": None,
            }
        ],
    }
    handle = mcp.tool("compose", {"proposal": proposal, "style_document": None})["value"]["document"]
    drawings.save(mcp, handle, out, "scheme", ("rsk", "svg", "png"))


def names(spec: dict) -> dict:
    """Systematic names of the scheme's species from ReShiki's naming engine."""

    def name(smiles: str) -> str:
        return json.loads(run(cli("name", "--smiles", smiles, "--json")))["value"]["name"]

    # A scheme entry may give its own `name` where ReShiki has none (ozone).
    return {side: [m.get("name") or name(m["smiles"]) for m in spec["scheme"][f"{side}s"]] for side in ("reactant", "product")}


def build(rid: str, mcp: Mcp, version: str, force: bool) -> dict:
    rxn_dir = ROOT / "reactions" / rid
    spec = tomllib.loads((rxn_dir / "reaction.toml").read_text())
    work, out = ROOT / "work" / rid, ROOT / "site" / "public" / "data" / rid
    print(f"== {rid}", flush=True)
    result_dir, commands = transition_state(rid, spec, rxn_dir, work, force)
    report = json.loads((result_dir / "report.json").read_text())
    if not report.get("verified"):
        raise RuntimeError(f"{rid}: transition state not verified: {report.get('failure_reason')}")

    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    for name in ("reactant", "ts", "product", "irc"):
        shutil.copy(result_dir / f"{name}.xyz", out / f"{name}.xyz")
    shutil.copy(rxn_dir / "reactant.xyz", out / "input.xyz")
    charge, solvent = spec.get("charge", 0), spec.get("solvent")
    orbs = {name: orbitals(out / f"{name}.xyz", charge, solvent) for name in ("reactant", "ts", "product")}
    for name, orb in orbs.items():
        (out / f"orbitals-{name}.json").write_text(json.dumps(orb, separators=(",", ":")))

    def three(stem: str) -> dict:
        return {fmt: f"{stem}.{fmt}" for fmt in ("svg", "png", "rsk")}

    drawn = tomllib.loads(path.read_text()) if (path := rxn_dir / "drawings.toml").exists() else {}
    if "scheme" in drawn:
        drawings.draw(mcp, drawn["scheme"], out, "scheme")
    else:
        scheme(mcp, spec, out)
    structures = None
    if "mechanism" in drawn:
        drawings.draw(mcp, drawn["mechanism"], out, "mechanism")
        structures = {name: f"{name}-2d.svg" for name in drawn.get("structures", {})}
        for name, atoms in drawn.get("structures", {}).items():
            drawings.draw(mcp, drawings.subset(drawn["mechanism"], atoms), out, f"{name}-2d", ("svg",))

    e = report["energies"]
    irc = read_xyz_frames(out / "irc.xyz")
    method = report["barriers"]["method"]
    pairs = {k: [[int(a) - 1 for a in b.split("-")] for b in spec.get(k, [])] for k in ("form", "break")}
    manifest = {
        "id": rid,
        **{k: spec[k] for k in ("title", "order", "chapter", "section", "section_title", "openstax", "summary", "look_for") if k in spec},
        "also": spec.get("also", []),
        "gas_phase_note": spec.get("gas_phase_note"),
        "charge": charge,
        "changing_bonds": pairs["form"] + pairs["break"],
        "reacting_atoms": sorted({a for b in pairs["form"] + pairs["break"] for a in b}),
        "key_orbitals": spec.get("key_orbitals", []),
        "level": {"gxtb": "g-xTB", "gfn2": "GFN2-xTB"}[method] + (f", {solvent} (ALPB)" if solvent else ", gas phase"),
        "solvent": solvent,
        "energies_kcal": {
            "reactant": 0.0,
            "ts": round((e["ts"] - e["reactant"]) * HARTREE_KCAL, 2),
            "product": round((e["product"] - e["reactant"]) * HARTREE_KCAL, 2),
        },
        "barrier_kcal": {"forward": round(report["barriers"]["forward"], 2), "reverse": round(report["barriers"]["reverse"], 2)},
        "imaginary_cm1": round(report["frequencies_cm1"][0], 1),
        "irc_kcal": [round((f["energy"] - e["reactant"]) * HARTREE_KCAL, 3) for f in irc],
        "reshiki_version": version,
        "engine": f"{report['engine']['name']} {report['engine']['version']}",
        "commands": commands,
    }
    drawings.energy_profile(mcp, manifest, {name: orb["atoms"] for name, orb in orbs.items()}, pairs["form"], pairs["break"], out)
    for name, orb in orbs.items():
        drawings.mo_diagram(mcp, orb, out, f"mo-{name}")
    ts_frame = manifest["irc_kcal"].index(max(manifest["irc_kcal"]))
    path = path_orbitals.build(irc, ts_frame, manifest["key_orbitals"], work / "path", lambda xyz: orbitals(xyz, charge, solvent))
    (out / "path-orbitals.json").write_text(json.dumps(path, separators=(",", ":"), ensure_ascii=False))
    ibo_path.write(out, work / "ibo", charge, lambda *args: run(cli(*args)), solvent)
    manifest["commands"] += ibo_path.commands(charge, solvent)
    manifest |= {
        "mechanism": three("mechanism") if "mechanism" in drawn else None,
        "structures": structures,
        "names": names(spec),
        "path_orbitals": "path-orbitals.json",
        "ibo_path": "ibo-path.json",
        "figures": {
            "profile": three("profile"),
            "mo": {name: three(f"mo-{name}") for name in orbs},
            "orbitals": [],  # filled by orbital_pictures.ts
        },
    }
    figures = ["scheme", *(["mechanism"] if "mechanism" in drawn else []), "profile", *(f"mo-{name}" for name in orbs)]
    manifest["files"] = [
        *(f"{stem}.{fmt}" for stem in figures for fmt in ("png", "svg", "rsk")),
        *(structures or {}).values(),
        "input.xyz", "reactant.xyz", "ts.xyz", "product.xyz", "irc.xyz", "path-orbitals.json",
    ]  # fmt: skip
    conformers.apply(rxn_dir, out, manifest, spec)
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
    models.reaction(mcp, rid)  # each structure's ReShiki file: its drawing with the 3D model
    # The orbital pictures, drawn by ReShiki's headless scene; the script adds them to manifest.json.
    subprocess.run(["bun", str(ROOT / "pipeline" / "orbital_pictures.ts"), rid], check=True)
    print(f"  barrier {manifest['barrier_kcal']['forward']} kcal/mol ({manifest['level']}), {len(irc)} IRC frames", flush=True)
    return manifest


def write_index() -> None:
    """index.json from every built page: reactions, and (with their `kind`) molecules and conformations."""
    data = ROOT / "site" / "public" / "data"
    built = sorted((json.loads(p.read_text()) for p in data.glob("*/manifest.json")), key=lambda m: m["order"])
    keys = ("id", "kind", "title", "chapter", "section", "section_title", "barrier_kcal", "level")
    index = [{k: m[k] for k in keys if k in m} for m in built]
    (data / "index.json").write_text(json.dumps(index, indent=1, ensure_ascii=False))


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv
    ids = args or sorted(p.name for p in (ROOT / "reactions").iterdir() if (p / "reaction.toml").exists())
    version = json.loads(run(cli("info")))["versions"]["app"]
    (ROOT / "site" / "public" / "data").mkdir(parents=True, exist_ok=True)
    mcp = Mcp(ROOT / "site" / "public" / "data")
    failed = []
    try:
        for rid in ids:
            try:
                build(rid, mcp, version, force)
            except RuntimeError as err:
                print(f"  ! {rid} failed: {err}", flush=True)
                failed.append(rid)
    finally:
        mcp.close()
    write_index()
    if failed:
        sys.exit(f"failed: {', '.join(failed)}")


if __name__ == "__main__":
    main()
