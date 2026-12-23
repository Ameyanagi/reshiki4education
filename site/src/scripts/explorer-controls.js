// Shared 3D explorer UI controls (colour palette, Surface/Mesh/Structure-only controls,
// and synchronized multi-panel grid), decoupled from any specific 3D renderer.

// Colour pairs for several localized orbitals at once: one hue each, strong for the positive
// phase and pale for the negative. The first two hues are ReShiki's phase colours.
export const PAIRS = [
  [[58, 120, 189], [171, 201, 232]], [[218, 122, 48], [243, 203, 168]], [[62, 150, 81], [174, 216, 182]],
  [[132, 94, 184], [207, 190, 230]], [[200, 70, 80], [238, 176, 180]], [[38, 150, 160], [164, 216, 220]],
];

// The explorer's "Show" buttons and opacity slider (Explorer.astro) set the look of every stage in `view`.
// `onStyle` runs after a button changed what is shown.
export function bindLook(section, view, onStyle) {
  const el = (name) => section.querySelector(`[data-el="${name}"]`);
  const buttons = el("look")?.querySelectorAll("button[data-style]") ?? [];
  const alpha = el("alpha");
  const sync = () => {
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.style === view.look.style)));
    alpha.value = String(view.look.alpha);
    alpha.disabled = view.look.style === "none";
    el("iso").disabled = view.look.style === "none";
    el("alphaValue").textContent = `${Math.round(view.look.alpha * 100)}%`;
    view.stages.forEach((s) => s.restyle());
  };
  buttons.forEach((b) => b.addEventListener("click", () => { view.look.style = b.dataset.style; sync(); onStyle?.(); }));
  alpha?.addEventListener("input", () => { view.look.alpha = Number(alpha.value); sync(); });
  if (alpha) sync();
}

// Several stages side by side in `grid` (Explorer.astro's panel grid), one per item, all turned and
// zoomed by `view`; the lone viewer `single` shows instead when there are none. sync([{ key, label }])
// keeps one panel per key in the given order and returns their stages.
export function createPanels(grid, single, view, createStage) {
  const panels = new Map();
  const narrow = typeof matchMedia === "function" ? matchMedia("(max-width: 559px)") : { matches: false };
  let last = [];
  narrow.addEventListener?.("change", () => sync(last));
  function sync(items) {
    last = items;
    const keys = items.map((item) => item.key);
    for (const [key, panel] of panels) if (!keys.includes(key)) { panel.stage.dispose(); panel.el.remove(); panels.delete(key); }
    items.forEach(({ key, label }, k) => {
      let panel = panels.get(key);
      if (!panel) {
        const div = document.createElement("div");
        div.className = "ibo-panel";
        div.innerHTML = `<p class="ibo-label">${label}</p>`;
        panel = { el: div, stage: createStage(div, view) };
        panels.set(key, panel);
      }
      if (grid.children[k] !== panel.el) grid.insertBefore(panel.el, grid.children[k] ?? null);
    });
    // Two columns on a phone, three wider; the frame takes the grid's shape so the panels stay square.
    const n = items.length, cols = Math.min(n, narrow.matches ? 2 : 3), rows = Math.ceil(n / cols);
    grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    single.closest(".viewer-frame").style.aspectRatio = n > 1 ? `${cols} / ${rows}` : "";
    grid.hidden = !n;
    single.hidden = n > 0;
    return keys.map((key) => panels.get(key).stage);
  }
  return sync;
}
