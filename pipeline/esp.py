"""Render neutral arenes on one electrostatic potential scale with ReShiki 0.18.0."""

import json
import subprocess
import tempfile
import time
from pathlib import Path

import build
import lessons
import species

# Use the geometry already optimized for each lesson. Anisole's lesson has only σ complexes.
series = {
    "nitration-ring-activation": ["benzene", "phenol", "toluene", "chlorobenzene", "benzoic_acid", "nitrobenzene"],
    "phenol-acidity-substituents": ["phenol", "p_nitrophenol", "m_nitrophenol", "p_methoxyphenol"],
    "acid-substituent-effects": ["benzoic_acid", "nitrobenzoic_acid", "methoxybenzoic_acid"],
}


def main():
    out = lessons.OUT / "esp"
    out.mkdir(exist_ok=True)
    inputs = {}
    for lid, names in series.items():
        lesson = json.loads((lessons.OUT / lid / "lesson.json").read_text())
        for name in names:
            inputs[name] = lessons.SPECIES / lesson["molecules"][name] / "structure.xyz"
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        species.calculate("anisole", "COc1ccccc1", "water", work, work / "starts")
        inputs["anisole"] = work / "anisole" / "structure.xyz"
        (out / "anisole.xyz").write_bytes(inputs["anisole"].read_bytes())
        for name, xyz in inputs.items():
            cubes = work / f"cubes-{name}"
            start = time.monotonic()
            result = json.loads(build.run(build.cli(
                "calc", "--task", "orbitals", "--method", "gxtb", "--alpb", "water", "--solvent-correction", "gfn2",
                "--esp", "--cube", str(cubes), str(xyz)
            )))
            print(f"{name}: {time.monotonic() - start:.1f} s", flush=True)
            if result["esp_cube"]["exact_density_min"] > 0.002:
                raise ValueError("The density surface falls outside the exact ESP band")
            subprocess.run(["bun", str(Path(__file__).with_suffix(".ts")), str(cubes), str(out / f"{name}.svg")], check=True)


if __name__ == "__main__":
    main()
