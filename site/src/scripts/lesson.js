// A lesson page (src/pages/lessons/[id].astro): figure menus, the zip, the molecule picker with its 3D orbitals,
// and the links into it: a level of the comparison figure picks its first molecule, a key orbital its molecule
// and orbital.
import { dataUrl } from "./chem.js";
import { figures } from "./figures.js";
import { speciesPicker } from "./species-picker.js";

const root = document.getElementById("page");
figures(root);
const section = document.getElementById("explore");
const pick = speciesPicker(root, section, (key, name) => dataUrl("lessons", `species/${key}/${name}`));
const go = (key, orbital) => {
  pick?.(key, orbital);
  document.getElementById("molTitle")?.scrollIntoView({ behavior: "smooth", block: "start" });
};
for (const el of root.querySelectorAll("[data-pick]")) {
  const open = () => go(el.dataset.pick, el.dataset.orbital);
  el.addEventListener("click", open);
  el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); open(); } });
}
