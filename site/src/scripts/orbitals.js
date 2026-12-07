// Evaluate molecular orbitals from ReShiki's canonical AO contract (docs/plans/xtb-data.md in ReShiki):
// shells in order; Cartesian components x^a y^b z^c with a from l down to 0, then b from l-a down to 0;
// pure shells m = -l..+l without the Condon–Shortley phase; every AO has unit self-overlap.

export const BOHR_PER_ANGSTROM = 1 / 0.529177210903;

const dfac = (n) => (n <= 0 ? 1 : n * dfac(n - 2)); // (n)!!, with (-1)!! = 1

// Monomials as [coefficient, a, b, c]; positive factors do not matter because each AO is renormalized.
const PURE = {
  2: [
    [[1, 1, 1, 0]],
    [[1, 0, 1, 1]],
    [[2, 0, 0, 2], [-1, 2, 0, 0], [-1, 0, 2, 0]],
    [[1, 1, 0, 1]],
    [[1, 2, 0, 0], [-1, 0, 2, 0]],
  ],
  3: [
    [[3, 2, 1, 0], [-1, 0, 3, 0]],
    [[1, 1, 1, 1]],
    [[4, 0, 1, 2], [-1, 2, 1, 0], [-1, 0, 3, 0]],
    [[2, 0, 0, 3], [-3, 2, 0, 1], [-3, 0, 2, 1]],
    [[4, 1, 0, 2], [-1, 3, 0, 0], [-1, 1, 2, 0]],
    [[1, 2, 0, 1], [-1, 0, 2, 1]],
    [[1, 3, 0, 0], [-3, 1, 2, 0]],
  ],
};

function cartesian(l) {
  const out = [];
  for (let a = l; a >= 0; a--) for (let b = l - a; b >= 0; b--) out.push([[1, a, b, l - a - b]]);
  return out;
}

// ∫ x^n e^{-γ x²} dx over the real line.
const gauss1d = (n, g) => (n % 2 ? 0 : (dfac(n - 1) / (2 * g) ** (n / 2)) * Math.sqrt(Math.PI / g));

function primitiveNorm(alpha, l) {
  return (2 * alpha / Math.PI) ** 0.75 * (4 * alpha) ** (l / 2) / Math.sqrt(dfac(2 * l - 1));
}

// Expand a shell into AOs: { center, exps, weights (d·n), comps: [{ poly, norm }] }.
export function prepareBasis(shells, atoms) {
  return shells.map((s) => {
    if (s.l > 3 || (s.pure && !PURE[s.l])) throw new Error(`unsupported shell l=${s.l}`);
    const weights = s.exp.map((a, i) => s.coef[i] * primitiveNorm(a, s.l));
    const polys = s.pure && s.l > 1 ? PURE[s.l] : cartesian(s.l);
    const comps = polys.map((poly) => {
      let overlap = 0;
      for (let i = 0; i < s.exp.length; i++)
        for (let j = 0; j < s.exp.length; j++) {
          const g = s.exp[i] + s.exp[j];
          let ang = 0;
          for (const [c1, a1, b1, z1] of poly)
            for (const [c2, a2, b2, z2] of poly)
              ang += c1 * c2 * gauss1d(a1 + a2, g) * gauss1d(b1 + b2, g) * gauss1d(z1 + z2, g);
          overlap += weights[i] * weights[j] * ang;
        }
      return { poly, norm: 1 / Math.sqrt(overlap) };
    });
    const center = atoms[s.atom].xyz.map((v) => v * BOHR_PER_ANGSTROM);
    // Radius (bohr²) beyond which the most diffuse primitive is below 1e-9 of its peak.
    const cutoff2 = 20.7 / Math.min(...s.exp);
    return { center, exps: s.exp, weights, comps, cutoff2 };
  });
}

// Grid covering the molecule with `margin` bohr, at most `maxPoints` per axis.
export function makeGrid(atoms, { margin = 5.5, spacing = 0.3, maxPoints = 80 } = {}) {
  const pos = atoms.map((a) => a.xyz.map((v) => v * BOHR_PER_ANGSTROM));
  const lo = [0, 1, 2].map((k) => Math.min(...pos.map((p) => p[k])) - margin);
  const hi = [0, 1, 2].map((k) => Math.max(...pos.map((p) => p[k])) + margin);
  const step = Math.max(spacing, ...[0, 1, 2].map((k) => (hi[k] - lo[k]) / (maxPoints - 1)));
  const n = [0, 1, 2].map((k) => Math.floor((hi[k] - lo[k]) / step) + 1);
  return { origin: lo, step, n };
}

