// The interactive parts of a molecule page (src/pages/molecules/[id].astro): the figure menus, the zip, and the
// 3D view of one structure's canonical orbitals, several side by side and turned together, drawn by the same
// stage and orbital workers as the reactions'.
import { orbitalLabel } from "./orbitals.js";
import { orbitalMesh } from "./orbital-client.js";
import { dataUrl, esc, letter, num } from "./chem.js";
import { onThemeChange, reducedMotion } from "./dom.js";
import { bindLook, createPanels, createStage, createView } from "./stage.js";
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

// Orbitals shown at once, each in its own panel: browsers allow only so many 3D views on a page.
const MAX_SHOWN = 6;
const NOTE = "Tap orbitals to add or remove them; each gets its own panel, and the panels turn together. Lettered ones are pictured above.";

async function explorer(section) {
  const el = (name) => section.querySelector(`[data-el="${name}"]`);
  const [manifest, orb] = await Promise.all([json("manifest.json"), json(root.dataset.orbitals)]);
  const keys = manifest.key_orbitals, pi = manifest.pi_character;
  const state = { orbitals: new Set([keys.find((k) => k.orbital === "HOMO")?.index ?? keys[0].index]), iso: 0.04 };
  el("grid").hidden = false;
  const view = createView();
  const stage = createStage(el("viewer"), view); // the structure alone, when no orbital is ticked
  const panels = createPanels(el("iboGrid"), el("viewer"), view);
  stage.setAtoms(orb.atoms);
  stage.orient(orb.atoms, manifest.view);
  bindLook(section, view);

  // The orbitals of the energy figure, highest first, as a level diagram reads.
  const top = Math.max(orb.homo + 1, ...keys.map((k) => k.index));
  const shown = orb.energies_ev.slice(0, top + 1).map((_, i) => i).reverse();
  const key = (i) => keys.findIndex((k) => k.index === i);
  const kind = (i) => (pi ? (pi[i] >= 0.8 ? "π" : "σ") : "");
  const name = (i) => `<b>${orbitalLabel(i, orb.homo)}</b>${key(i) >= 0 ? ` (${letter(key(i))})` : ""}`;
  const meta = (i) => `${num(orb.energies_ev[i], 2)} eV, ${i <= orb.homo ? "filled" : "empty"}${kind(i) ? `, ${kind(i)}` : ""}`;
  el("tracks").innerHTML = shown.map((i) => `<button type="button" data-orbital="${i}" aria-pressed="false">
    <span class="lvl">${num(orb.energies_ev[i], 2)} eV</span>
    <span><b>${key(i) >= 0 ? `<i>${letter(key(i))}</i> ` : ""}${orbitalLabel(i, orb.homo)}</b>
    <span>${[kind(i), i <= orb.homo ? "filled" : "empty", key(i) >= 0 ? esc(keys[key(i)].caption) : ""].filter(Boolean).join(" · ")}</span></span></button>`).join("");
  el("tracks").hidden = false;
  el("tracks").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => toggle(Number(b.dataset.orbital))));

  let wanted = null;
  async function render() {
    // Highest first, as in the list.
    const picked = [...state.orbitals].sort((a, b) => b - a);
    const jobs = picked.map((orbital) => ({ url: file(root.dataset.orbitals), orbital, iso: state.iso }));
    const stages = panels(picked.map((i) => ({ key: i, label: `${orbitalLabel(i, orb.homo)} <span>${num(orb.energies_ev[i], 2)} eV</span>` })));
    stages.forEach((s) => { s.setAtoms(orb.atoms); s.render(); });
    el("readout").innerHTML = picked.length === 1
      ? `<p class="ro-name">${name(picked[0])}</p><p class="ro-meta">${meta(picked[0])}</p>
        ${key(picked[0]) >= 0 ? `<p class="ro-caption">${esc(keys[key(picked[0])].caption)}</p>` : ""}`
      : picked.length
        ? picked.map((i) => `<p class="ro-caption">${name(i)}: ${meta(i)}${key(i) >= 0 ? `. ${esc(keys[key(i)].caption)}` : ""}</p>`).join("")
        : `<p class="ro-name"><b>Structure only</b></p><p class="ro-meta">Pick an orbital to draw it.</p>`;
    el("tracks").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(state.orbitals.has(Number(b.dataset.orbital)))));
    el("isoControl").hidden = !jobs.length;
    wanted = jobs;
    if (!jobs.length) { stage.render(); el("status").textContent = ""; return; }
    el("status").textContent = jobs.length > 1 ? "Drawing the orbitals…" : "Drawing the orbital…";
    try {
      const meshes = await Promise.all(jobs.map((job) => orbitalMesh(job, { urgent: true })));
      if (wanted !== jobs || meshes.includes(null)) return;
      meshes.forEach((mesh, k) => { stages[k].setSurface(mesh); stages[k].render(); });
      el("status").textContent = "";
    } catch (err) {
      if (wanted === jobs) el("status").textContent = `The orbital could not be drawn (${err.message}).`;
    }
  }
  function toggle(i) {
    if (state.orbitals.has(i)) state.orbitals.delete(i);
    else if (state.orbitals.size < MAX_SHOWN) state.orbitals.add(i);
    else { el("chartNote").textContent = `Up to ${MAX_SHOWN} orbitals at once: untick one first.`; return; }
    el("chartNote").textContent = NOTE;
    render();
  }

  el("iso").addEventListener("input", (e) => {
    state.iso = Number(e.target.value);
    el("isoValue").textContent = state.iso.toFixed(3);
    render();
  });
  el("resetView").addEventListener("click", () => { stage.orient(orb.atoms, manifest.view); view.stages.forEach((s) => s.render()); });
  onThemeChange(() => view.stages.forEach((s) => { s.retheme(); s.render(); }));
  el("chartNote").textContent = NOTE;
  // "Turn it in 3D" under a picture: show that orbital here, on its own.
  root.querySelectorAll("[data-show3d]").forEach((b) => {
    b.hidden = false;
    b.addEventListener("click", () => {
      state.orbitals = new Set([Number(b.dataset.show3d)]);
      render();
      section.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    });
  });
  render();
}

const section = document.getElementById("explore");
explorer(section).catch((err) => {
  section.querySelector(".explorer-grid").replaceWith(`The 3D view did not load (${err.message}). Reload the page; if it keeps failing, report it on GitHub.`);
});
