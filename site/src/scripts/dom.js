// What the pages' scripts share in the browser: the theme, motion preference and ReShiki drawings.
const root = document.documentElement;
// @ameyanagi/reshiki-headless, unmodified, from public/vendor (see VENDOR.md). The version is in the
// folder name, so caches stay right; every script loads this one copy.
export const HEADLESS = `${location.origin}/vendor/reshiki-headless-next`;
export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// Starlight keeps the chosen theme (light, dark or the system's) in data-theme on <html>.
export const theme = () => (root.dataset.theme === "light" ? "light" : "dark");
export function onThemeChange(fn) {
  let last = theme();
  new MutationObserver(() => {
    if (theme() === last) return;
    last = theme();
    fn();
  }).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
}

// ReShiki drawings are shown at one common enlargement of their own size, so bond lengths
// and label sizes agree from figure to figure.
const DRAWING_SCALE = 2.2;
let embed;
const live = [];
onThemeChange(() => live.forEach((h) => h.setTheme(theme())));

// A drawing inside a frame (with its menu button) sizes the frame.
const sized = (element) => element.closest(".drawing-frame") ?? element;

// ReShiki's exported image in `element` takes `scale` times its own size once it has loaded.
export function sizeDrawing(element, scale = DRAWING_SCALE) {
  const img = element.querySelector("img");
  const size = () => { sized(element).style.maxWidth = `${Math.round(img.naturalWidth * scale)}px`; };
  if (img.complete && img.naturalWidth) size();
  else img.addEventListener("load", size);
}

// Replace the exported image with ReShiki's live, zoomable rendering of the .rsk file.
// This downloads ReShiki's web renderer (several MB), so call it only when the reader asks.
export async function zoomDrawing(element, rskUrl, alt, scale = DRAWING_SCALE) {
  embed ??= import("./embed.js");
  const { mountRsk } = await embed;
  live.push(await mountRsk(element, rskUrl, { theme: theme(), label: alt }));
  element.classList.remove("plate");
  const width = element.querySelector("svg")?.viewBox.baseVal.width;
  if (width) sized(element).style.maxWidth = `${Math.round(width * scale)}px`;
}
