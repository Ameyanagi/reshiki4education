// The 3D view of the reaction pages, drawn by ReShiki itself: each stage shows a scene from
// @ameyanagi/reshiki-headless, which the caller opens, keeps and closes. Same controls as stage.js.
// A full picture takes up to a second or so and a turning one some 15 ms, so every change is drawn
// coarse at once, and in full when the changes stop.
import { theme } from "./dom.js";
import { multiply, rotation } from "./rotation.ts";

const REST = 150; // ms without a change before the full pictures
const STEP = Math.PI / 18; // an arrow key's turn
// ReShiki fits each scene to its frame, so a structure's size would change along a path and with its orbital.
// Every picture gets one scale instead: half a stage's side is this many hydrogen radii, which holds every
// orbital measured at the ends of both lessons' paths at |ψ| = 0.04 (at most 21.24).
const SPAN = 21.3;
const KEYS = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };

// What several stages share so they turn and zoom together, and how the orbital is drawn (`look`: a
// solid surface, a mesh or none, at an opacity from 0.2 to 1; half see-through as in the stills).
export function createView() {
  return { rotation: [1, 0, 0, 0], home: [1, 0, 0, 0], zoom: 1, stages: new Set(), look: { style: "surface", alpha: 0.5 }, pointers: new Map(), busy: false, queued: false, held: false, rest: 0, active: null };
}

// ReShiki draws in one worker with a short queue, so a view asks for one picture at a time. Each frame
// draws the changed stages coarse. They are drawn in full once nothing changes, no finger is down and the
// view is not held. Under a finger only the touched stage follows; the others catch up on release.
const due = (view) => [...view.stages].filter((s) => s.outdated() && (!view.pointers.size || s === view.active || s.fresh()));
const changed = (view) => due(view).length > 0;
async function paint(view, stages, quality, until = () => false) {
  if (view.busy) return;
  view.busy = true;
  for (const stage of stages) {
    if (until()) break;
    await stage.paint(quality);
  }
  view.busy = false;
  if (changed(view)) schedule(view);
  else if ([...view.stages].some((s) => s.coarse())) settle(view);
}
function schedule(view) {
  if (view.queued) return;
  view.queued = true;
  requestAnimationFrame(() => {
    view.queued = false;
    paint(view, due(view), "turning");
  });
}
function settle(view) {
  clearTimeout(view.rest);
  const moving = () => changed(view) || view.pointers.size > 0 || view.held;
  view.rest = setTimeout(() => { if (!moving()) paint(view, [...view.stages].filter((s) => s.coarse()), "full", moving); }, REST);
}
// Held while a path plays or its next scene opens: a full picture would keep ReShiki's one worker from it.
export function hold(view, held) {
  view.held = held;
  if (!held) settle(view);
}

const renderAll = (view) => view.stages.forEach((s) => s.render());

// Turn by `angle` about the screen axis (x, y).
function turn(view, x, y, angle) {
  const n = Math.hypot(x, y), s = Math.sin(angle / 2) / n;
  if (!n) return;
  const q = multiply([Math.cos(angle / 2), x * s, y * s, 0], view.rotation);
  view.rotation = q.map((v) => v / Math.hypot(...q));
  renderAll(view);
}

function zoom(view, value) {
  view.zoom = Math.min(4, Math.max(0.5, value));
  view.stages.forEach((s) => s.place());
}

function reset(view) {
  view.rotation = view.home;
  zoom(view, 1);
  renderAll(view);
}

