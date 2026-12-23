// Shared by the lesson explorers and the pipeline that draws their static figures.
export interface Shell { atom: number; l: number; pure: boolean; exp: number[]; coef?: number[] }
export interface Atom { el: string; xyz: number[] }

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
