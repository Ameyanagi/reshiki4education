// Rotations as ReShiki's scenes take them, [w, x, y, z], shared by the 3D views (reshiki-stage.js) and the
// still pictures (pipeline/orbital_pictures.ts) so both show a reaction from the same side.

// The rotation that applies `q` first, then `p`.
export function multiply(p: number[], q: number[]): number[] {
  const [a1, b1, c1, d1] = p, [a2, b2, c2, d2] = q;
  return [a1 * a2 - b1 * b2 - c1 * c2 - d1 * d2, a1 * b2 + b1 * a2 + c1 * d2 - d1 * c2, a1 * c2 - b1 * d2 + c1 * a2 + d1 * b2, a1 * d2 + b1 * c2 - c1 * b2 + d1 * a2];
}

// The starting view: the two farthest-apart reacting atoms left to right, tilted 0.3 rad.
export function rotation(atoms: { xyz: number[] }[], reacting: number[]): number[] {
  let best = [1, 0, 0], far = 0;
  for (const a of reacting) for (const b of reacting) {
    const d = atoms[b].xyz.map((v, k) => v - atoms[a].xyz[k]);
    const n = Math.hypot(...d);
    if (n > far) { far = n; best = d.map((v) => v / n); }
  }
  // q1 turns `best` onto +x; q2 turns 0.3 rad about x.
  const [x, y, z] = best, w1 = 1 + x;
  const q1 = w1 < 1e-9 ? [0, 0, 1, 0] : (() => { const v = [w1, 0, z, -y]; const n = Math.hypot(...v); return v.map((c) => c / n); })();
  const q2 = [Math.cos(0.15), Math.sin(0.15), 0, 0];
  return multiply(q2, q1);
}
