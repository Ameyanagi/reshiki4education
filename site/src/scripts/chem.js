// Shared by the pages (at build time) and their scripts: text helpers, names and small drawings.
// Nothing here touches the document.
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Escaped title with the N of SN1/SN2 set as a subscript, as the book prints it, and the hyphen after a locant or
// descriptor (2-, 1,4-, (E)-, cis-) non-breaking, so a name never wraps after it.
export const chemTitle = (s) => esc(s)
  .replace(/\bSN([12])\b/g, "S<sub>N</sub>$1")
  .replace(/(\b\d+(?:,\d+)*|\([EZRS]\)|\b(?:cis|trans|tert|sec|ortho|meta|para|[omp]))-(?=\p{L})/gu, "$1\u2011");

// Number with a true minus sign; `plus` adds an explicit + to positive values.
export const num = (v, digits = 1, plus = false) => {
  const s = Math.abs(v).toFixed(digits);
  return (v < 0 && Number(s) !== 0 ? "−" : plus && Number(s) !== 0 ? "+" : "") + s;
};

// Chapter titles of OpenStax Organic Chemistry: A Tenth Edition, used when the data gives none.
/** @type {Record<number, string>} */
export const CHAPTERS = {
  1: "Structure and Bonding", 2: "Polar Covalent Bonds; Acids and Bases",
  3: "Organic Compounds: Alkanes and Their Stereochemistry", 4: "Organic Compounds: Cycloalkanes and Their Stereochemistry",
  5: "Stereochemistry at Tetrahedral Centers", 6: "An Overview of Organic Reactions",
  7: "Alkenes: Structure and Reactivity", 8: "Alkenes: Reactions and Synthesis",
  9: "Alkynes: An Introduction to Organic Synthesis", 10: "Organohalides",
  11: "Reactions of Alkyl Halides: Nucleophilic Substitutions and Eliminations",
  12: "Structure Determination: Mass Spectrometry and Infrared Spectroscopy",
  13: "Structure Determination: Nuclear Magnetic Resonance Spectroscopy",
  14: "Conjugated Compounds and Ultraviolet Spectroscopy", 15: "Benzene and Aromaticity",
  16: "Chemistry of Benzene: Electrophilic Aromatic Substitution", 17: "Alcohols and Phenols",
  18: "Ethers and Epoxides; Thiols and Sulfides", 19: "Aldehydes and Ketones: Nucleophilic Addition Reactions",
  20: "Carboxylic Acids and Nitriles", 21: "Carboxylic Acid Derivatives: Nucleophilic Acyl Substitution Reactions",
  22: "Carbonyl Alpha-Substitution Reactions", 23: "Carbonyl Condensation Reactions",
  24: "Amines and Heterocycles", 25: "Biomolecules: Carbohydrates",
  26: "Biomolecules: Amino Acids, Peptides, and Proteins", 27: "Biomolecules: Lipids",
  28: "Biomolecules: Nucleic Acids", 29: "The Organic Chemistry of Metabolic Pathways",
  30: "Orbitals and Organic Chemistry: Pericyclic Reactions", 31: "Synthetic Polymers",
};


/** @type {("reactant" | "ts" | "product")[]} */
export const GEOMS = ["reactant", "ts", "product"];
export const GEOM_NAMES = { reactant: "reactant", ts: "transition state", product: "product" };
export const GEOM_TITLES = { reactant: "Reactant", ts: "Transition state", product: "Product" };
export const minus = (label) => label.replace("-", "−");
export const letter = (i) => String.fromCharCode(97 + i);

// Address of a pipeline file. Data is fetched by URL, so each build stamps it against stale caches.
export const dataUrl = (id, file) => `/data/${encodeURIComponent(id)}/${file}?v=${__BUILD__}`;

// A shell command broken before its options, with `\` continuations, to fit the column.
export const wrapCommand = (command) => {
  const [head, ...options] = command.split(/ (?=--(?!cli))/);
  const lines = [head];
  for (const o of options) {
    if (lines.at(-1).length + o.length < 44) lines[lines.length - 1] += ` ${o}`;
    else lines.push(`    ${o}`);
  }
  return lines.join(" \\\n");
};

