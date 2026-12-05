// Shared by the pages (at build time) and their scripts: text helpers, names and small drawings.
// Nothing here touches the document.
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Escaped title with the N of SN1/SN2 set as a subscript, as the book prints it.
export const chemTitle = (s) => esc(s).replace(/\bSN([12])\b/g, "S<sub>N</sub>$1");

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
