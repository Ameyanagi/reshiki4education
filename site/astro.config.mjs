import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { existsSync, readFileSync } from "node:fs";

// The sidebar lists the built pages by chapter, from the pipeline's index: reactions, and molecules and
// conformations (entries with a `kind`). Each chapter opens with its chapter page.
const index = JSON.parse(readFileSync(new URL("./public/data/index.json", import.meta.url), "utf8"));
// Pages that compare reactions, listed with their chapter's reactions.
const comparisons = JSON.parse(readFileSync(new URL("./src/lib/comparisons.json", import.meta.url), "utf8"))
  .map((c) => ({ ...c, label: c.title }));
// Schemes from the book's problems (pipeline/examples.py) give a chapter a page of its own too.
const examplesFile = new URL("./public/data/examples/examples.json", import.meta.url);
const examples = existsSync(examplesFile) ? JSON.parse(readFileSync(examplesFile, "utf8")) : [];
const lessons = JSON.parse(readFileSync(new URL("./public/data/lessons/index.json", import.meta.url), "utf8"))
  .map((l) => ({ ...l, label: l.title, link: `/lessons/${l.id}/` }));
const chapters = [...new Set([...index, ...comparisons, ...lessons, ...examples].map((r) => r.chapter))].sort((a, b) => a - b);

export default defineConfig({
  output: "static",
  site: "https://education.reshiki.com",
  base: "/",
  // Files under /data and /vendor are fetched by URL, not bundled: this stamp versions those URLs
  // so a deploy never mixes old cached data with new scripts.
  vite: { define: { __BUILD__: JSON.stringify(Date.now().toString(36)) } },
  integrations: [
    starlight({
      title: "Reaction Orbitals",
      description: "Mechanisms, transition states, reaction paths and orbitals for the reactions in OpenStax Organic Chemistry (McMurry), calculated and drawn with ReShiki.",
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "Source on GitHub", href: "https://github.com/Ameyanagi/reshiki4education" }],
      customCss: ["./src/styles/custom.css", "./src/styles/site.css"],
      components: {
        Header: "./src/components/Header.astro",
        Footer: "./src/components/Footer.astro",
        PageTitle: "./src/components/PageTitle.astro",
      },
      sidebar: [
        { label: "All chapters", link: "/" },
        ...chapters.map((chapter) => ({
          label: `Chapter ${chapter}`,
          collapsed: true,
          items: [
            { label: "The whole chapter", link: `/chapters/${chapter}/` },
            ...[...index.map((r) => ({ ...r, label: r.title, link: `/${r.kind ? `${r.kind}s` : "reactions"}/${r.id}/` })), ...comparisons, ...lessons]
              .filter((r) => r.chapter === chapter)
              .sort((a, b) => Number(a.section.split(".")[1]) - Number(b.section.split(".")[1]))
              .map(({ label, link }) => ({ label, link })),
          ],
        })),
      ],
    }),
  ],
});
