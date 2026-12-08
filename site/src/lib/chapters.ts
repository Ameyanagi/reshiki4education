// Everything the site has for each chapter of the book, by section: the calculated pages (reactions,
// molecules, conformations, comparisons, lessons) and the schemes from the book's problems.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { conformations, examples, lessons, molecules, reactions, type AnyManifest } from "./data";
import comparisonList from "./comparisons.json";
import sectionList from "./sections.json";
import { CHAPTERS } from "../scripts/chem.js";

export const SECTIONS: Record<string, { title: string; openstax: string }> = sectionList;
export const BOOK = "https://openstax.org/books/organic-chemistry/pages/";

// A comparison page's row: its two routes' highest points, read from its data.
const sn = JSON.parse(readFileSync(join(process.cwd(), "public/data/sn1-sn2/comparison.json"), "utf8"));
export const comparisons = comparisonList.map((c) => ({ ...c, kind: "comparison" as const, order: 0,
  sn2: sn.groups.methyl.sn2.ts as number, sn1: sn.groups["tert-butyl"].sn1.ions as number, level: sn.level as string }));
// A lesson's row: the book's argument from energy, calculated (src/pages/lessons/[id].astro).
const lessonRows = lessons.map((l) => ({ ...l, kind: "lesson" as const, link: `/lessons/${l.id}/` }));
export type Listed = AnyManifest | (typeof comparisons)[number] | (typeof lessonRows)[number];

const bySection = (a: { section: string }, b: { section: string }) => parseFloat(a.section.split(".")[1]) - parseFloat(b.section.split(".")[1]);
const pages: Listed[] = [...reactions, ...molecules, ...conformations, ...comparisons, ...lessonRows];

export const chapters = [...new Set([...pages, ...examples].map((r) => r.chapter))].sort((a, b) => a - b).map((chapter) => {
  const listed = pages.filter((p) => p.chapter === chapter).sort((a, b) => bySection(a, b) || a.order - b.order);
  const schemes = examples.filter((e) => e.chapter === chapter);
  const sections = [...new Set([...listed, ...schemes].map((r) => r.section))]
    .sort((a, b) => bySection({ section: a }, { section: b }))
    .map((section) => ({ section, ...SECTIONS[section], pages: listed.filter((p) => p.section === section), examples: schemes.filter((e) => e.section === section) }));
  return { chapter, title: CHAPTERS[chapter] as string, pages: listed, examples: schemes, sections };
});
export type Chapter = (typeof chapters)[number];
