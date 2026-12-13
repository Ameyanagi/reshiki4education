// Evaluates one molecular orbital on a grid and turns it into two triangle meshes (one per phase),
// off the main thread. Jobs name a data file and an orbital; urgent jobs jump the queue.
import { BOHR_PER_ANGSTROM, evaluate, makeGrid, prepareBasis } from "./orbitals.js";

const files = new Map(); // url -> parsed JSON (promise)
const fields = new Map(); // field key -> { grid, values }, most recent last
const FIELD_LIMIT = 8;
const queue = [];
let busy = false;

self.onmessage = ({ data }) => {
  if (data.cancel) {
    for (let i = queue.length - 1; i >= 0; i--)
      if (!queue[i].urgent && queue[i].owner === data.owner) self.postMessage({ id: queue.splice(i, 1)[0].id });
    return;
  }
  queue.push(data);
  pump();
};

async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const at = queue.findLastIndex((j) => j.urgent);
    const [job] = queue.splice(at < 0 ? 0 : at, 1);
    try {
      const mesh = await run(job);
      const buffers = [mesh.pos, mesh.neg].flatMap((m) => [m.vertices.buffer, m.normals.buffer, m.faces.buffer]);
      self.postMessage({ id: job.id, mesh }, buffers);
    } catch (err) {
      self.postMessage({ id: job.id, error: err.message });
    }
    await new Promise((r) => setTimeout(r)); // let newer messages in
  }
  busy = false;
}

function load(url) {
  if (!files.has(url))
    files.set(url, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      return r.json();
    }));
  return files.get(url);
}

// job: { url, orbital } for a single-geometry file, { url, track, sample } for a path file, or
// { url, ibo, sample } for a localized-orbital path file.
async function run(job) {
  const data = await load(job.url);
  const onPath = job.sample !== undefined;
  const local = onPath && job.ibo !== undefined ? data.frames[job.sample] : null;
  const key = `${job.url}#${job.track ?? ""}/${job.ibo ?? ""}:${job.sample ?? job.orbital}`;
  let field = fields.get(key);
  if (field) fields.delete(key);
  else {
    const atoms = local ? local.atoms : onPath ? data.atoms[job.sample] : data.atoms;
    const coefficients = local ? local.coefficients[job.ibo] : onPath ? data.tracks[job.track].coefficients[job.sample]
      : job.ibo !== undefined ? data.ibos.coefficients[job.ibo] : data.coefficients[job.orbital];
    const grid = makeGrid(atoms, onPath ? { spacing: 0.36, maxPoints: 64 } : {});
    // On a path, g-xTB's contraction coefficients change from frame to frame.
    const coefs = local ? local.shell_coefficients : onPath ? data.shell_coefficients?.[job.sample] : null;
    const shells = coefs ? data.shells.map((s, i) => ({ ...s, coef: coefs[i] })) : data.shells;
    field = { grid, values: evaluate(prepareBasis(shells, atoms), coefficients, grid) };
  }
  fields.set(key, field);
  if (fields.size > FIELD_LIMIT) fields.delete(fields.keys().next().value);
  return { pos: surface(field, job.iso, 1), neg: surface(field, job.iso, -1) };
}

const CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const TETS = [[0, 5, 1, 6], [0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6]];

