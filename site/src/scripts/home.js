// The list page: scheme sizes, and one real orbital drawn live beside the title.
import { orbitalIndex } from "./orbitals.js";
import { orbitalMesh } from "./orbital-client.js";
import { chemTitle, dataUrl, esc } from "./chem.js";
import { onThemeChange, reducedMotion, sizeDrawing } from "./dom.js";
import { createStage } from "./stage.js";

// Schemes keep one scale, so bond lengths match from row to row.
for (const el of document.querySelectorAll(".row-scheme")) sizeDrawing(el, 1.5);

async function feature(id) {
  const json = async (name) => (await fetch(dataUrl(id, name))).json();
  const [manifest, orb] = await Promise.all([json("manifest.json"), json("orbitals-ts.json")]);
  const key = manifest.key_orbitals.find((k) => k.geometry === "ts");
  const viewer = document.getElementById("heroViewer");
  document.getElementById("heroFigure").hidden = false;
  document.getElementById("heroCaption").innerHTML = `<b>${esc(key.caption)}</b>
    <span>${esc(key.orbital)} of the transition state, <a href="/reactions/${encodeURIComponent(id)}/">${chemTitle(manifest.title)}</a></span>`;
  const stage = createStage(viewer);
  stage.setAtoms(orb.atoms, manifest.changing_bonds);
  stage.fit(orb.atoms, manifest.reacting_atoms);
  stage.render();
  onThemeChange(() => { stage.retheme(); stage.render(); });
  document.getElementById("touchToggle").addEventListener("click", (e) => {
    const on = e.currentTarget.getAttribute("aria-pressed") !== "true";
    e.currentTarget.setAttribute("aria-pressed", String(on));
    viewer.classList.toggle("touch-on", on);
  });
  stage.setSurface(await orbitalMesh({ url: dataUrl(id, "orbitals-ts.json"), orbital: orbitalIndex(key.orbital, orb.homo), iso: 0.04 }, { urgent: true }));
  stage.render();
  if (!reducedMotion()) stage.spin(0.25);
}

const id = document.getElementById("home").dataset.feature;
if (id) feature(id).catch(() => {}); // the list works without the 3D figure
