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
import { spawnSync } from "node:child_process";

interface Shell { atom: number; l: number; pure: boolean; exp: number[]; coef?: number[] }
interface Atom { el: string; xyz: number[] }
interface Orbitals { atoms: Atom[]; shells: Shell[]; energies_ev: number[]; occupations: number[]; homo: number; coefficients: number[][] }
interface IboFrame { frame: number; atoms: Atom[]; shell_coefficients: number[][]; coefficients: number[][] }
interface IboPath { shells: Shell[]; frames: IboFrame[]; ibos: { name: string; delta_population: number }[] }
interface KeyOrbital { geometry: "reactant" | "ts" | "product"; orbital: string; caption: string }
interface Picture { geometry?: string; orbital?: string; caption: string; png: string; svg: string }
interface Scene {
  showOrbitals(list: ({ orbital: number | string; iso?: number; colors?: string[] })[]): Promise<void>;
  render(options: { rotation: number[]; background: string }): Promise<string>;
  close(): Promise<void>;
  warnings: string[];
}
type OpenScene = (data: string, format: "molden") => Promise<Scene>;

const ROOT = join(import.meta.dir, "..");
const DATA = join(ROOT, "site", "public", "data");
const HEADLESS = process.env.RESHIKI_HEADLESS ?? "@ameyanagi/reshiki-headless";
const { openScene } = (await import(HEADLESS)) as { openScene: OpenScene };

const ISO = 0.04; // the site's 3D views start at this surface
const MIN_MOVED = 0.1; // e: localized orbitals that move less are bystanders (the explorer's rule too)
const HARTREE_EV = 27.211386;
const Z: Record<string, number> = { H: 1, C: 6, N: 7, O: 8, F: 9, P: 15, S: 16, Cl: 17, Br: 35, I: 53 };
// The 3D views' colour pairs (stage.js PAIRS), so a localized orbital has the same colours in both.
const PAIRS = ["#3a78bd #abc9e8", "#da7a30 #f3cba8", "#3e9651 #aed8b6", "#845eb8 #cfbee6", "#c84650 #eeb0b4", "#2696a0 #a4d8dc"];
const GEOMS = ["reactant", "ts", "product"] as const;
const SHELL = "spdf";
// ReShiki's pure shells run m = −l..+l; Molden's run 0, +1, −1, +2, −2, …
const MOLDEN_ORDER = (l: number) => [l, ...Array.from({ length: l }, (_, k) => [l + k + 1, l - k - 1]).flat()];

// One Molden file: the atoms, the basis and the given orbitals (coefficients in ReShiki's AO order).
function molden(atoms: Atom[], shells: Shell[], contraction: number[][], mos: { energy: number; occ: number; c: number[] }[]): string {
  if (shells.some((s, i) => i > 0 && s.atom < shells[i - 1].atom)) throw new Error("shells are not grouped by atom");
  const out = ["[Molden Format]", "[Atoms] Angs"];
  atoms.forEach((a, i) => out.push(`${a.el} ${i + 1} ${Z[a.el]} ${a.xyz.map((v) => v.toFixed(8)).join(" ")}`));
  out.push("[GTO]");
  const order: number[] = []; // Molden AO -> ReShiki AO
  let ao = 0;
  atoms.forEach((_, i) => {
    out.push(`${i + 1} 0`);
    shells.forEach((s, k) => {
      if (s.atom !== i) return;
      if (s.l > 1 && !s.pure) throw new Error("Cartesian d or f shells need Molden's Cartesian order");
      out.push(`${SHELL[s.l]} ${s.exp.length} 1.00`);
      s.exp.forEach((e, j) => out.push(`${e} ${contraction[k][j]}`));
      const n = s.l > 1 ? 2 * s.l + 1 : s.l === 1 ? 3 : 1;
      (s.l > 1 ? MOLDEN_ORDER(s.l) : [...Array(n).keys()]).forEach((m) => order.push(ao + m));
      ao += n;
    });
    out.push("");
  });
  if (shells.some((s) => s.pure && s.l > 1)) out.push("[5D]");
  out.push("[MO]");
  for (const mo of mos) {
    out.push("Sym= A", `Ene= ${mo.energy}`, "Spin= Alpha", `Occup= ${mo.occ}`);
    order.forEach((r, k) => out.push(`${k + 1} ${mo.c[r]}`));
  }
  return out.join("\n") + "\n";
}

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

