// The molecule picker of a scheme or lesson page: buttons with data-species pick a molecule, show its details
// ([data-detail]) and its orbitals in the 3D explorer. `file(key, name)` is the URL of one of the molecule's files.
import { orbitalExplorer } from "./orbital-explorer.js";

export function speciesPicker(root, section, file) {
  const buttons = [...root.querySelectorAll("[data-species]")];
  if (!section || !buttons.length) return null;
  const explore = orbitalExplorer(section);
  const loaded = new Map();
  let shown = null;
  const fail = (err) => { section.querySelector("[data-el=status]").textContent = `The 3D view did not load (${err.message}).`; };
  // `orbital`: "HOMO", "LUMO+1", … to tick instead of the HOMO.
  async function pick(key, orbital) {
    shown = key;
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.species === key)));
    root.querySelectorAll("[data-detail]").forEach((d) => { d.hidden = d.dataset.detail !== key; });
    const url = file(key, "orbitals.json");
    if (!loaded.has(key)) loaded.set(key, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`orbitals.json did not load (HTTP ${r.status})`);
      return r.json();
    }));
    const orb = await loaded.get(key);
    if (shown !== key) return;
    // The frontier: the ten highest filled orbitals and the five lowest empty ones.
    const levels = orb.energies_ev.map((_, i) => i).filter((i) => i > orb.homo - 10 && i <= orb.homo + 5).reverse();
    const view = JSON.parse(root.querySelector(`[data-detail="${key}"]`).dataset.view);
    const m = orbital && /^(HOMO|LUMO)([+−-]\d+)?$/.exec(orbital);
    const start = m ? (m[1] === "HOMO" ? orb.homo : orb.homo + 1) + Number((m[2] ?? "0").replace("−", "-")) : undefined;
    explore.show({ url, orb, view, levels }, start);
  }
  buttons.forEach((b) => b.addEventListener("click", () => pick(b.dataset.species).catch(fail)));
  pick(buttons[0].dataset.species).catch(fail);
  return (key, orbital) => pick(key, orbital).catch(fail);
}
