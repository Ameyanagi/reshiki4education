// Checks the evaluator against the AO contract: on a fine grid, ReShiki's MOs must come out orthonormal.
import { describe, expect, test } from "bun:test";
import { evaluate, makeGrid, orbitalIndex, orbitalLabel, prepareBasis } from "../site/src/scripts/orbitals.js";

const load = (id, geom) => Bun.file(`${import.meta.dir}/../site/public/data/${id}/orbitals-${geom}.json`).json();

function overlaps(orb, indices, spacing) {
  const basis = prepareBasis(orb.shells, orb.atoms);
  const grid = makeGrid(orb.atoms, { margin: 9, spacing, maxPoints: 200 });
  const dv = grid.step ** 3;
  const psi = indices.map((i) => evaluate(basis, orb.coefficients[i], grid));
  return psi.map((a) => psi.map((b) => { let s = 0; for (let k = 0; k < a.length; k++) s += a[k] * b[k]; return s * dv; }));
}

describe("MO evaluation follows the AO contract", () => {
  test("Diels–Alder TS (C, H; s and p shells): frontier MOs orthonormal", async () => {
    const orb = await load("diels-alder-butadiene-ethylene", "ts");
    const idx = [orb.homo - 1, orb.homo, orb.homo + 1, orb.homo + 2];
    const s = overlaps(orb, idx, 0.2);
    s.forEach((row, i) => row.forEach((v, j) => expect(Math.abs(v - (i === j ? 1 : 0))).toBeLessThan(1e-3)));
  });

  test("SN2 TS (Cl, Br; pure d shells): frontier MOs orthonormal", async () => {
    const orb = await load("sn2-chloride-bromomethane", "ts");
    expect(orb.shells.some((s) => s.pure && s.l === 2)).toBe(true);
    const idx = [orb.homo - 1, orb.homo, orb.homo + 1, orb.homo + 2];
    const s = overlaps(orb, idx, 0.2);
    s.forEach((row, i) => row.forEach((v, j) => expect(Math.abs(v - (i === j ? 1 : 0))).toBeLessThan(1e-3)));
  });

  test("labels round-trip", () => {
    for (const i of [3, 7, 8, 9, 12]) expect(orbitalIndex(orbitalLabel(i, 8), 8)).toBe(i);
  });
});
