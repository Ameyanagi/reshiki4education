// A scheme page (src/pages/schemes/[id].astro): figure menus, the zip, and the molecule picker, which shows the
// chosen molecule's details and its orbitals in the 3D view.
import { dataUrl } from "./chem.js";
import { figures } from "./figures.js";
import { orbitalExplorer } from "./orbital-explorer.js";

const root = document.getElementById("page");
figures(root);

const section = document.getElementById("explore");
const buttons = [...root.querySelectorAll("[data-species]")];
if (section && buttons.length) {
  const explore = orbitalExplorer(section);
  const loaded = new Map();
  let shown = null;
  async function pick(key) {
    shown = key;
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.species === key)));
    root.querySelectorAll("[data-detail]").forEach((d) => { d.hidden = d.dataset.detail !== key; });
    const url = dataUrl("species", `${key}/orbitals.json`);
    if (!loaded.has(key)) loaded.set(key, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`orbitals.json did not load (HTTP ${r.status})`);
      return r.json();
    }));
    const orb = await loaded.get(key);
    if (shown !== key) return;
    // The frontier: the ten highest filled orbitals and the five lowest empty ones.
    const levels = orb.energies_ev.map((_, i) => i).filter((i) => i > orb.homo - 10 && i <= orb.homo + 5).reverse();
    const view = JSON.parse(root.querySelector(`[data-detail="${key}"]`).dataset.view);
    explore.show({ url, orb, view, levels });
  }
  const fail = (err) => { section.querySelector("[data-el=status]").textContent = `The 3D view did not load (${err.message}).`; };
  buttons.forEach((b) => b.addEventListener("click", () => pick(b.dataset.species).catch(fail)));
  pick(buttons[0].dataset.species).catch(fail);
}