// ψ on the grid for one MO (coefficients over all AOs), x slowest and z fastest, as in cube files.
export function evaluate(basis, coefficients, grid) {
  const { origin, step, n } = grid;
  const values = new Float32Array(n[0] * n[1] * n[2]);
  let mu = 0;
  for (const sh of basis) {
    const cs = sh.comps.map((comp, k) => coefficients[mu + k] * comp.norm);
    mu += sh.comps.length;
    if (cs.every((c) => Math.abs(c) < 1e-6)) continue;
    const [cx, cy, cz] = sh.center;
    for (let i = 0; i < n[0]; i++) {
      const x = origin[0] + i * step - cx;
      for (let j = 0; j < n[1]; j++) {
        const y = origin[1] + j * step - cy;
        const xy2 = x * x + y * y;
        if (xy2 > sh.cutoff2) continue;
        const row = (i * n[1] + j) * n[2];
        for (let k = 0; k < n[2]; k++) {
          const z = origin[2] + k * step - cz;
          const r2 = xy2 + z * z;
          if (r2 > sh.cutoff2) continue;
          let radial = 0;
          for (let p = 0; p < sh.exps.length; p++) radial += sh.weights[p] * Math.exp(-sh.exps[p] * r2);
          let ang = 0;
          for (let q = 0; q < sh.comps.length; q++) {
            if (cs[q] === 0) continue;
            let poly = 0;
            for (const [c, a, b, e] of sh.comps[q].poly) poly += c * x ** a * y ** b * z ** e;
            ang += cs[q] * poly;
          }
          values[row + k] += ang * radial;
        }
      }
    }
  }
  return values;
}

// Gaussian cube text, the volume format 3Dmol.js reads.
export function toCube(atoms, grid, values, title = "orbital") {
  const Z = { H: 1, B: 5, C: 6, N: 7, O: 8, F: 9, P: 15, S: 16, Cl: 17, Br: 35, I: 53 };
  const { origin, step, n } = grid;
  const lines = [title, "generated in the browser from ReShiki g-xTB coefficients"];
  lines.push(`${atoms.length} ${origin.map((v) => v.toFixed(6)).join(" ")}`);
  lines.push(`${n[0]} ${step.toFixed(6)} 0 0`, `${n[1]} 0 ${step.toFixed(6)} 0`, `${n[2]} 0 0 ${step.toFixed(6)}`);
  for (const a of atoms)
    lines.push(`${Z[a.el] ?? 0} 0 ${a.xyz.map((v) => (v * BOHR_PER_ANGSTROM).toFixed(6)).join(" ")}`);
  const parts = [lines.join("\n")];
  for (let i = 0; i < values.length; i += 6)
    parts.push(Array.from(values.subarray(i, i + 6), (v) => v.toExponential(4)).join(" "));
  return parts.join("\n") + "\n";
}

export function orbitalLabel(index, homo) {
  if (index <= homo) return index === homo ? "HOMO" : `HOMO−${homo - index}`;
  return index === homo + 1 ? "LUMO" : `LUMO+${index - homo - 1}`;
}

export function orbitalIndex(label, homo) {
  const m = /^(HOMO|LUMO)(?:([-+−])(\d+))?$/.exec(label);
  if (!m) throw new Error(`bad orbital label ${label}`);
  const base = m[1] === "HOMO" ? homo : homo + 1;
  const off = m[3] ? Number(m[3]) * (m[2] === "+" ? 1 : -1) : 0;
  return base + off;
}

// Share of an orbital's AO weight (c², a rough Mulliken-like measure) on the given atoms.
export function atomShare(shells, coefficients, atomSet) {
  let on = 0, total = 0, mu = 0;
  for (const s of shells) {
    const count = s.pure && s.l > 1 ? 2 * s.l + 1 : ((s.l + 1) * (s.l + 2)) / 2;
    for (let k = 0; k < count; k++, mu++) {
      const w = coefficients[mu] ** 2;
      total += w;
      if (atomSet.has(s.atom)) on += w;
    }
  }
  return total ? on / total : 0;
}
