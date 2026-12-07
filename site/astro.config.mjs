import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { readFileSync } from "node:fs";

// The sidebar lists the built pages by chapter, from the pipeline's index: reactions, and molecules and
// conformations (entries with a `kind`).
const index = JSON.parse(readFileSync(new URL("./public/data/index.json", import.meta.url), "utf8"));
// Pages that compare reactions, listed with their chapter's reactions.
const comparisons = JSON.parse(readFileSync(new URL("./src/lib/comparisons.json", import.meta.url), "utf8"))
  .map((c) => ({ ...c, label: c.title }));
const chapters = [...new Set([...index, ...comparisons].map((r) => r.chapter))].sort((a, b) => a - b);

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
        { label: "All pages", link: "/" },
        ...chapters.map((chapter) => ({
          label: `Chapter ${chapter}`,
          items: [...index.map((r) => ({ ...r, label: r.title, link: `/${r.kind ? `${r.kind}s` : "reactions"}/${r.id}/` })), ...comparisons]
            .filter((r) => r.chapter === chapter)
            .sort((a, b) => parseFloat(a.section) - parseFloat(b.section))
            .map(({ label, link }) => ({ label, link })),
        })),
      ],
    }),
  ],
});
