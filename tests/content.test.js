import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const data = join(import.meta.dir, "../site/public/data");
const read = (name) => JSON.parse(readFileSync(join(data, name), "utf8"));

test("localized orbitals use the occupied MO's spin, basis and normalization", () => {
  for (const file of new Bun.Glob("**/orbitals.json").scanSync(data)) {
    const orb = read(file);
    expect(orb.reshiki_version).toBeTruthy();
    if (orb.ibo_warning) {
      expect(orb.ibos).toBeUndefined();
      continue;
    }
    const { labels, coefficients, weights } = orb.ibos;
    expect(coefficients.length).toBe(labels.length);
    for (const row of coefficients) expect(row.length).toBe(orb.coefficients[0].length);
    expect(Object.keys(weights).length).toBe(orb.homo + 1);
    for (let i = 0; i <= orb.homo; i++) {
      const row = weights[i];
      expect(row.shares.length).toBe(labels.length);
      expect(row.shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
    }
  }
});

test("all lesson levels use the published structures, standard states and energy zero", () => {
  const rt = 0.0019872 * 298.15;
  for (const { id } of read("lessons/index.json")) {
    const lesson = read(`lessons/${id}/lesson.json`);
    expect(lesson.failed).toEqual([]);
    if (lesson.predict) expect(lesson.paths.map((p) => p.name)).toContain(lesson.winner);
    const values = {};
    for (const key of Object.values(lesson.molecules)) {
      const mol = read(`lessons/species/${key}/molecule.json`);
      expect(mol.imaginary).toBe(0);
      expect(mol.level).toBe(lesson.level);
      const correction = lesson.level.includes("gas") ? 0 : rt * Math.log(24.46 * (mol.smiles === "O" ? 55.5 : 1));
      const kcal = mol.energy_hartree * 627.509474;
      values[key] = { kcal, g: kcal + mol.gibbs_correction_hartree * 627.509474 + correction };
    }
    for (const path of lesson.paths) {
      const zero = (lesson.zero === "each" ? path : lesson.paths[0]).levels[0];
      for (const metric of ["kcal", "g"]) {
        const sum = (level) => level.keys.reduce((a, k) => a + values[k][metric], 0);
        for (const level of path.levels) expect(level[metric]).toBeCloseTo(sum(level) - sum(zero), 1);
      }
    }
  }
});

test("the omitted deuterium reservoir precludes a reaction energy", () => {
  const data = read("species/species.json");
  const exchange = data.schemes["16-4-benzene-d2so4"];
  expect(exchange.reaction_kcal).toBeUndefined();
  expect(data.species[exchange.products[0]].formula).toBe("C6D6");
});

test("reported barriers use the two endpoints of each path", () => {
  for (const file of new Bun.Glob("*/manifest.json").scanSync(data)) {
    const { kind, energies_kcal: e, barrier_kcal: barrier } = read(file);
    if (kind) continue;
    expect(barrier.forward).toBeCloseTo(e.ts - e.reactant, 1);
    expect(barrier.reverse).toBeCloseTo(e.ts - e.product, 1);
  }
});