export function niceTicks(lo, hi, about) {
  const raw = (hi - lo) / about;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  // Ticks run out to the round values that enclose the data, as on ReShiki's axes.
  const out = [];
  for (let t = Math.floor(lo / step + 1e-9); t <= Math.ceil(hi / step - 1e-9); t++) out.push(t * step);
  return out;
}

// The computed IRC as a figure in ReShiki's profile style: every IRC step is a point, with level
// bars at the reactant, transition state and product. Black on white, like ReShiki's exports.
export function ircSvg(manifest) {
  const e = manifest.irc_kcal, n = e.length, ts = e.indexOf(Math.max(...e));
  const W = 560, H = 370, L = 66, T = 36, B = 52, PAD = 30;
  const ticks = niceTicks(Math.min(...e), Math.max(...e), 5);
  const lo = Math.min(...e, ...ticks), hi = Math.max(...e, ...ticks);
  const x = (i) => L + PAD + (i / (n - 1)) * (W - L - 2 * PAD - 8), y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const font = `font-family="Helvetica, Arial, sans-serif"`;
  const level = (i, name, above) => `<line x1="${x(i) - 20}" x2="${x(i) + 20}" y1="${y(e[i])}" y2="${y(e[i])}" stroke="#000" stroke-width="3"/>
    <text x="${x(i)}" y="${y(e[i]) + (above ? -12 : 22)}" text-anchor="middle" font-size="15" ${font} stroke="#fff" stroke-width="4" paint-order="stroke">${name} ${num(e[i])}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>
    <line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="#000"/>
    ${ticks.map((t) => `<line x1="${L - 5}" x2="${L}" y1="${y(t)}" y2="${y(t)}" stroke="#000"/><text x="${L - 9}" y="${y(t) + 4.5}" text-anchor="end" font-size="13" ${font}>${num(t, 0)}</text>`).join("")}
    <text transform="translate(16 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle" font-size="14" ${font}>ΔE (kcal/mol)</text>
    <line x1="${L}" x2="${W - 8}" y1="${H - B}" y2="${H - B}" stroke="#000"/>
    ${[0, ts, n - 1].map((i) => `<line x1="${x(i)}" x2="${x(i)}" y1="${H - B}" y2="${H - B + 5}" stroke="#000"/><text x="${x(i)}" y="${H - B + 19}" text-anchor="middle" font-size="13" ${font}>${i}</text>`).join("")}
    <text x="${(x(0) + x(n - 1)) / 2}" y="${H - 8}" text-anchor="middle" font-size="14" ${font}>Reaction coordinate (IRC step)</text>
    <text x="${L + 8}" y="${T + 12}" font-size="12" ${font}>${esc(manifest.level.split(",")[0])} IRC, ${n} points</text>
    <path d="${e.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("")}" fill="none" stroke="#000" stroke-width="1"/>
    ${e.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="1.5"/>`).join("")}
    ${level(0, "R", e[0] >= e[n - 1])}${level(ts, "TS‡", true)}${level(n - 1, "P", e[0] < e[n - 1])}</svg>`;
}

// Canonical orbitals followed along the path: HOMO and LUMO follow energy order; the others
// follow one orbital's character from the structure it was picked at (`anchor`).
export const byCharacter = (t) => t.anchor != null;
// A short chemical name for a line's end: the caption up to its first comma, colon or bracket.
export const shortName = (t) => (byCharacter(t) ? t.caption.split(/[,:]| \(/)[0].trim() : minus(t.label));

// The followed orbitals' energies along the computed path, in the style of ircSvg: one line per
// orbital, solid in energy order, dashed by character, lettered at its end.
export function orbitalEnergySvg(manifest, path) {
  const n = manifest.irc_kcal.length, ts = manifest.irc_kcal.indexOf(Math.max(...manifest.irc_kcal));
  const W = 560, H = 370, L = 66, T = 36, B = 52, R = 34, PAD = 30;
  const all = path.tracks.flatMap((t) => t.energies_ev);
  const ticks = niceTicks(Math.min(...all), Math.max(...all), 5);
  const lo = Math.min(...all, ...ticks), hi = Math.max(...all, ...ticks);
  const x = (i) => L + PAD + (i / (n - 1)) * (W - L - R - 2 * PAD), y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const font = `font-family="Helvetica, Arial, sans-serif"`;
  // End letters, pushed apart where lines finish close together.
  const ends = path.tracks.map((t, i) => ({ i, y: y(t.energies_ev.at(-1)) })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) ends[k].y = Math.max(ends[k].y, ends[k - 1].y + 15);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>
    <line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="#000"/>
    ${ticks.map((t) => `<line x1="${L - 5}" x2="${L}" y1="${y(t)}" y2="${y(t)}" stroke="#000"/><text x="${L - 9}" y="${y(t) + 4.5}" text-anchor="end" font-size="13" ${font}>${num(t, 0)}</text>`).join("")}
    <text transform="translate(16 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle" font-size="14" ${font}>Orbital energy (eV)</text>
    <line x1="${L}" x2="${W - 8}" y1="${H - B}" y2="${H - B}" stroke="#000"/>
    ${[0, ts, n - 1].map((i) => `<line x1="${x(i)}" x2="${x(i)}" y1="${H - B}" y2="${H - B + 5}" stroke="#000"/><text x="${x(i)}" y="${H - B + 19}" text-anchor="middle" font-size="13" ${font}>${i}</text>`).join("")}
    <text x="${(x(0) + x(n - 1)) / 2}" y="${H - 8}" text-anchor="middle" font-size="14" ${font}>Reaction coordinate (IRC step)</text>
    <line x1="${x(ts)}" x2="${x(ts)}" y1="${T}" y2="${H - B}" stroke="#000" stroke-width="0.75" stroke-dasharray="2 3"/>
    <text x="${x(ts)}" y="${T - 10}" text-anchor="middle" font-size="13" ${font}>TS‡</text>
    <text x="${L + 8}" y="${T + 12}" font-size="12" ${font}>${esc(manifest.level.split(",")[0])}, ${path.frames.length} structures</text>
    ${path.tracks.map((t, i) => {
      const pts = t.energies_ev.map((e, k) => [x(path.frames[k]), y(e)]);
      const end = ends.find((e) => e.i === i).y, [lx, ly] = pts.at(-1);
      return `<path d="${pts.map(([px, py], k) => `${k ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join("")}" fill="none" stroke="#000" stroke-width="1.5"${byCharacter(t) ? ` stroke-dasharray="6 4"` : ""}/>
        ${pts.map(([px, py]) => `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="1.8"/>`).join("")}
        <path d="M${lx + 3},${ly} L${lx + 12},${end}" fill="none" stroke="#999" stroke-width="0.75"/>
        <text x="${lx + 15}" y="${end + 4.5}" font-size="15" font-style="italic" font-weight="700" ${font}>${letter(i)}</text>`;
    }).join("")}</svg>`;
}

