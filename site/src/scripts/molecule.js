// The interactive parts of a molecule page (src/pages/molecules/[id].astro): the figure menus, the zip, and the
// 3D view of one structure's canonical orbitals, drawn by the same stage and orbital workers as the reactions'.
import { orbitalLabel } from "./orbitals.js";
import { orbitalMesh } from "./orbital-client.js";
import { dataUrl, esc, letter, num } from "./chem.js";
import { onThemeChange, reducedMotion } from "./dom.js";
import { bindLook, createStage } from "./stage.js";
import { figures } from "./figures.js";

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
  const el = (name) => section.querySelector(`[data-el="${name}"]`);
  const [manifest, orb] = await Promise.all([json("manifest.json"), json(root.dataset.orbitals)]);
  const keys = manifest.key_orbitals, pi = manifest.pi_character;
  const state = { orbital: keys.find((k) => k.orbital === "HOMO")?.index ?? keys[0].index, iso: 0.04 };
  el("grid").hidden = false;
  const stage = createStage(el("viewer"));
  stage.setAtoms(orb.atoms);
  stage.orient(orb.atoms, manifest.view);
  bindLook(section, stage.view);

  // The orbitals of the energy figure, highest first, as a level diagram reads.
  const top = Math.max(orb.homo + 1, ...keys.map((k) => k.index));
  const shown = orb.energies_ev.slice(0, top + 1).map((_, i) => i).reverse();
  const key = (i) => keys.findIndex((k) => k.index === i);
  const kind = (i) => (pi ? (pi[i] >= 0.8 ? "π" : "σ") : "");
  el("tracks").innerHTML = shown.map((i) => `<button type="button" data-orbital="${i}" aria-pressed="false">
    <span class="lvl">${num(orb.energies_ev[i], 2)} eV</span>
    <span><b>${key(i) >= 0 ? `<i>${letter(key(i))}</i> ` : ""}${orbitalLabel(i, orb.homo)}</b>
    <span>${[kind(i), i <= orb.homo ? "filled" : "empty", key(i) >= 0 ? esc(keys[key(i)].caption) : ""].filter(Boolean).join(" · ")}</span></span></button>`).join("");
  el("tracks").hidden = false;
  el("tracks").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => show(Number(b.dataset.orbital))));

  let wanted = null;
  async function render() {
    const job = { url: file(root.dataset.orbitals), orbital: state.orbital, iso: state.iso };
    const k = key(state.orbital);
    el("readout").innerHTML = `<p class="ro-name"><b>${orbitalLabel(state.orbital, orb.homo)}</b>${k >= 0 ? ` (${letter(k)})` : ""}</p>
      <p class="ro-meta">${num(orb.energies_ev[state.orbital], 2)} eV, ${state.orbital <= orb.homo ? "filled" : "empty"}${kind(state.orbital) ? `, ${kind(state.orbital)}` : ""}</p>
      ${k >= 0 ? `<p class="ro-caption">${esc(keys[k].caption)}</p>` : ""}`;
    el("tracks").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.orbital) === state.orbital)));
    wanted = job;
    el("status").textContent = "Drawing the orbital…";
    try {
      const mesh = await orbitalMesh(job, { urgent: true });
      if (wanted !== job || !mesh) return;
      stage.setSurface(mesh);
      stage.render();
      el("status").textContent = "";
    } catch (err) {
      if (wanted === job) el("status").textContent = `The orbital could not be drawn (${err.message}).`;
    }
  }
  function show(i) {
    state.orbital = i;
    render();
  }

  el("iso").addEventListener("input", (e) => {
    state.iso = Number(e.target.value);
    el("isoValue").textContent = state.iso.toFixed(3);
    render();
  });
  el("resetView").addEventListener("click", () => stage.orient(orb.atoms, manifest.view));
  onThemeChange(() => { stage.retheme(); stage.render(); });
  el("chartNote").textContent = "Pick an orbital; lettered ones are pictured above.";
  // "Turn it in 3D" under a picture: show that orbital here.
  root.querySelectorAll("[data-show3d]").forEach((b) => {
    b.hidden = false;
    b.addEventListener("click", () => {
      show(Number(b.dataset.show3d));
      section.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    });
  });
  render();
}

const section = document.getElementById("explore");
explorer(section).catch((err) => {
  section.querySelector(".explorer-grid").replaceWith(`The 3D view did not load (${err.message}). Reload the page; if it keeps failing, report it on GitHub.`);
});