// Isosurface sign·ψ = iso by marching tetrahedra. Vertices are shared along grid edges and carry
// the field gradient as their normal, so the surface shades smoothly. Coordinates are in Å.
function surface({ grid, values }, iso, sign) {
  const [nx, ny, nz] = grid.n;
  const { origin, step } = grid;
  const total = nx * ny * nz;
  const offsets = CORNERS.map(([a, b, c]) => (a * ny + b) * nz + c);
  const vertices = [], normals = [], faces = [];
  const shared = new Map();
  const scale = 1 / BOHR_PER_ANGSTROM;
  const corner = new Float64Array(8);
  const g1 = [0, 0, 0], g2 = [0, 0, 0];

  const gradient = (p, out) => {
    const k = p % nz, j = ((p - k) / nz) % ny, i = (p - k - j * nz) / (ny * nz);
    out[0] = values[i < nx - 1 ? p + ny * nz : p] - values[i > 0 ? p - ny * nz : p];
    out[1] = values[j < ny - 1 ? p + nz : p] - values[j > 0 ? p - nz : p];
    out[2] = values[k < nz - 1 ? p + 1 : p] - values[k > 0 ? p - 1 : p];
  };
  const vertex = (p, q) => {
    const lo = Math.min(p, q), hi = Math.max(p, q);
    const key = lo * total + hi;
    let at = shared.get(key);
    if (at !== undefined) return at;
    const a = sign * values[lo], b = sign * values[hi];
    const t = (iso - a) / (b - a);
    gradient(lo, g1);
    gradient(hi, g2);
    let len = 0;
    for (let d = 0; d < 3; d++) {
      g1[d] = -sign * (g1[d] + (g2[d] - g1[d]) * t);
      len += g1[d] * g1[d];
    }
    len = Math.sqrt(len) || 1;
    const k1 = lo % nz, j1 = ((lo - k1) / nz) % ny, i1 = (lo - k1 - j1 * nz) / (ny * nz);
    const k2 = hi % nz, j2 = ((hi - k2) / nz) % ny, i2 = (hi - k2 - j2 * nz) / (ny * nz);
    at = vertices.length / 3;
    vertices.push(
      (origin[0] + (i1 + (i2 - i1) * t) * step) * scale,
      (origin[1] + (j1 + (j2 - j1) * t) * step) * scale,
      (origin[2] + (k1 + (k2 - k1) * t) * step) * scale,
    );
    normals.push(g1[0] / len, g1[1] / len, g1[2] / len);
    shared.set(key, at);
    return at;
  };

  // Wind every triangle counter-clockwise seen from outside, where its normals point.
  const triangle = (a, b, c) => {
    const A = 3 * a, B = 3 * b, C = 3 * c;
    const ux = vertices[B] - vertices[A], uy = vertices[B + 1] - vertices[A + 1], uz = vertices[B + 2] - vertices[A + 2];
    const vx = vertices[C] - vertices[A], vy = vertices[C + 1] - vertices[A + 1], vz = vertices[C + 2] - vertices[A + 2];
    const facing = (uy * vz - uz * vy) * (normals[A] + normals[B] + normals[C]) +
      (uz * vx - ux * vz) * (normals[A + 1] + normals[B + 1] + normals[C + 1]) +
      (ux * vy - uy * vx) * (normals[A + 2] + normals[B + 2] + normals[C + 2]);
    if (facing >= 0) faces.push(a, b, c);
    else faces.push(a, c, b);
  };

  for (let i = 0; i < nx - 1; i++)
    for (let j = 0; j < ny - 1; j++) {
      const row = (i * ny + j) * nz;
      for (let k = 0; k < nz - 1; k++) {
        const base = row + k;
        let max = -Infinity, min = Infinity;
        for (let c = 0; c < 8; c++) {
          const v = sign * values[base + offsets[c]];
          corner[c] = v;
          if (v > max) max = v;
          if (v < min) min = v;
        }
        if (max <= iso || min > iso) continue;
        for (const tet of TETS) {
          const inside = [], outside = [];
          for (const c of tet) (corner[c] > iso ? inside : outside).push(base + offsets[c]);
          if (inside.length === 1 || inside.length === 3) {
            const [apex] = inside.length === 1 ? inside : outside;
            const rest = inside.length === 1 ? outside : inside;
            triangle(vertex(apex, rest[0]), vertex(apex, rest[1]), vertex(apex, rest[2]));
          } else if (inside.length === 2) {
            const [a, b] = inside, [c, d] = outside;
            const ac = vertex(a, c), ad = vertex(a, d), bd = vertex(b, d), bc = vertex(b, c);
            triangle(ac, ad, bd);
            triangle(ac, bd, bc);
          }
        }
      }
    }
  return { vertices: relax(new Float32Array(vertices), faces), normals: new Float32Array(normals), faces: new Uint32Array(faces) };
}

// Marching tetrahedra leaves a faint ripple along the grid. Two Taubin passes (a smoothing step,
// then a slightly larger un-shrinking step) even it out without moving the surface.
function relax(vertices, faces) {
  const count = vertices.length / 3;
  const sum = new Float32Array(vertices.length), degree = new Uint16Array(count);
  for (const factor of [0.5, -0.53, 0.5, -0.53]) {
    sum.fill(0);
    degree.fill(0);
    for (let f = 0; f < faces.length; f += 3)
      for (let e = 0; e < 3; e++) {
        const a = faces[f + e], b = faces[f + ((e + 1) % 3)];
        for (let d = 0; d < 3; d++) sum[3 * a + d] += vertices[3 * b + d];
        degree[a]++;
      }
    for (let v = 0; v < count; v++)
      if (degree[v])
        for (let d = 0; d < 3; d++) vertices[3 * v + d] += factor * (sum[3 * v + d] / degree[v] - vertices[3 * v + d]);
  }
  return vertices;
}
