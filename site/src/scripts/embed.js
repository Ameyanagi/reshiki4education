// Live, read-only views of ReShiki drawings (.rsk), drawn in the browser by
// @ameyanagi/reshiki-headless (WebAssembly). See public/vendor/VENDOR.md.

const MAX_ZOOM = 12;
const STYLE = `
.rsk-view { display: flex; flex-direction: column; width: 100%; height: 100%; }
.rsk-view svg { display: block; flex: 1; min-height: 0; width: 100%; outline-offset: 2px; }
.rsk-view svg.rsk-zoomed { cursor: grab; touch-action: none; }
.rsk-view svg.rsk-dragging { cursor: grabbing; }
.rsk-tools { display: flex; justify-content: flex-end; gap: 2px; opacity: 0.6; }
.rsk-view:hover .rsk-tools, .rsk-tools:focus-within { opacity: 1; }
.rsk-tools button { min-width: 1.6rem; height: 1.6rem; padding: 0 0.3rem; font: 600 0.8rem/1 system-ui, sans-serif;
  color: inherit; background: transparent; border: 1px solid currentColor; border-radius: 4px; cursor: pointer; }
.rsk-tools button:disabled { opacity: 0.35; cursor: default; }
`;

let headless;

// Swaps a colour's lightness and keeps its hue, so black lines turn light and
// coloured atoms stay recognisable on a dark page.
function darkColor(value) {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  const rgb = hex
    ? [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16))
    : /^rgb\(([^)]+)\)$/.exec(value)?.[1].split(",").map(Number);
  if (!rgb) return value;
  const shift = (255 - Math.max(...rgb) - Math.min(...rgb)) * 0.9;
  return `rgb(${rgb.map((c) => Math.round(c + shift)).join(",")})`;
}

/**
 * Draws the ReShiki drawing at `rskUrl` inside `element` as a read-only view.
 * Zoom with the buttons, Ctrl/⌘ + wheel, a trackpad pinch or + and −; drag or
 * use the arrow keys to pan while zoomed; double-click or 0 resets.
 * Rejects with an Error when the drawing or the WebAssembly cannot be loaded,
 * leaving `element` untouched, so the caller can show an <img> instead.
 */
