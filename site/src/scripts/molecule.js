// The interactive parts of a molecule page (src/pages/molecules/[id].astro): the figure menus, the zip, and the
// 3D view of the structure's canonical orbitals (orbital-explorer.js).
import { dataUrl } from "./chem.js";
import { reducedMotion } from "./dom.js";
import { figures } from "./figures.js";
import { orbitalExplorer } from "./orbital-explorer.js";

const root = document.getElementById("page");
const id = root.dataset.id;
const file = (name) => dataUrl(id, name);
const json = async (name) => {
  const r = await fetch(file(name));
  if (!r.ok) throw new Error(`${name} did not load (HTTP ${r.status})`);
  return r.json();
};

figures(root, (name) => (name === "orbital-energies" ? [{ label: "Orbitals (JSON)", href: file(root.dataset.orbitals), download: root.dataset.orbitals }] : []));

async function explorer(section) {
  const [manifest, orb] = await Promise.all([json("manifest.json"), json(root.dataset.orbitals)]);
  const keys = manifest.key_orbitals;
  const explore = orbitalExplorer(section);
  const show = (start) => explore.show({ url: file(root.dataset.orbitals), orb, keys, pi: manifest.pi_character, view: manifest.view }, start);
  show(keys.find((k) => k.orbital === "HOMO")?.index ?? keys[0].index);
  // "Turn it in 3D" under a picture: show that orbital here, on its own.
  root.querySelectorAll("[data-show3d]").forEach((b) => {
    b.hidden = false;
    b.addEventListener("click", () => {
      show(Number(b.dataset.show3d));
      section.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    });
  });
}

const section = document.getElementById("explore");
explorer(section).catch((err) => {
  section.querySelector(".explorer-grid").replaceWith(`The 3D view did not load (${err.message}). Reload the page; if it keeps failing, report it on GitHub.`);
});