// A molecule's orbital energies on a true eV scale, in the style of ircSvg: every filled orbital and the empty
// ones up to the highest key orbital, filled levels with their electron pair. Levels too close to tell apart
// (degenerate ones among them) sit side by side. π orbitals (pi[i]) are black, σ grey; key orbitals are lettered
// as their pictures are.
export function levelsSvg(manifest, orb) {
  const keys = manifest.key_orbitals, pi = manifest.pi_character;
  const top = Math.max(orb.homo + 1, ...keys.map((k) => k.index));
  const shown = orb.energies_ev.slice(0, top + 1).map((e, i) => ({ e, i }));
  const W = 560, H = 420, L = 66, T = 30, B = 30, X = 250, BAR = 44, GAP = 10;
  const ticks = niceTicks(shown[0].e, shown.at(-1).e, 6);
  const lo = Math.min(shown[0].e, ...ticks), hi = Math.max(shown.at(-1).e, ...ticks);
  const y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const font = `font-family="Helvetica, Arial, sans-serif"`;
  // Levels within 4 px of each other (degenerate ones among them) are laid out side by side about the centre
  // line, each still at its own energy.
  const groups = [];
  for (const level of shown) {
    const last = groups.at(-1);
    if (last && y(last.at(-1).e) - y(level.e) < 4) last.push(level);
    else groups.push([level]);
  }
  const labels = [];
  const bars = groups.flatMap((g) => g.map((level, k) => {
    const x = X + (k - (g.length - 1) / 2) * (BAR + GAP), yy = y(level.e);
    const key = keys.findIndex((o) => o.index === level.i);
    if (key >= 0) labels.push({ key, x: x + BAR / 2, y: yy, ly: yy });
    const ink = pi && !pi[level.i] ? "#9a9a9a" : "#000";
    // Electrons as half-arrows through the level, as ReShiki's MO diagram draws them: up, then down for a pair.
    const spins = orb.occupations[level.i] > 1 ? [[x - 7, -1], [x + 7, 1]] : orb.occupations[level.i] > 0 ? [[x, -1]] : [];
    return `<line x1="${x - BAR / 2}" x2="${x + BAR / 2}" y1="${yy}" y2="${yy}" stroke="${ink}" stroke-width="${key >= 0 ? 3 : 2}"/>
      ${spins.map(([ax, d]) => `<path d="M${ax},${yy - 7 * d} V${yy + 7 * d} M${ax - 3},${yy + 4 * d} L${ax},${yy + 7 * d} L${ax + 3},${yy + 4 * d}" fill="none" stroke="${ink}" stroke-width="1.5" stroke-linejoin="round"/>`).join("")}`;
  }));
  // Letters right of the levels, bottom up, pushed apart where levels are close.
  labels.sort((a, b) => b.y - a.y);
  for (let k = 1; k < labels.length; k++) labels[k].ly = Math.min(labels[k].y, labels[k - 1].ly - 17);
  const right = Math.max(...labels.map((l) => l.x)) + 26;
  const gap = (y(orb.energies_ev[orb.homo]) + y(orb.energies_ev[orb.homo + 1])) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>
    <line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="#000"/>
    ${ticks.map((t) => `<line x1="${L - 5}" x2="${L}" y1="${y(t)}" y2="${y(t)}" stroke="#000"/><text x="${L - 9}" y="${y(t) + 4.5}" text-anchor="end" font-size="13" ${font}>${num(t, 0)}</text>`).join("")}
    <text transform="translate(16 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle" font-size="14" ${font}>Orbital energy (eV)</text>
    <text x="${L + 8}" y="${T - 12}" font-size="12" ${font}>${esc(manifest.level.split(",")[0])}, ${shown.length} of ${orb.energies_ev.length} orbitals</text>
    <line x1="${L}" x2="${W - 8}" y1="${gap}" y2="${gap}" stroke="#999" stroke-width="0.75" stroke-dasharray="2 3"/>
    <text x="${W - 10}" y="${gap + 15}" text-anchor="end" font-size="12" ${font}>filled</text>
    <text x="${W - 10}" y="${gap - 7}" text-anchor="end" font-size="12" ${font}>empty</text>
    ${bars.join("")}
    ${labels.map((l) => `<path d="M${l.x + 3},${l.y} L${right - 6},${l.ly}" fill="none" stroke="#999" stroke-width="0.75"/>
      <text x="${right}" y="${l.ly + 5}" font-size="15" font-style="italic" font-weight="700" ${font}>${letter(l.key)}</text>
      <text x="${right + 14}" y="${l.ly + 5}" font-size="12.5" ${font}>${esc(minus(keys[l.key].orbital))} ${num(keys[l.key].energy_ev, 2)}</text>`).join("")}</svg>`;
}

// Where a conformation's frame sits on its axis: a dihedral angle in degrees, or a step along the joined paths.
export const isScan = (manifest) => manifest.coordinate.unit === "°";

// Energy along a conformational change, in the style of ircSvg: every computed point, the named points labelled,
// and (for a scan) the transition states as open diamonds and the relaxed minima as open circles.
export function scanSvg(manifest) {
  const { x: xs, kcal: e } = manifest, n = e.length, scan = isScan(manifest);
  const W = 560, H = 370, L = 66, T = 40, B = 52, PAD = 16;
  const ticks = niceTicks(Math.min(...e), Math.max(...e), 5);
  const lo = Math.min(...e, ...ticks), hi = Math.max(...e, ...ticks);
  const x = (v) => L + PAD + ((v - xs[0]) / (xs[n - 1] - xs[0])) * (W - L - 2 * PAD - 8);
  const y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const font = `font-family="Helvetica, Arial, sans-serif"`;
  const xTicks = scan ? xs.filter((v) => v % 60 === 0) : niceTicks(0, n - 1, 5).filter((v) => v <= n - 1);
  // A transition state at 0° is also the one at 360°: the same dihedral angle.
  const ts = scan ? manifest.transition_states.flatMap((t) => (t.dihedral === 0 ? [0, 360] : [t.dihedral]).map((d) => ({ d, kcal: t.kcal }))) : [];
  const minima = scan ? Object.values(manifest.minima) : [];
  // Labels sit above their points. A scan's point is named only: its energy is that of the held structure,
  // and the transition state (the diamond) is the barrier.
  const label = (p) => {
    const anchor = p.frame === 0 ? "start" : p.frame === n - 1 ? "end" : "middle";
    return `<text x="${x(xs[p.frame])}" y="${y(p.kcal) - 14}" text-anchor="${anchor}" font-size="13" ${font} stroke="#fff" stroke-width="4" paint-order="stroke">${esc(p.name)}${scan ? "" : ` ${num(p.kcal)}`}</text>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>
    <line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="#000"/>
    ${ticks.map((t) => `<line x1="${L - 5}" x2="${L}" y1="${y(t)}" y2="${y(t)}" stroke="#000"/><text x="${L - 9}" y="${y(t) + 4.5}" text-anchor="end" font-size="13" ${font}>${num(t, 0)}</text>`).join("")}
    <text transform="translate(16 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle" font-size="14" ${font}>ΔE (kcal/mol)</text>
    <line x1="${L}" x2="${W - 8}" y1="${H - B}" y2="${H - B}" stroke="#000"/>
    ${xTicks.map((v) => `<line x1="${x(v)}" x2="${x(v)}" y1="${H - B}" y2="${H - B + 5}" stroke="#000"/><text x="${x(v)}" y="${H - B + 19}" text-anchor="middle" font-size="13" ${font}>${v}${scan ? "°" : ""}</text>`).join("")}
    <text x="${(x(xs[0]) + x(xs[n - 1])) / 2}" y="${H - 8}" text-anchor="middle" font-size="14" ${font}>${esc(manifest.coordinate.label)}</text>
    <text x="${L + 8}" y="${T - 22}" font-size="12" ${font}>${esc(manifest.level.split(",")[0])}, ${n} points</text>
    <path d="${e.map((v, i) => `${i ? "L" : "M"}${x(xs[i]).toFixed(1)},${y(v).toFixed(1)}`).join("")}" fill="none" stroke="#000" stroke-width="1"/>
    ${e.map((v, i) => `<circle cx="${x(xs[i]).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${scan ? 2.6 : 1.3}"/>`).join("")}
    ${ts.map((t) => `<path d="M${x(t.d)},${y(t.kcal) - 6} l6,6 l-6,6 l-6,-6z" fill="#fff" stroke="#000" stroke-width="1.5"/>`).join("")}
    ${minima.map((m) => `<circle cx="${x(m.dihedral)}" cy="${y(m.kcal)}" r="5.5" fill="none" stroke="#000" stroke-width="1.5"/>`).join("")}
    ${manifest.points.map(label).join("")}</svg>`;
}
