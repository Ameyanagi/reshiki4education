// The pipeline's output (public/data, described in public/data/README.md), read at build time.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type Geometry = "reactant" | "ts" | "product";
export interface Drawing { svg?: string; png?: string; rsk?: string; caption?: string; aspect?: number }
export interface KeyOrbital { geometry: Geometry; orbital: string; caption: string }
export interface Manifest {
  id: string;
  title: string;
  order: number;
  chapter: number;
  chapter_title?: string;
  section: string;
  section_title: string;
  openstax: string;
  also?: { section: string; title: string; openstax: string }[];
  summary: string;
  look_for?: string[];
  gas_phase_note: string | null;
  key_orbitals?: KeyOrbital[];
  level: string;
  energies_kcal: Record<Geometry, number>;
  barrier_kcal: { forward: number; reverse: number };
  imaginary_cm1: number;
  irc_kcal: number[];
  reshiki_version: string;
  engine: string;
  commands?: string[];
  mechanism: Drawing | null;
  rsk_of?: Record<string, string>;
  names?: { reactant?: string[]; product?: string[] };
  // A lower form of the product than the one the path ends at; the reaction energy uses it.
  product_lowest?: { kcal: number; xyz: string; name?: string; path_end_name?: string; source: string };
  path_orbitals?: string;
  ibo_path?: string;
  figures?: {
    profile?: Drawing;
    irc_profile?: Drawing;
    mo?: Partial<Record<Geometry, Drawing>> & { status?: string };
    orbitals?: (Drawing & { geometry: Geometry; orbital: string })[];
    ibo?: { pictures?: Drawing[] };
  };
  files?: string[];
}

// Fields every page's manifest has: reactions, molecules and conformations.
interface Page {
  id: string;
  title: string;
  order: number;
  chapter: number;
  chapter_title?: string;
  section: string;
  section_title: string;
  openstax: string;
  also?: { section: string; title: string; openstax: string }[];
  summary: string;
  look_for?: string[];
  level: string;
  reshiki_version: string;
  engine: string;
  commands?: string[];
  files?: string[];
  rsk_of?: Record<string, string>; // each XYZ's ReShiki file: its drawing with the structure as a 3D model
}

// One molecule at its g-xTB minimum (pipeline/molecules.py).
export interface MoleculeManifest extends Page {
  kind: "molecule";
  energy_hartree: number;
  dipole_debye: number;
  dipole_book?: number;
  charge?: number; // an ion's charge
  unpaired?: number; // a radical's unpaired electrons: the orbitals are then the α-spin set
  charges: number[];
  show_charges?: number[];
  featured?: string; // the orbital the home page shows; the HOMO when absent
  lowest_frequency_cm1: number;
  homo_lumo_gap_ev: number;
  geometry: { name: string; atoms: number[]; value: number; unit: string; book?: number }[];
  key_orbitals: { orbital: string; index: number; caption: string; energy_ev: number; degenerate: number; pi?: boolean; nodes?: number }[];
  pi_character: number[] | null;
  view: number[];
  orbitals: string;
  figures: { orbitals: (Drawing & { orbital: string })[]; structure?: Drawing; mo?: Drawing };
}

// A conformational change: a relaxed dihedral scan, or transition-state paths joined (pipeline/molecules.py).
export interface ConformationManifest extends Page {
  kind: "conformation";
  coordinate: { label: string; unit: string; atoms?: number[]; names?: string[] };
  x: number[];
  kcal: number[];
  frames: string;
  minima: Record<string, { name: string; kcal: number; xyz: string; lowest_frequency_cm1: number; dihedral?: number }>;
  // For a scan, `angles` are the two bond angles of the four held atoms, and `scan` the nearest held structure.
  transition_states: { name: string; kcal: number; xyz: string; imaginary_cm1: number; dihedral?: number; angles?: number[];
    scan?: { frame: number; kcal: number; angles: number[] } }[];
  points: { name: string; frame: number; kcal: number }[];
  book: { label: string; kj: number; kcal: number; compare: string }[];
  views: { side: number[]; newman?: number[] };
  figures?: { profile?: Drawing };
}

// A card of a page's Files band: a preview (an image, or a curve's SVG path in a 120 × 80 box) and its links.
export interface Card { image?: string; curve?: string; title: string; text: string; links: [file: string, label: string][] }

const root = join(process.cwd(), "public/data"); // the build runs from the project folder

const all = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "manifest.json"))) // a page has a manifest
  .map((entry) => JSON.parse(readFileSync(join(root, entry.name, "manifest.json"), "utf8")) as Manifest | MoleculeManifest | ConformationManifest)
  .sort((a, b) => a.order - b.order);

export const reactions = all.filter((m): m is Manifest => !("kind" in m));
export const molecules = all.filter((m): m is MoleculeManifest => "kind" in m && m.kind === "molecule");
export const conformations = all.filter((m): m is ConformationManifest => "kind" in m && m.kind === "conformation");
export type AnyManifest = (typeof all)[number];
// Where a page lives: /reactions/<id>/, /molecules/<id>/ or /conformations/<id>/.
export const pageUrl = (m: AnyManifest) => `/${"kind" in m ? `${m.kind}s` : "reactions"}/${m.id}/`;

// Report the lowest product found for ΔE. The reverse barrier uses the endpoint connected to the TS.
export const reactionKcal = (m: Manifest) => m.product_lowest?.kcal ?? m.energies_kcal.product;
export const reverseKcal = (m: Manifest) => m.barrier_kcal.reverse;