export async function mountRsk(element, rskUrl, { theme = "light", label = "" } = {}) {
  let text;
  try {
    // The unmodified package is served from /vendor; its version is in the path, so caches stay right.
    headless ??= await import(/* @vite-ignore */ `${location.origin}/vendor/reshiki-headless-0.17.1/src/index.js`);
    await headless.init();
    const response = await fetch(rskUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    text = await headless.renderSvg(await response.text(), "rsk");
  } catch (cause) {
    throw new Error(`ReShiki could not draw ${rskUrl}: ${cause?.message ?? cause}`, { cause });
  }
  const parsed = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  if (parsed.localName !== "svg") throw new Error(`ReShiki returned no SVG for ${rskUrl}`);

  if (!document.getElementById("rsk-view-style")) {
    const style = document.createElement("style");
    style.id = "rsk-view-style";
    style.textContent = STYLE;
    document.head.append(style);
  }

  const svg = document.importNode(parsed, true);
  const base = svg.viewBox.baseVal;
  const home = { x: base.x, y: base.y, w: base.width, h: base.height };
  let view = { ...home };
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  // An element without a height of its own takes the drawing's proportions.
  if (!element.clientHeight) {
    svg.style.flex = "none";
    svg.style.aspectRatio = `${home.w} / ${home.h}`;
  }
  svg.setAttribute("role", "img");
  svg.setAttribute("tabindex", "0");
  if (label) svg.setAttribute("aria-label", label);

  const painted = [...svg.querySelectorAll("[fill], [stroke], [stop-color]")].flatMap((node) =>
    ["fill", "stroke", "stop-color"]
      .filter((name) => node.hasAttribute(name))
      .map((name) => ({ node, name, light: node.getAttribute(name) })),
  );
  const setTheme = (next) => {
    for (const { node, name, light } of painted)
      node.setAttribute(name, next === "dark" ? darkColor(light) : light);
    root.dataset.theme = next;
  };

  const root = document.createElement("div");
  root.className = "rsk-view";
  const tools = document.createElement("div");
  tools.className = "rsk-tools";
  const button = (text, name, action) => {
    const node = document.createElement("button");
    node.type = "button";
    node.textContent = text;
    node.title = name;
    node.setAttribute("aria-label", name);
    node.addEventListener("click", action);
    tools.append(node);
    return node;
  };

  // The view is the SVG viewBox: zooming shrinks it around a point, panning
  // moves it, and it never leaves the drawing's own bounds.
  const show = () => {
    view.w = Math.min(home.w, Math.max(home.w / MAX_ZOOM, view.w));
    view.h = (view.w * home.h) / home.w;
    view.x = Math.min(home.x + home.w - view.w, Math.max(home.x, view.x));
    view.y = Math.min(home.y + home.h - view.h, Math.max(home.y, view.y));
    svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${view.h}`);
    const zoomed = view.w < home.w;
    svg.classList.toggle("rsk-zoomed", zoomed);
    zoomOut.disabled = reset.disabled = !zoomed;
    zoomIn.disabled = view.w <= home.w / MAX_ZOOM;
  };
  // Drawing units per CSS pixel; the SVG letterboxes the view in its box.
  const unit = () => {
    const box = svg.getBoundingClientRect();
    return Math.max(view.w / box.width, view.h / box.height);
  };
  const zoom = (factor, clientX, clientY) => {
    const box = svg.getBoundingClientRect();
    const scale = unit();
    // The point under the pointer (the centre by default) stays where it is.
    const dx = clientX === undefined ? 0 : (clientX - box.left - box.width / 2) * scale;
    const dy = clientY === undefined ? 0 : (clientY - box.top - box.height / 2) * scale;
    const cx = view.x + view.w / 2 + dx;
    const cy = view.y + view.h / 2 + dy;
    const w = Math.min(home.w, Math.max(home.w / MAX_ZOOM, view.w / factor));
    const ratio = w / view.w;
    view = { x: cx - dx * ratio - w / 2, y: cy - dy * ratio - (w * home.h) / home.w / 2, w, h: 0 };
    show();
  };
  const pan = (dx, dy) => {
    const scale = unit();
    view.x -= dx * scale;
    view.y -= dy * scale;
    show();
  };
  const home_ = () => {
    view = { ...home };
    show();
  };

  const zoomOut = button("−", "Zoom out", () => zoom(1 / 1.5));
  const reset = button("1×", "Reset view", home_);
  const zoomIn = button("+", "Zoom in", () => zoom(1.5));

  svg.addEventListener(
    "wheel",
    (event) => {
      // A plain wheel scrolls the page; Ctrl/⌘ + wheel and a pinch zoom.
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoom(Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY);
    },
    { passive: false },
  );
  const pointers = new Map();
  svg.addEventListener("pointerdown", (event) => {
    if (view.w >= home.w && event.pointerType !== "touch") return;
    pointers.set(event.pointerId, event);
    svg.setPointerCapture(event.pointerId);
    svg.classList.add("rsk-dragging");
  });
  svg.addEventListener("pointermove", (event) => {
    const last = pointers.get(event.pointerId);
    if (!last) return;
    if (pointers.size === 1) pan(event.clientX - last.clientX, event.clientY - last.clientY);
    else {
      const other = [...pointers.values()].find((p) => p.pointerId !== event.pointerId);
      const gap = (p) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
      if (gap(last) > 0)
        zoom(
          gap(event) / gap(last),
          (event.clientX + other.clientX) / 2,
          (event.clientY + other.clientY) / 2,
        );
    }
    pointers.set(event.pointerId, event);
  });
  const release = (event) => {
    pointers.delete(event.pointerId);
    if (!pointers.size) svg.classList.remove("rsk-dragging");
  };
  svg.addEventListener("pointerup", release);
  svg.addEventListener("pointercancel", release);
  svg.addEventListener("dblclick", home_);
  svg.addEventListener("keydown", (event) => {
    const step = 40;
    const actions = {
      "+": () => zoom(1.5),
      "=": () => zoom(1.5),
      "-": () => zoom(1 / 1.5),
      0: home_,
      ArrowLeft: () => pan(step, 0),
      ArrowRight: () => pan(-step, 0),
      ArrowUp: () => pan(0, step),
      ArrowDown: () => pan(0, -step),
    };
    const action = actions[event.key];
    if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
    // Arrow keys keep scrolling the page while there is nothing to pan.
    if (event.key.startsWith("Arrow") && view.w >= home.w) return;
    event.preventDefault();
    action();
  });

  root.append(svg, tools);
  setTheme(theme);
  show();
  element.replaceChildren(root);

  return {
    setTheme,
    destroy() {
      root.remove();
    },
  };
}
