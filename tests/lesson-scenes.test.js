import { expect, mock, test } from "bun:test";

// Inspect the actual rows handed to the viewer. No browser, Wasm worker or mesh needed.
mock.module("@ameyanagi/reshiki-headless", () => ({
  openScene: async (text, format) => ({
    text, format,
    async showOrbital(spec) { this.shown = spec; },
    async close() { this.closed = true; },
  }),
}));
const { createLessonScenes } = await import("../site/src/scripts/lesson-scenes.js");

const load = (id, file) => Bun.file(import.meta.dir + "/../site/public/data/" + id + "/" + file + ".json").json();

function check(scene, atoms, shells, contractions, coefficients, charge) {
  expect(scene.format).toBe("molden");
  const lines = scene.text.split("\n");
  expect(lines.slice(-5)).toEqual(["[Charge]", String(charge), "[Multiplicity]", "1", ""]);
  expect(lines.slice(2, 2 + atoms.length).map((row) => row.split(" ").slice(3).map(Number)))
    .toEqual(atoms.map(({ xyz }) => xyz.map((x) => Number(x.toFixed(8)))));
  const gto = lines.slice(lines.indexOf("[GTO]") + 1, lines.indexOf("[MO]"));
  const primitives = gto.flatMap((row, i) => {
    if (!/^[spdf] /.test(row)) return [];
    const count = Number(row.split(" ")[1]);
    return gto.slice(i + 1, i + 1 + count).map((line) => line.split(" ").map(Number));
  });
  expect(primitives).toEqual(shells.flatMap((s, i) => s.exp.map((x, j) => [x, contractions[i][j]])));
  const mo = lines.slice(lines.indexOf("[MO]") + 5, lines.indexOf("[Charge]")).map((row) => Number(row.split(" ")[1]));
  // The SN2 halogens have pure d functions. Read 0,+1,-1,+2,-2 back into -2..+2.
  let n = 0;
  const restored = shells.flatMap(({ l }) => {
    const row = mo.slice(n, n + 2 * l + 1);
    n += row.length;
    return l === 2 ? [row[4], row[2], row[0], row[1], row[3]] : row;
  });
  // Writing a number to text turns negative zero into zero.
  expect(restored).toEqual(coefficients.map((v) => v === 0 ? 0 : v));
  expect(scene.shown.orbital).toBe(0);
  expect(scene.shown.iso).toBe(0.04);
}

for (const id of ["sn2-chloride-bromomethane", "diels-alder-butadiene-ethylene"]) {
  test(id + " keeps the signed orbital, geometry and basis together at every sample", async () => {
    const path = await load(id, "path-orbitals"), ibo = await load(id, "ibo-path");
    const { charge } = await load(id, "manifest");
    const scenes = createLessonScenes(path, ibo, charge);
    const first = path.atoms[0];
    for (const [track, t] of path.tracks.entries()) {
      for (const [sample, c] of t.coefficients.entries()) {
        const s = await scenes.get(first, { sample, track, iso: 0.04 });
        check(s, path.atoms[sample], path.shells, path.shell_coefficients[sample], c, charge);
      }
    }
    for (const [sample, f] of ibo.frames.entries()) {
      const s = await scenes.get(first, { sample, ibo: 0, iso: 0.04 });
      check(s, f.atoms, ibo.shells, f.shell_coefficients, f.coefficients[0], charge);
    }
    const bare = await scenes.get(first, { sample: 0 });
    expect(bare.shown).toBeUndefined();
    expect(await scenes.get(first, { sample: 0 })).toBe(bare);
    expect(await scenes.get(path.atoms[1], { sample: 0 })).not.toBe(bare);
    await scenes.close();
    expect(bare.closed).toBeTrue();
  });
}

test("a repeat play reuses all the sampled surfaces, even after scrubbing the bare structure", async () => {
  const id = "diels-alder-butadiene-ethylene";
  const path = await load(id, "path-orbitals"), ibo = await load(id, "ibo-path");
  for (const localized of [false, true]) {
    const scenes = createLessonScenes(path, ibo, 0, 6);
    const jobs = localized
      ? ibo.frames.flatMap((_, sample) => Array.from({ length: 6 }, (_, i) => ({ sample, ibo: i, iso: 0.04 })))
      : path.frames.map((_, sample) => ({ sample, track: 0, iso: 0.04 }));
    const first = await Promise.all(jobs.map((job) => scenes.get(null, job)));
    for (const atoms of path.atoms) await scenes.get(atoms, { sample: 0 });
    for (const [i, job] of jobs.entries()) expect(await scenes.get(null, job)).toBe(first[i]);
    // A new isovalue evicts the oldest mesh, not the one still on screen.
    await scenes.get(null, { ...jobs[0], iso: 0.05 });
    expect(first[0].closed).toBeTrue();
    expect(first[1].closed).toBeUndefined();
    await scenes.close();
    expect(first.every((scene) => scene.closed)).toBeTrue();
  }
});