// Half the frame's side in hydrogen radii. ReShiki draws every atom of an element in one size, whatever its
// depth, about the frame's centre, and hydrogen is the smallest; both lessons have some.
function spanOf(svg) {
  const side = Number(svg.match(/viewBox="\S+ \S+ (\S+)/)?.[1]);
  const hydrogen = Math.min(...Array.from(svg.matchAll(/<circle [^>]*?\br="([^"]+)"/g), (m) => Number(m[1])));
  return side / 2 / hydrogen;
}

// The SVG as an image, never as markup in the page: nothing in it can run.
async function picture(svg) {
  const img = new Image();
  img.alt = "";
  img.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await img.decode();
  } finally {
    URL.revokeObjectURL(img.src);
  }
  return img;
}

export function createStage(element, view = createView()) {
  const surface = document.createElement("div");
  surface.style.cssText = "position:absolute;inset:0;margin:0;overflow:hidden;touch-action:none;user-select:none;cursor:grab;outline-offset:-3px";
  surface.tabIndex = 0;
  surface.setAttribute("role", "img");
  surface.setAttribute("aria-roledescription", "3D model");
  surface.setAttribute("aria-label", "Molecule and orbital. Drag or use the arrow keys to turn, plus and minus to zoom, Home to reset.");
  element.append(surface);

  let scene = null, img = null, span = 0, message = "";
  // `version` counts changes; `drawn` is the one on the page, in full if `sharp`.
  let version = 0, drawn = 0, sharp = true;
  const visible = () => element.clientWidth > 0;
  // Who waits for `scene` to be on the page, and the scene that is (or whose error is).
  let waiting = [], pictured = null;
  function release() {
    if (scene && scene !== pictured && visible()) return;
    waiting.splice(0).forEach((done) => done());
  }

  // The section's status line, which the page writes too: only this stage's own message is cleared.
  function report(text) {
    const status = element.closest("section")?.querySelector('[data-el="status"]');
    if (status && (text || status.textContent === message)) status.textContent = text;
    message = text;
  }
  function clear() {
    img?.remove();
    img = null;
    if (message) report("");
  }

  // Turn by dragging; zoom by pinching or Ctrl/⌘ + wheel, so a plain wheel still scrolls the page.
  const { pointers } = view;
  surface.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    view.active = api;
    pointers.set(e.pointerId, e);
    surface.setPointerCapture(e.pointerId);
    surface.style.cursor = "grabbing";
  });
  surface.addEventListener("pointermove", (e) => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    if (pointers.size === 1) {
      const dx = e.clientX - last.clientX, dy = e.clientY - last.clientY;
      turn(view, dy, dx, Math.hypot(dx, dy) * 0.008);
    } else {
      const other = [...pointers.values()].find((p) => p.pointerId !== e.pointerId);
      const gap = (p) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
      if (gap(last) > 0) zoom(view, (view.zoom * gap(e)) / gap(last));
    }
    pointers.set(e.pointerId, e);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) surface.addEventListener(type, (e) => {
    if (!pointers.delete(e.pointerId)) return;
    surface.style.cursor = "grab";
    schedule(view);
  });
  surface.addEventListener("wheel", (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    zoom(view, view.zoom * Math.exp(-e.deltaY * 0.01));
  }, { passive: false });
  surface.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (KEYS[e.key]) turn(view, ...KEYS[e.key], STEP);
    else if (e.key === "+" || e.key === "=") zoom(view, view.zoom * 1.25);
    else if (e.key === "-") zoom(view, view.zoom * 0.8);
    else if (e.key === "Home" || e.key === "0") reset(view);
    else return;
    e.preventDefault();
  });

  const api = {
    view,
    // Show an open scene as it is, or nothing for null; "Structure only" takes a scene with no orbital. A
    // replaced scene may be closed right after this call. Resolves once the stage's scene is on the page, at
    // least coarse, or could not be drawn; at once while the stage is hidden.
    setScene(next) {
      if (next !== scene) {
        scene = next;
        pictured = null;
        api.render();
      }
      return new Promise((done) => { waiting.push(done); release(); });
    },
    // Draw again, as after the scene's own orbital changed.
    render() {
      version++;
      if (!scene) clear();
      schedule(view);
    },
    // Turn so the two farthest-apart reacting atoms run left to right, as in the stills. A scene's frame
    // already holds the whole model at any rotation.
    fit(atoms, reacting = []) {
      view.home = rotation(atoms, reacting);
      reset(view);
    },
    retheme() { api.render(); },
    restyle() { api.render(); },
    // For the view: what is left to draw, and drawing it. Nothing is drawn while hidden.
    outdated: () => visible() && !!scene && drawn !== version,
    fresh: () => scene !== pictured,
    coarse: () => visible() && !!scene && !sharp,
    async paint(quality) {
      const shown = scene, at = version, { style, alpha } = view.look;
      if (!shown) return;
      try {
        const svg = await shown.render({
          rotation: view.rotation,
          theme: theme(),
          quality,
          surface: { fill: style === "mesh" ? "none" : "shaded", mesh: style === "mesh", opacity: Math.min(100, Math.max(20, Math.round(alpha * 100))) },
        });
        const next = await picture(svg);
        // A turning picture may be one step behind; another scene's, or an outdated full one, is dropped.
        if (scene !== shown || (at !== version && quality === "full")) return;
        clear();
        surface.append((img = next));
        span = spanOf(svg);
        api.place();
        sharp = quality === "full";
      } catch (err) {
        if (scene !== shown) return;
        clear();
        report(`The orbital could not be drawn (${err.message}).`);
        sharp = true; // not tried again until something changes
      }
      drawn = at;
      pictured = shown;
      release();
    },
    place() {
      if (!img) return;
      const size = `${view.zoom * ((span || SPAN) / SPAN) * 100}%`;
      img.style.cssText = `position:absolute;left:50%;top:50%;width:${size};height:${size};max-width:none;margin:0;transform:translate(-50%,-50%);object-fit:contain;pointer-events:none`;
    },
    dispose() {
      view.stages.delete(api);
      resized.disconnect();
      pointers.clear();
      scene = null;
      release();
      clear();
      surface.remove();
    },
  };
  // A stage that was hidden catches up when it appears; nobody waits for one that is hidden.
  const resized = new ResizeObserver(() => { release(); if (api.outdated() || api.coarse()) schedule(view); });
  resized.observe(element);
  view.stages.add(api);
  return api;
}
