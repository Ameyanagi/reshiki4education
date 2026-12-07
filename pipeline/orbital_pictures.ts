// Orbital pictures for every reaction, drawn by ReShiki's headless scene (the desktop's mesher and renderer):
// the key orbitals of reaction.toml at their geometries, and the localized orbitals that move electrons at the
// reactant, transition state and product. Each picture's orbitals go to the scene as a Molden file.
//
//   RESHIKI_HEADLESS=/path/to/packages/headless/src/index.js bun pipeline/orbital_pictures.ts [reaction-id ...]
//
// Writes site/public/data/<id>/orbital-*.{svg,png} and ibo-*.{svg,png} and names them in manifest.json
// (figures.orbitals, figures.ibo.pictures). PNGs are rasterized with rsvg-convert.

import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { HARTREE_EV, ISO, draw, molden, save, type Atom, type Orbitals, type Picture, type Shell } from "./scene.ts";

interface IboFrame { frame: number; atoms: Atom[]; shell_coefficients: number[][]; coefficients: number[][] }
interface IboPath { shells: Shell[]; frames: IboFrame[]; ibos: { name: string; delta_population: number }[] }
interface KeyOrbital { geometry: "reactant" | "ts" | "product"; orbital: string; caption: string }

const ROOT = join(import.meta.dir, "..");
const DATA = join(ROOT, "site", "public", "data");

const MIN_MOVED = 0.1; // e: localized orbitals that move less are bystanders (the explorer's rule too)
// The 3D views' colour pairs (stage.js PAIRS), so a localized orbital has the same colours in both.
const PAIRS = ["#3a78bd #abc9e8", "#da7a30 #f3cba8", "#3e9651 #aed8b6", "#845eb8 #cfbee6", "#c84650 #eeb0b4", "#2696a0 #a4d8dc"];
const GEOMS = ["reactant", "ts", "product"] as const;

// The 3D views' framing (stage.js fit): the two farthest-apart reacting atoms left to right, tilted 0.3 rad.
function rotation(atoms: Atom[], reacting: number[]): number[] {
  let best = [1, 0, 0], far = 0;
  for (const a of reacting) for (const b of reacting) {
    const d = atoms[b].xyz.map((v, k) => v - atoms[a].xyz[k]);
    const n = Math.hypot(...d);
    if (n > far) { far = n; best = d.map((v) => v / n); }
  }
  // q1 turns `best` onto +x; q2 turns 0.3 rad about x; the result applies q1 first.
  const [x, y, z] = best, w1 = 1 + x;
  const q1 = w1 < 1e-9 ? [0, 0, 1, 0] : (() => { const v = [w1, 0, z, -y]; const n = Math.hypot(...v); return v.map((c) => c / n); })();
  const q2 = [Math.cos(0.15), Math.sin(0.15), 0, 0];
  const [a1, b1, c1, d1] = q2, [a2, b2, c2, d2] = q1;
  return [a1 * a2 - b1 * b2 - c1 * c2 - d1 * d2, a1 * b2 + b1 * a2 + c1 * d2 - d1 * c2, a1 * c2 - b1 * d2 + c1 * a2 + d1 * b2, a1 * d2 + b1 * c2 - c1 * b2 + d1 * a2];
}

// Reaction pages only: molecule pages (with a `kind`) are drawn by molecule_pictures.ts.
const isReaction = (d: string) => existsSync(join(DATA, d, "manifest.json")) && !JSON.parse(readFileSync(join(DATA, d, "manifest.json"), "utf8")).kind;
const ids = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(DATA).filter(isReaction);
for (const id of ids) {
  console.log(`== ${id}`);
  const out = join(DATA, id);
  const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  const orbs = Object.fromEntries(GEOMS.map((g) => [g, JSON.parse(readFileSync(join(out, `orbitals-${g}.json`), "utf8")) as Orbitals]));
  const rot = rotation(orbs.ts.atoms, manifest.reacting_atoms);

  const keys = manifest.key_orbitals as KeyOrbital[];
  const keyDrawn = [];
  for (const key of keys) {
    const o = orbs[key.geometry];
    const mos = o.energies_ev.map((e, i) => ({ energy: e / HARTREE_EV, occ: o.occupations[i], c: o.coefficients[i] }));
    const label = key.orbital.replace("−", "-");
    const stem = `orbital-${key.geometry}-${label.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
    keyDrawn.push(await draw(molden(o.atoms, o.shells, o.shells.map((s) => s.coef!), mos), [{ orbital: label, iso: ISO }], rot, stem));
  }
  const orbitals: Picture[] = save(out, keyDrawn).map((files, k) => ({ geometry: keys[k].geometry, orbital: keys[k].orbital, caption: keys[k].caption, ...files }));

  const ibo = JSON.parse(readFileSync(join(out, "ibo-path.json"), "utf8")) as IboPath;
  const tsFrame = manifest.irc_kcal.indexOf(Math.max(...manifest.irc_kcal));
  const at = { reactant: 0, ts: ibo.frames.findIndex((f) => f.frame >= tsFrame), product: ibo.frames.length - 1 };
  const moving = ibo.ibos.map((o, i) => ({ ...o, i })).sort((a, b) => Math.abs(b.delta_population) - Math.abs(a.delta_population))
    .filter((o, k) => k === 0 || Math.abs(o.delta_population) >= MIN_MOVED).slice(0, 3);
  const iboDrawn = [], captions: string[] = [];
  for (const o of moving) for (const g of GEOMS) {
    const f = ibo.frames[at[g]];
    const mos = f.coefficients.map((c, k) => ({ energy: -1 + 0.001 * k, occ: 2, c }));
    iboDrawn.push(await draw(molden(f.atoms, ibo.shells, f.shell_coefficients, mos), [{ orbital: o.i, iso: ISO, colors: PAIRS[o.i % PAIRS.length].split(" ") }], rot, `ibo-${o.i}-${g}`));
    captions.push(`${o.name}, ${{ reactant: "reactant", ts: "transition state", product: "product" }[g]}`);
  }
  const pictures: Picture[] = save(out, iboDrawn).map((files, k) => ({ caption: captions[k], ...files }));

  manifest.figures.orbitals = orbitals;
  manifest.figures.ibo = { ...(manifest.figures.ibo ?? {}), pictures };
  const made = [...orbitals, ...pictures].flatMap((p) => [p.svg, p.png]);
  manifest.files = [...manifest.files.filter((f: string) => !made.includes(f)), ...made];
  writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 1));
  console.log(`  ${orbitals.length} key orbitals, ${moving.length} localized orbitals × 3`);
}
process.exit(0);
