// The 3D view of one structure's canonical orbitals (Explorer.astro, mode "orbitals"): a list of orbitals to tick,
// each drawn in its own panel, the panels turned together. A molecule page shows one structure; a scheme page
// switches between its molecules with show().
import { orbitalLabel } from "./orbitals.js";
import { orbitalMesh } from "./orbital-client.js";
import { esc, letter, num } from "./chem.js";
import { onThemeChange } from "./dom.js";
import { bindLook, createPanels, createStage, createView } from "./stage.js";

// Orbitals shown at once, each in its own panel: browsers allow only so many 3D views on a page.
const MAX_SHOWN = 6;
const NOTE = "Tap orbitals to add or remove them; each gets its own panel, and the panels turn together.";

export function orbitalExplorer(section) {
  const el = (name) => section.querySelector(`[data-el="${name}"]`);
  el("grid").hidden = false;
  const view = createView();
  const stage = createStage(el("viewer"), view); // the structure alone, when no orbital is ticked
  const panels = createPanels(el("iboGrid"), el("viewer"), view);
  bindLook(section, view);
  // What show() was last given: url, orb (the orbitals JSON), keys (pictured orbitals, lettered), pi, view, levels,
  // notes (index → caption, for orbitals not pictured).
  let mol = null, picked = new Set(), iso = 0.04, wanted = null, local = null;

  const key = (i) => mol.keys.findIndex((k) => k.index === i);
  const kind = (i) => (mol.pi ? (mol.pi[i] >= 0.8 ? "π" : "σ") : "");
  // A radical's highest orbital holds one electron (its α spin is shown): the SOMO.
  const single = (i) => i <= mol.orb.homo && i > mol.orb.homo - mol.orb.unpaired;
  const label = (i) => (mol.orb.unpaired === 1 && single(i) ? "SOMO" : orbitalLabel(i, mol.orb.homo));
  const filled = (i) => (single(i) ? "singly occupied (α)" : i <= mol.orb.homo ? (mol.orb.unpaired ? "occupied (α)" : "filled") : "empty");
  const caption = (i) => (key(i) >= 0 ? mol.keys[key(i)].caption : mol.notes?.[i] ?? "");
  const name = (i) => `<b>${label(i)}</b>${key(i) >= 0 ? ` (${letter(key(i))})` : ""}`;
  const note = () => NOTE + (mol.keys.length ? " Lettered ones are pictured above." : "");
  const meta = (i) => `${num(mol.orb.energies_ev[i], 2)} eV, ${filled(i)}${kind(i) ? `, ${kind(i)}` : ""}`;

  async function render() {
    const { orb, url } = mol;
    const list = [...picked].sort((a, b) => b - a); // highest first, as in the list
    const jobs = list.map((orbital) => ({ url, orbital, iso }));
    const items = list.map((i) => ({ key: `${url}#${i}`, label: `${label(i)} <span>${num(orb.energies_ev[i], 2)} eV</span>` }));
    if (local !== null) {
      jobs.push({ url, ibo: local, iso });
      items.push({ key: `${url}#ibo${local}`, label: `IBO ${local + 1} · ${esc(orb.ibos.labels[local])}` });
    }
    const stages = panels(items);
    stages.forEach((s) => { s.setAtoms(orb.atoms); s.render(); });
    el("readout").innerHTML = list.length === 1
      ? `<p class="ro-name">${name(list[0])}</p><p class="ro-meta">${meta(list[0])}</p>
        ${caption(list[0]) ? `<p class="ro-caption">${esc(caption(list[0]))}</p>` : ""}`
      : list.length
        ? list.map((i) => `<p class="ro-caption">${name(i)}: ${meta(i)}${caption(i) ? `. ${esc(caption(i))}` : ""}</p>`).join("")
        : `<p class="ro-name"><b>Structure only</b></p><p class="ro-meta">Pick an orbital to draw it.</p>`;
    el("tracks").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(picked.has(Number(b.dataset.orbital)))));
    el("local").querySelectorAll("[data-local]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.local) === local)));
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
  // A single occupied MO can be compared side by side with any of its localized components.
  function contributions() {
    local = null;
    const { ibos, ibo_warning, reshiki_version, unpaired } = mol.orb;
    const target = el("local");
    const [i] = picked;
    target.hidden = picked.size !== 1 || (!ibos && !ibo_warning);
    if (target.hidden) return;
    const row = ibos?.weights[i];
    if (!row) {
      target.textContent = ibo_warning ? `Localized orbitals unavailable. ${ibo_warning}.`
        : "Only occupied orbitals have IBO contributions. Pick an occupied orbital to see them.";
      return;
    }
    const ranked = row.shares.map((weight, j) => ({ weight, j })).sort((a, b) => b.weight - a.weight);
    const visible = ranked.filter(({ weight }) => weight >= 0.01);
    const rest = 1 - visible.reduce((total, r) => total + r.weight, 0);
    target.innerHTML = `<h3>Localized orbitals in ${unpaired ? "α " : ""}${label(i)}</h3>
      <p>Choose a bond or lone pair to see it beside the MO. Bars show squared overlaps with ReShiki’s IBO-style orbitals.</p>
      ${row.partners.length ? `<p>This level is degenerate with ${row.partners.map((k) => label(k)).join(", ")}. Rotating the orbitals within this set changes the individual shares.</p>` : ""}
      <div class="local-shares">${visible.map(({ weight, j }) => `<button type="button" data-local="${j}" aria-pressed="false">
        <span>${j + 1} · ${esc(ibos.labels[j])}</span><span class="local-bar"><i style="width:${100 * weight}%"></i></span>
        <span>${(100 * weight).toFixed(1)}%</span></button>`).join("")}</div>
      <p>${rest >= 0.0005 ? `Smaller shares (each below 1%) total ${(100 * rest).toFixed(1)}%. ` : ""}ReShiki ${esc(reshiki_version)} · atom numbers follow the XYZ file.</p>`;
  }
  el("local").addEventListener("click", (event) => {
    const button = event.target.closest("[data-local]");
    if (!button) return;
    const j = Number(button.dataset.local);
    local = local === j ? null : j;
    render();
  });

  function toggle(i) {
    if (picked.has(i)) picked.delete(i);
    else if (picked.size < MAX_SHOWN) picked.add(i);
    else { el("chartNote").textContent = `Up to ${MAX_SHOWN} orbitals at once: untick one first.`; return; }
    contributions();
    el("chartNote").textContent = note();
    render();
  }

  el("iso").addEventListener("input", (e) => {
    iso = Number(e.target.value);
    el("isoValue").textContent = iso.toFixed(3);
    render();
  });
  el("resetView").addEventListener("click", () => { stage.orient(mol.orb.atoms, mol.view); view.stages.forEach((s) => s.render()); });
  onThemeChange(() => view.stages.forEach((s) => { s.retheme(); s.render(); }));

  return {
    // Show a structure and its orbitals, with `start` ticked (the HOMO when absent). `levels`: the orbitals listed,
    // highest first (default: every filled one and the empty ones up to the highest pictured).
    show(next, start) {
      mol = { keys: [], pi: null, ...next };
      const { orb, keys } = mol;
      stage.setAtoms(orb.atoms);
      stage.orient(orb.atoms, mol.view);
      const top = Math.max(orb.homo + 1, ...keys.map((k) => k.index));
      const levels = mol.levels ?? orb.energies_ev.slice(0, top + 1).map((_, i) => i).reverse();
      el("tracks").innerHTML = levels.map((i) => `<button type="button" data-orbital="${i}" aria-pressed="false">
        <span class="lvl">${num(orb.energies_ev[i], 2)} eV</span>
        <span><b>${key(i) >= 0 ? `<i>${letter(key(i))}</i> ` : ""}${label(i)}</b>
        <span>${[kind(i), filled(i), esc(caption(i))].filter(Boolean).join(" · ")}</span></span></button>`).join("");
      el("tracks").hidden = false;
      el("tracks").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => toggle(Number(b.dataset.orbital))));
      picked = new Set([start ?? orb.homo]);
      contributions();
      el("chartNote").textContent = note();
      render();
    },
  };
}
