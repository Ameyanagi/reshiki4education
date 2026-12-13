// What the orbital-picture scripts share: Molden files of ReShiki's orbitals, drawn by ReShiki's headless scene
// (the desktop's mesher and renderer), cropped to what they draw and rasterized with rsvg-convert.
// Used by orbital_pictures.ts (reactions) and molecule_pictures.ts (molecules).

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

export interface Shell { atom: number; l: number; pure: boolean; exp: number[]; coef?: number[] }
export interface Atom { el: string; xyz: number[] }
export interface Orbitals { atoms: Atom[]; shells: Shell[]; energies_ev: number[]; occupations: number[]; homo: number; coefficients: number[][] }
export interface Picture { geometry?: string; orbital?: string; caption: string; png: string; svg: string; aspect: number }
interface Scene {
  showOrbitals(list: ({ orbital: number | string; iso?: number; colors?: string[] })[]): Promise<void>;
  render(options: { rotation: number[]; background: string; surface?: { fill?: string; mesh?: boolean; opacity?: number } }): Promise<string>;
  close(): Promise<void>;
  warnings: string[];
}
type OpenScene = (data: string, format: "molden") => Promise<Scene>;

const HEADLESS = process.env.RESHIKI_HEADLESS ?? "../site/public/vendor/reshiki-headless-0.18.0/src/index.js";
const { openScene } = (await import(HEADLESS)) as { openScene: OpenScene };

export const ISO = 0.04; // the site's 3D views start at this surface
// ReShiki's surface look for every still: half see-through, so atoms inside a lobe (methane's lowest orbital,
// any σ bond) stay visible and both phase colours still read.
export const SURFACE = { opacity: 50 };
export const HARTREE_EV = 27.211386;
const Z: Record<string, number> = { H: 1, B: 5, C: 6, N: 7, O: 8, F: 9, P: 15, S: 16, Cl: 17, Br: 35, I: 53 };
const SHELL = "spdf";
// ReShiki's pure shells run m = −l..+l; Molden's run 0, +1, −1, +2, −2, …
const MOLDEN_ORDER = (l: number) => [l, ...Array.from({ length: l }, (_, k) => [l + k + 1, l - k - 1]).flat()];

// One Molden file: the atoms, the basis and the given orbitals (coefficients in ReShiki's AO order).
export function molden(atoms: Atom[], shells: Shell[], contraction: number[][], mos: { energy: number; occ: number; c: number[] }[]): string {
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

export async function draw(text: string, show: { orbital: number | string; iso?: number; colors?: string[] }[], rot: number[], stem: string) {
  const scene = await openScene(text, "molden");
  // Molden records no charge: the scene assumes neutral, which only matters for its bonds, not the orbitals.
  const warnings = scene.warnings.filter((w) => !w.startsWith("Charge and spin are not recorded"));
  if (warnings.length) console.log(`  ${stem}: ${warnings.join("; ")}`);
  await scene.showOrbitals(show);
  const svg = await scene.render({ rotation: rot, background: "#ffffff", surface: SURFACE });
  await scene.close();
  return { stem, svg };
}

// The extent of what an SVG draws: circles, polygons and paths (M/L/l/C/c/z; curves by their control
// points, which bound them). ReShiki's frame is a square that holds every rotation, mostly empty for a
// long molecule.
function extent(svg: string): number[] {
  const body = svg.replace(/<defs>[\s\S]*?<\/defs>/g, "");
  const xs: number[] = [], ys: number[] = [];
  const add = (x: number, y: number) => { xs.push(x); ys.push(y); };
  for (const m of body.matchAll(/<circle cx="([-\d.e]+)" cy="([-\d.e]+)" r="([-\d.e]+)"/g)) {
    const [x, y, r] = m.slice(1).map(Number);
    add(x - r, y - r); add(x + r, y + r);
  }
  for (const m of body.matchAll(/points="([^"]+)"/g)) {
    const v = m[1].trim().split(/[\s,]+/).map(Number);
    for (let i = 0; i < v.length; i += 2) add(v[i], v[i + 1]);
  }
  for (const m of body.matchAll(/ d="([^"]+)"/g)) {
    let cmd = "", x = 0, y = 0, x0 = 0, y0 = 0;
    const nums: number[] = [];
    const flush = () => {
      for (let i = 0; i < nums.length;) {
        if (cmd === "M" || cmd === "L") { x = nums[i++]; y = nums[i++]; if (cmd === "M") { x0 = x; y0 = y; cmd = "L"; } add(x, y); }
        else if (cmd === "l") { x += nums[i++]; y += nums[i++]; add(x, y); }
        else if (cmd === "C") { for (let k = 0; k < 3; k++) { add(nums[i], nums[i + 1]); [x, y] = [nums[i], nums[i + 1]]; i += 2; } }
        else if (cmd === "c") { for (let k = 0; k < 3; k++) add(x + nums[i + 2 * k], y + nums[i + 2 * k + 1]); x += nums[i + 4]; y += nums[i + 5]; i += 6; }
        else throw new Error(`path command ${cmd} not handled`);
      }
      nums.length = 0;
    };
    for (const t of m[1].match(/[A-Za-z]|-?[\d.]+(?:e-?\d+)?/g) ?? []) {
      if (/[A-Za-z]/.test(t)) { flush(); cmd = t; if (t === "z" || t === "Z") { x = x0; y = y0; } }
      else nums.push(Number(t));
    }
    flush();
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

// Write one figure's pictures cropped to the same box (their union, with a margin), so they keep one
// scale, and rasterize each at 1200 px wide. `aspect` (width / height) lets the page size the panels.
export function save(out: string, drawn: { stem: string; svg: string }[]) {
  const boxes = drawn.map((d) => extent(d.svg));
  const lo = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1]))];
  const hi = [Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
  const pad = 0.04 * Math.max(hi[0] - lo[0], hi[1] - lo[1]);
  const [x, y, w, h] = [lo[0] - pad, lo[1] - pad, hi[0] - lo[0] + 2 * pad, hi[1] - lo[1] + 2 * pad].map((v) => +v.toFixed(3));
  return drawn.map(({ stem, svg }) => {
    const cropped = svg
      .replace(/^<svg ([^>]*?)viewBox="[^"]*" width="[^"]*" height="[^"]*"/, `<svg $1viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"`)
      .replace(/<rect x="[^"]*" y="[^"]*" width="[^"]*" height="[^"]*"/, `<rect x="${x}" y="${y}" width="${w}" height="${h}"`);
    if (cropped === svg) throw new Error(`${stem}: the SVG frame was not where expected`);
    writeFileSync(join(out, `${stem}.svg`), cropped);
    const png = spawnSync("rsvg-convert", ["-w", "1200", "-h", String(Math.round((1200 * h) / w)), "-o", join(out, `${stem}.png`), join(out, `${stem}.svg`)]);
    if (png.status !== 0) throw new Error(`rsvg-convert ${stem}: ${png.stderr}`);
    return { svg: `${stem}.svg`, png: `${stem}.png`, aspect: +(w / h).toFixed(3) };
  });
}

