// Orbital pictures for the molecule pages, drawn by ReShiki's headless scene as orbital_pictures.ts draws the
// reactions': each key orbital of molecule.toml, seen from the page's view (manifest `view`), one scale per figure.
//
//   RESHIKI_HEADLESS=/path/to/packages/headless/src/index.js bun pipeline/molecule_pictures.ts [molecule-id ...]
//
// Writes site/public/data/<id>/orbital-*.{svg,png} and names them in manifest.json (figures.orbitals).

import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { HARTREE_EV, ISO, draw, molden, save, type Orbitals, type Picture } from "./scene.ts";

interface KeyOrbital { orbital: string; index: number; caption: string }

const DATA = join(import.meta.dir, "..", "site", "public", "data");
const manifestOf = (id: string) => JSON.parse(readFileSync(join(DATA, id, "manifest.json"), "utf8"));
const ids = process.argv.slice(2).length ? process.argv.slice(2)
  : readdirSync(DATA).filter((d) => existsSync(join(DATA, d, "manifest.json")) && manifestOf(d).kind === "molecule");

for (const id of ids) {
  console.log(`== ${id}`);
  const out = join(DATA, id);
  const manifest = manifestOf(id);
  const o = JSON.parse(readFileSync(join(out, manifest.orbitals), "utf8")) as Orbitals;
  const text = molden(o.atoms, o.shells, o.shells.map((s) => s.coef!), o.energies_ev.map((e, i) => ({ energy: e / HARTREE_EV, occ: o.occupations[i], c: o.coefficients[i] })));
  const keys = manifest.key_orbitals as KeyOrbital[];
  const drawn = [];
  for (const key of keys) {
    const label = key.orbital.replace("−", "-");
    // By index: a radical's α-spin orbitals (occupations of 1) read as spin-summed, which leaves HOMO and LUMO undefined.
    drawn.push(await draw(text, [{ orbital: key.index, iso: ISO }], manifest.view, `orbital-${label.toLowerCase().replace(/[^a-z0-9]+/g, "")}`));
  }
  const orbitals: Picture[] = save(out, drawn).map((files, k) => ({ orbital: keys[k].orbital, caption: keys[k].caption, ...files }));
  manifest.figures.orbitals = orbitals;
  const made = orbitals.flatMap((p) => [p.svg, p.png]);
  manifest.files = [...manifest.files.filter((f: string) => !made.includes(f)), ...made];
  writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 1));
  console.log(`  ${orbitals.length} key orbitals`);
}
process.exit(0);