async function draw(text: string, show: { orbital: number | string; iso?: number; colors?: string[] }[], rot: number[], out: string, stem: string) {
  const scene = await openScene(text, "molden");
  // Molden records no charge: the scene assumes neutral, which only matters for its bonds, not the orbitals.
  const warnings = scene.warnings.filter((w) => !w.startsWith("Charge and spin are not recorded"));
  if (warnings.length) console.log(`  ${stem}: ${warnings.join("; ")}`);
  await scene.showOrbitals(show);
  writeFileSync(join(out, `${stem}.svg`), await scene.render({ rotation: rot, background: "#ffffff" }));
  await scene.close();
  const png = spawnSync("rsvg-convert", ["-w", "1200", "-h", "1200", "-o", join(out, `${stem}.png`), join(out, `${stem}.svg`)]);
  if (png.status !== 0) throw new Error(`rsvg-convert ${stem}: ${png.stderr}`);
  return { svg: `${stem}.svg`, png: `${stem}.png` };
}

const ids = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(DATA).filter((d) => existsSync(join(DATA, d, "manifest.json")));
for (const id of ids) {
  console.log(`== ${id}`);
  const out = join(DATA, id);
  const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  const orbs = Object.fromEntries(GEOMS.map((g) => [g, JSON.parse(readFileSync(join(out, `orbitals-${g}.json`), "utf8")) as Orbitals]));
  const rot = rotation(orbs.ts.atoms, manifest.reacting_atoms);

  const orbitals: Picture[] = [];
  for (const key of manifest.key_orbitals as KeyOrbital[]) {
    const o = orbs[key.geometry];
    const mos = o.energies_ev.map((e, i) => ({ energy: e / HARTREE_EV, occ: o.occupations[i], c: o.coefficients[i] }));
    const label = key.orbital.replace("−", "-");
    const stem = `orbital-${key.geometry}-${label.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
    const files = await draw(molden(o.atoms, o.shells, o.shells.map((s) => s.coef!), mos), [{ orbital: label, iso: ISO }], rot, out, stem);
    orbitals.push({ geometry: key.geometry, orbital: key.orbital, caption: key.caption, ...files });
  }

  const ibo = JSON.parse(readFileSync(join(out, "ibo-path.json"), "utf8")) as IboPath;
  const tsFrame = manifest.irc_kcal.indexOf(Math.max(...manifest.irc_kcal));
  const at = { reactant: 0, ts: ibo.frames.findIndex((f) => f.frame >= tsFrame), product: ibo.frames.length - 1 };
  const moving = ibo.ibos.map((o, i) => ({ ...o, i })).sort((a, b) => Math.abs(b.delta_population) - Math.abs(a.delta_population))
    .filter((o, k) => k === 0 || Math.abs(o.delta_population) >= MIN_MOVED).slice(0, 3);
  const pictures: Picture[] = [];
  for (const o of moving) for (const g of GEOMS) {
    const f = ibo.frames[at[g]];
    const mos = f.coefficients.map((c, k) => ({ energy: -1 + 0.001 * k, occ: 2, c }));
    const files = await draw(molden(f.atoms, ibo.shells, f.shell_coefficients, mos), [{ orbital: o.i, iso: ISO, colors: PAIRS[o.i % PAIRS.length].split(" ") }], rot, out, `ibo-${o.i}-${g}`);
    pictures.push({ caption: `${o.name}, ${{ reactant: "reactant", ts: "transition state", product: "product" }[g]}`, ...files });
  }

  manifest.figures.orbitals = orbitals;
  manifest.figures.ibo = { ...(manifest.figures.ibo ?? {}), pictures };
  const made = [...orbitals, ...pictures].flatMap((p) => [p.svg, p.png]);
  manifest.files = [...manifest.files.filter((f: string) => !made.includes(f)), ...made];
  writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 1));
  console.log(`  ${orbitals.length} key orbitals, ${moving.length} localized orbitals × 3`);
}
process.exit(0);
