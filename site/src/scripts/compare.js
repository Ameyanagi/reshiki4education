// The comparison pages' figures: each ReShiki drawing gets its file menu and live zoom, each chart SVG and PNG.
import { dataUrl } from "./chem.js";
import { sizeDrawing, zoomDrawing } from "./dom.js";
import { figureMenu, saveBlob } from "./figmenu.js";

const id = document.getElementById("compare").dataset.id;
const file = (name) => dataUrl(id, name);
const FORMATS = [["svg", "SVG"], ["png", "PNG"], ["rsk", "ReShiki file (.rsk)"]];

for (const frame of document.querySelectorAll("[data-drawing]")) {
  const files = JSON.parse(frame.dataset.drawing), alt = frame.dataset.alt;
  const scale = Number(frame.dataset.scale) || undefined;
  const el = frame.firstElementChild;
  sizeDrawing(el, scale);
  let zoomed = false;
  figureMenu(frame, () => [
    ...FORMATS.filter(([k]) => files[k]).map(([k, label]) => ({ label, href: file(files[k]), download: files[k] })),
    !zoomed && { label: "Zoom (live drawing)", run: async () => {
      zoomed = true;
      await zoomDrawing(el, file(files.rsk), alt, scale).catch(() => { zoomed = false; });
    } },
  ].filter(Boolean), alt);
}

for (const el of document.querySelectorAll("[data-chart]")) {
  const svg = el.innerHTML;
  figureMenu(el, () => [{ label: "SVG", run: () => saveBlob(new Blob([svg], { type: "image/svg+xml" }), `${id}-${el.dataset.chart}.svg`) }], el.getAttribute("aria-label"));
}