// Canonical orbitals followed along the path (the pipeline's path-orbitals JSON), for the figure of
// their energies. Only what the figure reads is typed.
export interface PathOrbitals {
  frames: number[];
  tracks: { label: string; caption: string; anchor?: number | null; energies_ev: number[] }[];
}
export const pathOrbitals = (m: Manifest): PathOrbitals | null =>
  m.path_orbitals ? JSON.parse(readFileSync(join(root, m.id, m.path_orbitals), "utf8")) : null;

// A scheme from the book's worked examples and problems (pipeline/examples.py): ReShiki's drawing from SMILES.
type Species = string | { smiles: string; label?: string };
export interface Example {
  id: string;
  chapter: number;
  section: string;
  section_title: string;
  openstax: string;
  source: string;
  title: string;
  reactants: Species[];
  products: Species[];
  conditions?: string;
  note: string;
  svg: string;
  rsk: string;
  aspect: number;
}
const examplesFile = join(root, "examples", "examples.json");
export const examples: Example[] = existsSync(examplesFile) ? JSON.parse(readFileSync(examplesFile, "utf8")) : [];

// Every molecule of the schemes, calculated (pipeline/species.py): public/data/species/<key>/ and species.json.
export interface Molecule {
  smiles: string;
  input_smiles: string;
  fragment: boolean; // a salt, calculated without its counter-ion
  formula: string;
  charge: number;
  atoms: number;
  level: string;
  energy_hartree: number;
  dipole_debye: number | null;
  homo_ev: number;
  lumo_ev: number | null;
  gap_ev: number | null;
  view: number[];
  commands: string[];
  name?: string | null;
}
export interface SchemeCalc { reactants: string[]; products: string[]; reaction_kcal?: number }
const speciesFile = join(root, "species", "species.json");
const speciesData: { species: Record<string, Molecule | { input_smiles: string; error: string }>; schemes: Record<string, SchemeCalc> } =
  existsSync(speciesFile) ? JSON.parse(readFileSync(speciesFile, "utf8")) : { species: {}, schemes: {} };
// Only the molecules that were calculated; a failed one has an error instead.
export const species: Record<string, Molecule> = Object.fromEntries(
  Object.entries(speciesData.species).filter((e): e is [string, Molecule] => !("error" in e[1])));
export const schemeCalc = (id: string): SchemeCalc | undefined => speciesData.schemes[id];

// A Files card's links with what goes beside them: before each XYZ, its ReShiki file (the drawing with the structure
// as a 3D model, pipeline/models.py); after each ReShiki file, its ChemDraw copy when ReShiki could write one
// (pipeline/cdxml.py).
export function fileLinks(id: string, links: [file: string, label: string][], rskOf: Record<string, string> = {}): [string, string][] {
  return links.flatMap(([file, label]): [string, string][] => {
    const rsk = file.endsWith(".xyz") ? rskOf[file] : file.endsWith(".rsk") ? file : undefined;
    const cdxml = rsk?.replace(/\.rsk$/, ".cdxml");
    return [
      ...(file.endsWith(".xyz") && rsk ? [[rsk, "ReShiki file"] as [string, string]] : []),
      [file, label],
      ...(cdxml && existsSync(join(root, id, cdxml)) ? [[cdxml, "CDXML (not fully supported)"] as [string, string]] : []),
    ];
  });
}

// The book's arguments from energy, calculated (pipeline/lessons.py): public/data/lessons/<id>/lesson.json, and
// each molecule at public/data/lessons/species/<key>/ with its numbers in molecule.json.
export interface LessonLevel { label: string; molecules: string[]; keys: string[]; kcal: number | null; g?: number | null }
export interface LessonPath { name: string; note?: string; levels: LessonLevel[]; profile: string | null }
export interface Lesson {
  id: string;
  title: string;
  chapter: number;
  section: string;
  section_title: string;
  openstax: string;
  order: number;
  question: string;
  book?: string;
  answer?: string;
  takeaway?: string; // one line: what decides it
  predict?: string; // a prompt answered by tapping a path before the numbers show
  winner?: string; // the path the book says wins
  check?: { question: string; answer: string }; // a transfer question, shown collapsed
  limits?: string; // what this comparison leaves out, beyond the method's general limits
  stages?: string[]; // column names of a multi-step figure
  energies?: boolean; // false: a geometry and orbital comparison, with no energy figure or table
  metric?: "g" | "kcal"; // the energy Figure 1 opens on (default ΔG; "kcal" for ΔE, e.g. strain)
  schemes?: string[];
  zero?: "each"; // each path measured from its own first level, not all from the first path's
  level: string;
  molecules: Record<string, string>; // name in the spec → molecule key
  labels?: Record<string, string>; // name in the spec → the short name students see
  failed: string[];
  paths: LessonPath[];
  orbitals?: { molecule: string; orbital: string; caption: string }[];
  reshiki_version: string;
}
const lessonsDir = join(root, "lessons");
const lessonIndex: { id: string }[] = existsSync(join(lessonsDir, "index.json")) ? JSON.parse(readFileSync(join(lessonsDir, "index.json"), "utf8")) : [];
export const lessons: Lesson[] = lessonIndex
  .map((l) => JSON.parse(readFileSync(join(lessonsDir, l.id, "lesson.json"), "utf8")) as Lesson)
  .sort((a, b) => a.chapter - b.chapter || a.order - b.order);
export const lessonMolecule = (key: string): Molecule & { unpaired?: number; gibbs_correction_hartree?: number; imaginary?: number; lowest_cm1?: number | null } =>
  JSON.parse(readFileSync(join(lessonsDir, "species", key, "molecule.json"), "utf8"));
