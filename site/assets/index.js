import { orbitalIndex } from "./orbitals.js";
import { orbitalMesh } from "./orbital-client.js";
import { CHAPTERS, chemTitle, esc, num, onThemeChange, reducedMotion } from "./chem.js";
import { createStage } from "./stage.js";

const list = document.getElementById("list");

// Reactant, transition state and product as three levels on one energy scale for the whole list,
// so a taller sketch means a higher barrier.
function sketch(r, lo, hi) {
  const product = r.barrier_kcal.forward - r.barrier_kcal.reverse;
  const y = (e) => 4 + (1 - (e - lo) / (hi - lo)) * 48;
  const [a, b, c] = [y(0), y(r.barrier_kcal.forward), y(product)];
  return `<svg viewBox="0 0 76 56" aria-hidden="true">
    <path d="M16,${a} C27,${a} 27,${b} 32,${b} M44,${b} C49,${b} 49,${c} 60,${c}"/>
    <line x1="2" x2="16" y1="${a}" y2="${a}"/><line x1="32" x2="44" y1="${b}" y2="${b}"/><line x1="60" x2="74" y1="${c}" y2="${c}"/></svg>`;
}

try {
  const reactions = await (await fetch("data/index.json")).json();
  const chapters = [...Map.groupBy(reactions, (r) => r.chapter)].sort(([a], [b]) => a - b);
  const ends = reactions.flatMap((r) => [0, r.barrier_kcal.forward, r.barrier_kcal.forward - r.barrier_kcal.reverse]);
  const lo = Math.min(...ends), hi = Math.max(...ends);
  list.innerHTML = chapters.map(([chapter, items]) => {
    const title = items[0].chapter_title ?? CHAPTERS[chapter];
    return `<section class="chapter" id="chapter-${esc(chapter)}">
      <div class="chapter-head"><h2>Chapter ${esc(chapter)}</h2>${title ? `<p>${esc(title)}</p>` : ""}</div>
      <ul class="reactions">${items
        .sort((a, b) => parseFloat(a.section) - parseFloat(b.section))
        .map((r) => `<li><a class="row" href="reaction.html?id=${encodeURIComponent(r.id)}">
          <span><span class="row-title">${chemTitle(r.title)}</span><span class="row-sub">${esc(r.section)} ${esc(r.section_title)}</span></span>
          <span class="row-scheme plate"><img src="data/${encodeURIComponent(r.id)}/scheme.svg" alt=""></span>
          <span class="row-energy">${sketch(r, lo, hi)}<span><b>${num(r.barrier_kcal.forward)} kcal/mol</b>barrier, ${esc(r.level)}</span></span>
        </a></li>`).join("")}</ul>
    </section>`;
  }).join("");
  // Schemes keep one scale, so bond lengths match from row to row.
  for (const img of list.querySelectorAll(".row-scheme img")) {
    const size = () => { img.style.width = `${Math.round(img.naturalWidth * 1.5)}px`; };
    if (img.complete) size();
    else img.addEventListener("load", size);
  }
  if (chapters.length > 3) {
    const nav = document.getElementById("chapterNav");
    nav.hidden = false;
    nav.innerHTML = `<span>Chapters</span>` + chapters.map(([c]) => `<a href="#chapter-${esc(c)}">${esc(c)}</a>`).join("");
  }
  feature(reactions.at(-1)).catch(() => {}); // the list works without the 3D figure
} catch (err) {
  list.innerHTML = `<p>The reaction list did not load (${esc(err.message)}). Reload the page; if it keeps failing, report it on GitHub.</p>`;
}

// One real orbital from the list, drawn live: the transition-state orbital its page discusses.
async function feature(r) {
  const base = `data/${encodeURIComponent(r.id)}/`;
  const manifest = await (await fetch(base + "manifest.json")).json();
  const key = manifest.key_orbitals.find((k) => k.geometry === "ts");
  const orb = await (await fetch(base + "orbitals-ts.json")).json();
  if (!key || !window.$3Dmol) return;
  document.getElementById("heroFigure").hidden = false;
  document.getElementById("heroCaption").innerHTML = `<b>${esc(key.caption)}</b>
    <span>${esc(key.orbital)} of the transition state, <a href="reaction.html?id=${encodeURIComponent(r.id)}">${chemTitle(r.title)}</a></span>`;
  const stage = createStage(document.getElementById("heroViewer"));
  stage.setAtoms(orb.atoms, manifest.changing_bonds);
  stage.fit(orb.atoms, manifest.reacting_atoms);
  stage.render();
  onThemeChange(() => { stage.retheme(); stage.render(); });
  document.getElementById("touchToggle").addEventListener("click", (e) => {
    const on = e.currentTarget.getAttribute("aria-pressed") !== "true";
    e.currentTarget.setAttribute("aria-pressed", String(on));
    document.getElementById("heroViewer").classList.toggle("touch-on", on);
  });
  const mesh = await orbitalMesh({ url: `${base}orbitals-ts.json`, orbital: orbitalIndex(key.orbital, orb.homo), iso: 0.04 }, { urgent: true });
  stage.setSurface(mesh);
  stage.render();
  if (!reducedMotion()) stage.viewer.spin("y", 0.2);
}
