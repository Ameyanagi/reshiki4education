import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { readFileSync } from "node:fs";

// The sidebar lists the built reactions by chapter, from the pipeline's index.
const index = JSON.parse(readFileSync(new URL("./public/data/index.json", import.meta.url), "utf8"));
// Pages that compare reactions, listed with their chapter's reactions.
const comparisons = [{ chapter: 11, section: "11.4", label: "SN1 and SN2 compared: energy", link: "/compare/sn1-sn2/" }];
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
        { label: "All reactions", link: "/" },
        ...chapters.map((chapter) => ({
          label: `Chapter ${chapter}`,
          items: [...index.map((r) => ({ ...r, label: r.title, link: `/reactions/${r.id}/` })), ...comparisons]
            .filter((r) => r.chapter === chapter)
            .sort((a, b) => parseFloat(a.section) - parseFloat(b.section))
            .map(({ label, link }) => ({ label, link })),
        })),
      ],
    }),
  ],
});
