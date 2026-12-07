// The 3D view, drawn the way ReShiki draws a placed orbital (crates/model/src/models3d in ReShiki):
// opaque lobes in its two phase colours with its Lambert shading ramp and a thin outline, over its
// stick model. Colours are written as sRGB values straight to the canvas, as ReShiki computes them.
import * as THREE from "three";
import { theme as currentTheme } from "./dom.js";

// surface/draw.rs figure_colors: positive, negative.
const PHASES = { light: [[58, 120, 189], [218, 122, 48]], dark: [[112, 169, 230], [245, 160, 89]] };
// models3d.rs OUTLINE and RIM: colour and opacity over the backdrop.
const OUTLINES = { light: [[30, 34, 38], 0.85], dark: [[225, 232, 238], 0.55] };
const ELEMENTS = {
  H: [238, 240, 242], C: [118, 123, 129], N: [63, 111, 214], O: [224, 72, 61], S: [227, 181, 46],
  F: [95, 191, 79], Cl: [47, 148, 58], Br: [196, 53, 79], P: [239, 138, 47],
};
// Colour pairs for several localized orbitals at once: one hue each, strong for the positive
// phase and pale for the negative. The first two hues are ReShiki's phase colours.
export const PAIRS = [
  [[58, 120, 189], [171, 201, 232]], [[218, 122, 48], [243, 203, 168]], [[62, 150, 81], [174, 216, 182]],
  [[132, 94, 184], [207, 190, 230]], [[200, 70, 80], [238, 176, 180]], [[38, 150, 160], [164, 216, 220]],
];
const GREY = [153, 153, 153];
const STICK_RADIUS = 0.16; // Å, models3d.rs
const BALL_RADIUS = { Cl: 0.4, Br: 0.44, F: 0.3, O: 0.31, N: 0.32, S: 0.4, I: 0.48 }; // atoms with no bond
const COVALENT = { H: 0.31, B: 0.84, C: 0.76, N: 0.71, O: 0.66, F: 0.57, P: 1.07, S: 1.05, Cl: 1.02, Br: 1.2, I: 1.39 };
// Å a lobe reaches beyond the nucleus at the default surface, for framing: lone pairs on Cl or Br reach far.
const LOBE_REACH = (el) => (el === "H" ? 1.0 : ["C", "N", "O", "F", "B"].includes(el) ? 1.4 : 2.0);

