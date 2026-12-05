// Shared by the list and the reaction pages: text helpers and ReShiki drawings.
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Escaped title with the N of SN1/SN2 set as a subscript, as the book prints it.
export const chemTitle = (s) => esc(s).replace(/\bSN([12])\b/g, "S<sub>N</sub>$1");

// Number with a true minus sign; `plus` adds an explicit + to positive values.
export const num = (v, digits = 1, plus = false) => {
  const s = Math.abs(v).toFixed(digits);
  return (v < 0 && Number(s) !== 0 ? "−" : plus && Number(s) !== 0 ? "+" : "") + s;
};

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const dark = matchMedia("(prefers-color-scheme: dark)");
export const theme = () => (dark.matches ? "dark" : "light");
export const onThemeChange = (fn) => dark.addEventListener("change", fn);

// Chapter titles of OpenStax Organic Chemistry: A Tenth Edition, used when the data gives none.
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

// ReShiki drawings are shown at one common enlargement of their own size, so bond lengths
// and label sizes agree from figure to figure.
const DRAWING_SCALE = 2.2;
let embed;
const live = [];
onThemeChange(() => live.forEach((h) => h.setTheme(theme())));

// A drawing inside a frame (with its menu button) sizes the frame.
const sized = (element) => element.closest(".drawing-frame") ?? element;

// Show ReShiki's exported SVG (or PNG) in `element`. It stays on a light plate in dark mode.
export function showDrawing(element, src, alt, scale = DRAWING_SCALE) {
  const img = new Image();
  img.alt = alt;
  img.decoding = "async";
  img.addEventListener("load", () => {
    if (img.isConnected) sized(element).style.maxWidth = `${Math.round(img.naturalWidth * scale)}px`;
  });
  img.src = src;
  element.classList.add("plate");
  element.replaceChildren(img);
}

// Replace the exported image with ReShiki's live, zoomable rendering of the .rsk file.
// This downloads ReShiki's web renderer (several MB), so call it only when the reader asks.
export async function zoomDrawing(element, rskUrl, alt, scale = DRAWING_SCALE) {
  embed ??= import("./reshiki/embed.js");
  const { mountRsk } = await embed;
  live.push(await mountRsk(element, rskUrl, { theme: theme(), label: alt }));
  element.classList.remove("plate");
  const width = element.querySelector("svg")?.viewBox.baseVal.width;
  if (width) sized(element).style.maxWidth = `${Math.round(width * scale)}px`;
}
