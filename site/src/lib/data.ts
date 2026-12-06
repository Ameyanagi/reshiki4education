// The pipeline's output (public/data, described in public/data/README.md), read at build time.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type Geometry = "reactant" | "ts" | "product";
export interface Drawing { svg?: string; png?: string; rsk?: string; caption?: string }
export interface Motion { mp4?: string; gif?: string; poster?: string; png?: string; caption?: string }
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
    animation?: Motion | null;
    ibo?: { animation?: Motion; pictures?: Drawing[]; arrows?: Drawing; note?: string };
  };
  files?: string[];
}

const root = join(process.cwd(), "public/data"); // the build runs from the project folder

export const reactions: Manifest[] = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => JSON.parse(readFileSync(join(root, entry.name, "manifest.json"), "utf8")) as Manifest)
  .sort((a, b) => a.order - b.order);

// Reaction energy and reverse barrier, to the lowest form of the product found.
export const reactionKcal = (m: Manifest) => m.product_lowest?.kcal ?? m.energies_kcal.product;
export const reverseKcal = (m: Manifest) => m.energies_kcal.ts - reactionKcal(m);

// Canonical orbitals followed along the path (the pipeline's path-orbitals JSON), for the figure of
// their energies. Only what the figure reads is typed.
export interface PathOrbitals {
  frames: number[];
  tracks: { label: string; caption: string; anchor?: number | null; energies_ev: number[] }[];
}
export const pathOrbitals = (m: Manifest): PathOrbitals | null =>
  m.path_orbitals ? JSON.parse(readFileSync(join(root, m.id, m.path_orbitals), "utf8")) : null;