const VERTEX = `
varying vec3 vNormal;
void main() {
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
// draw.rs `shade`: lightness 0.35 + 0.65 u for Lambert term u, darkening below 0.6 and
// lightening above it; the light comes from the upper left in front.
const FRAGMENT = `
uniform vec3 base;
uniform vec2 ramp;
uniform float alpha;
varying vec3 vNormal;
void main() {
  float u = clamp(dot(normalize(vNormal), normalize(vec3(-0.38, 0.42, 0.82))), 0.0, 1.0);
  float l = 0.35 + 0.65 * u;
  vec3 c = l < 0.6 ? mix(base, vec3(0.0), (0.6 - l) / 0.6 * ramp.x) : mix(base, vec3(1.0), (l - 0.6) / 0.4 * ramp.y);
  gl_FragColor = vec4(c, alpha);
}`;
// The outline is the shape's back faces pushed out along their normals by a fixed width on screen.
const OUTLINE_VERTEX = `
uniform vec2 pixel;
uniform float width;
void main() {
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  p.xy += n.xy * pixel * width * 2.0 * p.w;
  gl_Position = p;
}`;
const OUTLINE_FRAGMENT = `uniform vec3 color; void main() { gl_FragColor = vec4(color, 1.0); }`;

const unit = (rgb) => new THREE.Vector3(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);

// What several stages share so they turn and zoom together: rotation, zoom and framing, and how the
// orbital is drawn (`look`: a solid surface, a mesh or none, at an opacity from 0 to 1).
export function createView() {
  return { quaternion: new THREE.Quaternion(), zoom: 1, radius: 5, centre: new THREE.Vector3(), stages: new Set(), look: { style: "surface", alpha: 0.8 } };
}

// The explorer's "Show" buttons and opacity slider (Explorer.astro) set the look of every stage in `view`.
export function bindLook(section, view) {
  const el = (name) => section.querySelector(`[data-el="${name}"]`);
  const buttons = el("look")?.querySelectorAll("button[data-style]") ?? [];
  const alpha = el("alpha");
  const sync = () => {
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.style === view.look.style)));
    alpha.disabled = view.look.style === "none";
    el("iso").disabled = view.look.style === "none";
    el("alphaValue").textContent = `${Math.round(view.look.alpha * 100)}%`;
    view.stages.forEach((s) => s.restyle());
  };
  buttons.forEach((b) => b.addEventListener("click", () => { view.look.style = b.dataset.style; sync(); }));
  alpha?.addEventListener("input", () => { view.look.alpha = Number(alpha.value); sync(); });
  if (alpha) sync();
}

// Several stages side by side in `grid` (Explorer.astro's panel grid), one per item, all turned and
// zoomed by `view`; the lone viewer `single` shows instead when there are none. sync([{ key, label }])
// keeps one panel per key in the given order and returns their stages.
const NARROW = matchMedia("(max-width: 559px)");
export function createPanels(grid, single, view) {
  const panels = new Map();
  let last = [];
  NARROW.addEventListener("change", () => sync(last));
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
    const n = items.length, cols = Math.min(n, NARROW.matches ? 2 : 3), rows = Math.ceil(n / cols);
    grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    single.closest(".viewer-frame").style.aspectRatio = n > 1 ? `${cols} / ${rows}` : "";
    grid.hidden = !n;
    single.hidden = n > 0;
    return keys.map((key) => panels.get(key).stage);
  }
  return sync;
}

export function createStage(element, view = createView()) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.domElement.style.cssText = "display:block;width:100%;height:100%";
  element.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100);
  const turn = new THREE.Group(); // rotation
  const content = new THREE.Group(); // molecule coordinates, recentred
  const sticks = new THREE.Group(), lobes = new THREE.Group();
  content.add(sticks, lobes);
  turn.add(content);
  scene.add(turn);

  const pixel = new THREE.Vector2(1, 1);
  const outlineColor = new THREE.Vector3();
  const materials = new Map();
  const shaded = (rgb, ramp) => {
    const key = rgb.join() + ramp.join();
    if (!materials.has(key))
      materials.set(key, new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT,
        uniforms: { base: { value: unit(rgb) }, ramp: { value: new THREE.Vector2(...ramp) }, alpha: { value: 1 } } }));
    return materials.get(key);
  };
  const outline = (width) => new THREE.ShaderMaterial({ vertexShader: OUTLINE_VERTEX, fragmentShader: OUTLINE_FRAGMENT,
    side: THREE.BackSide, uniforms: { pixel: { value: pixel }, width: { value: width }, color: { value: outlineColor } } });
  const lobeOutline = outline(1.6), stickOutline = outline(1.6);
  const flat = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: OUTLINE_FRAGMENT, uniforms: { color: { value: outlineColor } } });
  const sphere = new THREE.SphereGeometry(1, 24, 16);
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true);

  let surfaces = [], spinning = 0, queued = false;

  function theme() {
    const mode = currentTheme();
    const backdrop = getComputedStyle(element).backgroundColor.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [255, 255, 255];
    const [ink, alpha] = OUTLINES[mode];
    outlineColor.copy(unit(ink.map((c, k) => c * alpha + backdrop[k] * (1 - alpha))));
    return mode;
  }

  function frame() {
    const w = element.clientWidth, h = element.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    pixel.set(1 / w, 1 / h);
    const half = view.radius / view.zoom, aspect = w / h;
    // Fit the framing sphere in the shorter side.
    const [hx, hy] = aspect >= 1 ? [half * aspect, half] : [half, half / aspect];
    Object.assign(camera, { left: -hx, right: hx, top: hy, bottom: -hy });
    camera.updateProjectionMatrix();
  }
  function draw() {
    queued = false;
    turn.quaternion.copy(view.quaternion);
    content.position.copy(view.centre).negate();
    renderer.render(scene, camera);
  }
  const render = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };

  function add(group, geometry, material, edge) {
    const mesh = new THREE.Mesh(geometry, material);
    group.add(mesh);
    if (edge) mesh.add(new THREE.Mesh(geometry, edge));
    return mesh;
  }
  function rod(from, to, r, material, edge) {
    const mesh = add(sticks, cylinder, material, edge);
    const axis = to.clone().sub(from);
    mesh.position.copy(from).addScaledVector(axis, 0.5);
    mesh.scale.set(r, axis.length(), r);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
  }

  // A lobe's material for the current look: see-through below full opacity (no outline then, as it would
  // show through), a mesh as the surface's triangle edges.
  const lobeMaterial = (rgb) => {
    const { style, alpha } = view.look;
    return new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, wireframe: style === "mesh",
      transparent: alpha < 1, depthWrite: alpha >= 1,
      uniforms: { base: { value: unit(rgb) }, ramp: { value: new THREE.Vector2(0.28, 0.5) }, alpha: { value: alpha } } });
  };
  function clearLobes() {
    for (const child of lobes.children) { child.geometry.dispose(); child.material.dispose(); }
    lobes.clear();
  }
  function drawSurface() {
    clearLobes();
    lobes.visible = view.look.style !== "none";
    const edge = view.look.style === "surface" && view.look.alpha >= 1 ? lobeOutline : undefined;
    const phases = PHASES[theme()];
    for (const { mesh, pair } of surfaces) [mesh.pos, mesh.neg].forEach((part, k) => {
      if (!part.faces.length) return;
      const colors = pair === undefined ? phases : PAIRS[pair % PAIRS.length];
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(part.vertices, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(part.normals, 3));
      geometry.setIndex(new THREE.BufferAttribute(part.faces, 1));
      add(lobes, geometry, lobeMaterial(colors[k]), edge);
    });
  }

  let shown = { atoms: [], partial: [] };
  function drawAtoms() {
    theme();
    sticks.clear();
    const { atoms, partial } = shown;
    const at = atoms.map((a) => new THREE.Vector3(...a.xyz));
    const bonded = atoms.map(() => false);
    const joined = new Set();
    for (let a = 0; a < atoms.length; a++)
      for (let b = a + 1; b < atoms.length; b++) {
        const reach = ((COVALENT[atoms[a].el] ?? 0.9) + (COVALENT[atoms[b].el] ?? 0.9)) * 1.25;
        if (at[a].distanceTo(at[b]) > reach) continue;
        bonded[a] = bonded[b] = true;
        joined.add(`${a}-${b}`);
        // A stick is two half-bonds, each in its atom's colour.
        const middle = at[a].clone().lerp(at[b], 0.5);
        rod(at[a], middle, STICK_RADIUS, shaded(ELEMENTS[atoms[a].el] ?? GREY, [0.3, 0.45]), stickOutline);
        rod(middle, at[b], STICK_RADIUS, shaded(ELEMENTS[atoms[b].el] ?? GREY, [0.3, 0.45]), stickOutline);
      }
    atoms.forEach((atom, i) => {
      const ball = add(sticks, sphere, shaded(ELEMENTS[atom.el] ?? GREY, [0.3, 0.45]), stickOutline);
      ball.position.copy(at[i]);
      ball.scale.setScalar(bonded[i] ? STICK_RADIUS : BALL_RADIUS[atom.el] ?? 0.35);
    });
    // Bonds that are forming or breaking: dashes while the atoms are too far apart for a stick.
    for (const [a, b] of partial) {
      const length = at[a].distanceTo(at[b]);
      if (joined.has(`${Math.min(a, b)}-${Math.max(a, b)}`) || length > 3.4) continue;
      const step = at[b].clone().sub(at[a]).normalize();
      for (let d = 0.3; d + 0.16 < length - 0.3; d += 0.3)
        rod(at[a].clone().addScaledVector(step, d), at[a].clone().addScaledVector(step, d + 0.16), 0.045, flat);
    }
  }

  // Turn by dragging; zoom by pinching or Ctrl/⌘ + wheel, so a plain wheel still scrolls the page.
  const canvas = renderer.domElement;
  const pointers = new Map();
  canvas.addEventListener("pointerdown", (e) => { pointers.set(e.pointerId, e); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    if (pointers.size === 1) {
      const dx = e.clientX - last.clientX, dy = e.clientY - last.clientY;
      const angle = Math.hypot(dx, dy) * 0.008;
      if (angle) view.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dy, dx, 0).normalize(), angle));
    } else {
      const other = [...pointers.values()].find((p) => p.pointerId !== e.pointerId);
      const gap = (p) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
      if (gap(last) > 0) view.zoom = Math.min(4, Math.max(0.5, (view.zoom * gap(e)) / gap(last)));
    }
    pointers.set(e.pointerId, e);
    refreshAll();
  });
  for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, (e) => pointers.delete(e.pointerId));
  canvas.addEventListener("wheel", (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    view.zoom = Math.min(4, Math.max(0.5, view.zoom * Math.exp(-e.deltaY * 0.01)));
    refreshAll();
  }, { passive: false });
  const resized = new ResizeObserver(() => { frame(); draw(); });
  resized.observe(element);
  const refreshAll = () => view.stages.forEach((s) => s.refresh());

  const api = {
    // atoms: [{ el, xyz }]; partial: atom index pairs whose bond forms or breaks.
    setAtoms(atoms, partial = []) {
      shown = { atoms, partial };
      drawAtoms();
    },
    // list: [{ mesh, pair }]; mesh is { pos, neg }, each { vertices, normals, faces } in Å. `pair`
    // picks a colour pair from PAIRS; without it the surface takes the two phase colours.
    setSurfaces(list) {
      if (list.length === surfaces.length && list.every((s, i) => s.mesh === surfaces[i].mesh && s.pair === surfaces[i].pair)) return;
      surfaces = list;
      drawSurface();
    },
    setSurface(mesh) { this.setSurfaces(mesh ? [{ mesh }] : []); },
    // Frame the molecule and turn it so the two farthest-apart reacting atoms run left to right.
    fit(atoms, reacting = []) {
      const at = atoms.map((a) => new THREE.Vector3(...a.xyz));
      const centre = at.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(at.length);
      view.centre.copy(centre);
      view.radius = Math.max(...at.map((p, i) => p.distanceTo(centre) + LOBE_REACH(atoms[i].el)));
      view.zoom = 1;
      let best = null, far = 0;
      for (const a of reacting) for (const b of reacting) {
        const d = at[a].distanceTo(at[b]);
        if (d > far) { far = d; best = at[b].clone().sub(at[a]).normalize(); }
      }
      view.quaternion.identity();
      if (best) view.quaternion.setFromUnitVectors(best, new THREE.Vector3(1, 0, 0));
      view.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.3));
      refreshAll();
    },
    // Frame the molecule as fit does, turned by the given rotation [w, x, y, z] (the pipeline's `view`).
    orient(atoms, [w, x, y, z]) {
      this.fit(atoms);
      view.quaternion.set(x, y, z, w).normalize();
      refreshAll();
    },
    // Slow turn about the vertical axis, in radians per second; 0 stops it.
    spin(speed) {
      const running = spinning !== 0;
      spinning = speed;
      if (running || !speed) return;
      let last = performance.now();
      const step = (now) => {
        if (!spinning) return;
        if (!pointers.size) view.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (spinning * (now - last)) / 1000));
        last = now;
        view.stages.forEach((s) => s.draw());
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    retheme() { drawAtoms(); drawSurface(); },
    restyle() { drawSurface(); render(); },
    view,
    render,
    draw,
    refresh() { frame(); render(); },
    dispose() {
      view.stages.delete(api);
      resized.disconnect();
      clearLobes();
      renderer.dispose();
      canvas.remove();
    },
  };
  view.stages.add(api);
  return api;
}
