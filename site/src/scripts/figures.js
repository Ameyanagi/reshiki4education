// What every page's script shares: the menu on each figure (its files, ReShiki's live zoom, the SVG and PNG of
// a chart drawn from the data) and the zip of every file. `root` carries the page's data-id and data-zip; a
// drawing from another data folder carries its own data-id, and a zip of files from several folders lists them
// as "<folder>/<file>" with data-zip-from="data" and names itself with data-zip-name.
import { dataUrl } from "./chem.js";
import { sizeDrawing, zoomDrawing } from "./dom.js";
import { figureMenu, saveBlob } from "./figmenu.js";

const FORMATS = [["svg", "SVG"], ["png", "PNG"], ["rsk", "ReShiki file (.rsk)"], ["cdxml", "ChemDraw (.cdxml, not fully supported)"]];

async function png(svgText, scale = 3) {
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.width * scale;
  canvas.height = img.height * scale;
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(img.src);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

// Menus on the figures the page was built with, the live zoom, and the zip of every file. `chartItems(name)`
// gives a chart's extra menu items (its data files), asked when the menu opens.
export function figures(root, chartItems = () => []) {
  const id = root.dataset.id;
  const file = (name) => dataUrl(id, name);
  for (const frame of root.querySelectorAll("[data-drawing]")) {
    const files = JSON.parse(frame.dataset.drawing), alt = frame.dataset.alt;
    const file = (name) => dataUrl(frame.dataset.id ?? id, name);
    const fileItems = (files) => FORMATS.filter(([k]) => files[k]).map(([k, label]) => ({ label, href: file(files[k]), download: files[k].replaceAll("/", "-") }));
    const scale = Number(frame.dataset.scale) || undefined;
    const el = frame.firstElementChild;
    sizeDrawing(el, scale);
    let zoomed = false;
    figureMenu(frame, () => [
      ...fileItems(files),
      files.rsk && !zoomed && { label: "Zoom (live drawing)", run: async () => {
        zoomed = true;
        frame.dataset.note = "Loading ReShiki…";
        try {
          await zoomDrawing(el, file(files.rsk), alt, scale);
          delete frame.dataset.note;
        } catch {
          zoomed = false;
          frame.dataset.note = "The live drawing did not load";
        }
      } },
    ].filter(Boolean), alt);
  }
  // Charts the page drew from the data.
  for (const el of root.querySelectorAll("[data-chart]")) {
    const svg = el.innerHTML, name = el.dataset.chart;
    figureMenu(el, () => [
      { label: "SVG", run: () => saveBlob(new Blob([svg], { type: "image/svg+xml" }), `${id}-${name}.svg`) },
      { label: "PNG", run: async () => saveBlob(await png(svg), `${id}-${name}.png`) },
      ...chartItems(name, el),
    ], el.getAttribute("aria-label"));
  }

  const button = root.querySelector("#zipAll"), note = root.querySelector("#zipNote");
  button?.addEventListener("click", async () => {
    button.disabled = true;
    note.textContent = "Collecting the files…";
    try {
      const { zip } = await import("./zip.js");
      const name = root.dataset.zipName ?? id;
      const url = root.dataset.zipFrom === "data" ? (path) => dataUrl(path.split("/")[0], path.split("/").slice(1).join("/")) : file;
      const entries = await Promise.all(JSON.parse(root.dataset.zip).map(async (path) => {
        const r = await fetch(url(path));
        if (!r.ok) throw new Error(path);
        return { name: `${name}/${path}`, bytes: new Uint8Array(await r.arrayBuffer()) };
      }));
      saveBlob(zip(entries), `${name}.zip`);
      note.textContent = "";
    } catch (err) {
      note.textContent = `${err.message} did not download. Try the single files below.`;
    }
    button.disabled = false;
  });
}
