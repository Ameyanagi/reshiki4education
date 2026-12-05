import { atomShare, orbitalIndex, orbitalLabel } from "./orbitals.js";
import { cached, cancelBackground, orbitalMesh } from "./orbital-client.js";
import { chemTitle, esc, num, onThemeChange, reducedMotion, showDrawing, zoomDrawing } from "./chem.js";
import { createStage } from "./stage.js";

const $ = (id) => document.getElementById(id);
const GEOMS = ["reactant", "ts", "product"];
const GEOM_NAMES = { reactant: "reactant", ts: "transition state", product: "product" };
const GEOM_TITLES = { reactant: "Reactant", ts: "Transition state", product: "Product" };
const GEOM_SHORT = { reactant: "R", ts: "TS", product: "P" };
const MODEL_VIEWER = "https://cdn.jsdelivr.net/npm/@google/model-viewer@3.5.0/dist/model-viewer.min.js";
const minus = (label) => label.replace("-", "−");

const id = new URLSearchParams(location.search).get("id");
const base = `data/${encodeURIComponent(id)}/`;
// `track` is an orbital followed along the path (index into path.tracks); without one, `label`
// names a level (HOMO−1, LUMO, …) that is drawn at the reactant, transition state and product only.
const state = { frame: 0, track: -1, label: "HOMO", iso: 0.04, playing: false, waiting: false };
const TRACK_PREFIX = { reactant: "Reactant", ts: "TS", product: "Product" };
const orbs = {}; // geometry -> orbitals-<geometry>.json
let manifest, frames, energies, stationFrame, path, stage, prep, geo;

const json = async (file) => {
  const r = await fetch(base + file);
  if (!r.ok) throw new Error(`${file} did not load (HTTP ${r.status})`);
  return r.json();
};

async function main() {
  manifest = await json("manifest.json");
  renderText();
  renderFigures();

  const xyz = await (await fetch(base + "irc.xyz")).text();
  frames = parseXyz(xyz).slice(0, manifest.irc_kcal.length);
  energies = manifest.irc_kcal.slice(0, frames.length);
  const n = energies.length;
  stationFrame = { reactant: 0, ts: energies.indexOf(Math.max(...energies)), product: n - 1 };
  await Promise.all([
    ...GEOMS.map(async (g) => { orbs[g] = await json(`orbitals-${g}.json`).catch(() => null); }),
    manifest.path_orbitals && json(manifest.path_orbitals).then((p) => { path = p; }).catch(() => {}),
  ]);

  $("explore").hidden = false;
  if (figureOf.profile) $("exploreNote").append(` The energy curve here is the path of Figure ${figureOf.profile}.`);
  stage = createStage($("viewer"));
  renderStations();
  renderViews();
  wire();

  const first = manifest.key_orbitals?.find((k) => k.geometry === "ts") ?? manifest.key_orbitals?.[0];
  state.frame = stationFrame[first?.geometry ?? "ts"];
  if (first) choose(first.geometry, levelIndex(first.geometry, minus(first.orbital)));
  stage.setAtoms(frames[stationFrame.ts]);
  stage.fit(frames[stationFrame.ts], manifest.reacting_atoms);
  new ResizeObserver(drawChart).observe($("chart"));
  render();
}

function parseXyz(text) {
  const lines = text.split("\n");
  const count = Number(lines[0]);
  const out = [];
  for (let at = 0; at + count + 2 <= lines.length; at += count + 2)
    out.push(lines.slice(at + 2, at + 2 + count).map((line) => {
      const [el, ...xyz] = line.trim().split(/\s+/);
      return { el, xyz: xyz.map(Number) };
    }));
  return out;
}

/* ---------- Text ---------- */

function renderText() {
  const book = "https://openstax.org/books/organic-chemistry/pages/";
  document.title = `${manifest.title} | Reaction Orbitals`;
  $("crumb").innerHTML = `<a href="./">Reactions</a> <span aria-hidden="true">/</span> Chapter ${esc(manifest.chapter)} <span aria-hidden="true">/</span>
    <a href="${book}${esc(manifest.openstax)}">${esc(manifest.section)} ${esc(manifest.section_title)}</a>` +
    (manifest.also ?? []).map((a) => `, see also <a href="${book}${esc(a.openstax)}">${esc(a.section)} ${esc(a.title)}</a>`).join("");
  $("title").innerHTML = chemTitle(manifest.title);
  $("summary").textContent = manifest.summary;
  $("lookFor").innerHTML = (manifest.look_for ?? []).map((t) => `<li>${esc(t)}</li>`).join("");
  if (manifest.gas_phase_note) { $("gasNote").hidden = false; $("gasNote").textContent = manifest.gas_phase_note; }
  const rows = [
    ["Forward barrier", `${num(manifest.barrier_kcal.forward)} kcal/mol`],
    ["Reverse barrier", `${num(manifest.barrier_kcal.reverse)} kcal/mol`],
    ["Reaction energy", `${num(manifest.energies_kcal.product)} kcal/mol`],
    ["Imaginary frequency at the transition state", `${Math.abs(manifest.imaginary_cm1).toFixed(0)}i cm⁻¹`],
    ["Method", manifest.level],
    ["Calculated with", `ReShiki ${manifest.reshiki_version} (${manifest.engine})`],
  ];
  $("facts").innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("");
  $("downloads").innerHTML = (manifest.files ?? []).map((f) => `<li><a href="${base}${esc(f)}" download>${esc(f)}</a></li>`).join("");
  $("commands").textContent = (manifest.commands ?? []).join("\n");
}

/* ---------- ReShiki figures ---------- */

const CHART_SCALE = 4; // ReShiki's chart figures are exported small; its drawings use the default
const FORMATS = [["svg", "SVG"], ["png", "PNG"], ["mp4", "MP4"], ["gif", "GIF"], ["glb", "GLB"], ["rsk", "ReShiki file"]];
const downloads = (files) => {
  const links = FORMATS.filter(([k]) => files[k]).map(([k, name]) => `<a href="${base}${esc(files[k])}" download>${name}</a>`);
  return links.length ? `<span>Download</span>${links.join("")}` : "";
};
let figureCount = 0;
const figureOf = {};

// One numbered figure. `fill(body)` adds the picture; `files` become download links.
function addFigure(key, { caption, files = {}, fill, half = false, action }) {
  const n = (figureOf[key] = ++figureCount);
  const fig = document.createElement("figure");
  fig.className = `fig${half ? " fig-half" : ""}`;
  fig.id = `figure-${n}`;
  const body = document.createElement("div");
  body.className = "fig-body";
  fill(body);
  const cap = document.createElement("figcaption");
  cap.innerHTML = `<p><b>Figure ${n}.</b> ${caption}</p>`;
  const tools = document.createElement("p");
  tools.className = "fig-tools";
  tools.innerHTML = downloads(files);
  tools.append(...[action].flat().filter(Boolean));
  if (tools.childNodes.length) cap.append(tools);
  fig.append(body, cap);
  $("figures").append(fig);
  return { fig, body, tools };
}

function button(text, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "linklike";
  b.textContent = text;
  b.addEventListener("click", () => onClick(b));
  return b;
}

// A ReShiki drawing: its exported image, and the live zoomable drawing on request.
function drawing(files, alt, scale) {
  const el = document.createElement("div");
  el.className = "drawing";
  showDrawing(el, base + (files.svg ?? files.png), alt, files.svg ? scale : 0.5);
  const zoom = files.rsk && button("Zoom drawing", async (b) => {
    b.disabled = true;
    b.textContent = "Loading ReShiki…";
    try {
      await zoomDrawing(el, base + files.rsk, alt, scale);
      b.remove();
    } catch {
      b.textContent = "The live drawing did not load";
    }
  });
  return { el, zoom };
}

const toExplorer = () => $("explore").scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
const show3d = (geometry, orbital) => button("Show in 3D", () => {
  if (orbital) choose(geometry, levelIndex(geometry, minus(orbital)));
  goTo(stationFrame[geometry]);
  toExplorer();
});

function renderFigures() {
  const f = manifest.figures ?? {};
  const level = esc(manifest.level);
  const names = manifest.names?.reactant?.length && manifest.names?.product?.length
    ? ` ${esc(sentence(manifest.names.reactant.join(" + ")))} gives ${esc(manifest.names.product.join(" + "))}.` : "";

  const lead = manifest.mechanism ?? { svg: "scheme.svg", png: "scheme.png", rsk: "scheme.rsk" };
  const d = drawing(lead, `${manifest.mechanism ? "Mechanism" : "Reaction scheme"}: ${manifest.title}`);
  addFigure("mechanism", {
    caption: esc(lead.caption ?? (manifest.mechanism ? "Mechanism, with curved arrows for the movement of electron pairs." : "Reaction scheme.")) + names,
    files: lead, fill: (body) => body.append(d.el), action: d.zoom,
  });

  if (f.animation) renderAnimation(f.animation, Boolean(f.profile));
  // With no animation beside it, the profile shares its row with the reading notes.
  else if (f.profile) queueMicrotask(() => { $("look").classList.add("fig-half"); $("figure-" + figureOf.profile).after($("look")); $("notes").classList.add("alone"); });
  if (f.profile) {
    const p = drawing(f.profile, `Energy profile: ${manifest.title}`, CHART_SCALE);
    addFigure("profile", {
      caption: esc(f.profile.caption ?? `Energy along the reaction path (${manifest.level}).`) +
        ` Forward barrier ${num(manifest.barrier_kcal.forward)} kcal/mol, reaction energy ${num(manifest.energies_kcal.product)} kcal/mol.`,
      files: f.profile, half: true, fill: (body) => body.append(p.el),
      action: [p.zoom, button("Follow this path in 3D", toExplorer)],
    });
  }
  // ReShiki's MO diagrams stay out of the page while their energy axis is unverified.
  const mo = f.mo?.status ? [] : GEOMS.filter((g) => f.mo?.[g]);
  if (mo.length) {
    const { tools } = addFigure("mo", {
      caption: `Orbital energy levels of ${list(mo.map((g, i) => `(${letter(i)}) the ${GEOM_NAMES[g]}`))} (${level}).`,
      fill: (body) => {
        body.classList.add("panels");
        mo.forEach((g, i) => body.append(panel(letter(i), GEOM_TITLES[g], drawing(f.mo[g], `Orbital energy levels of the ${GEOM_NAMES[g]}`, CHART_SCALE), f.mo[g], show3d(g))));
      },
    });
    tools.remove();
  }
  if (f.orbitals?.length) {
    const { tools } = addFigure("orbitals", {
      caption: `Orbitals drawn by ReShiki (${level}).`,
      fill: (body) => {
        body.classList.add("panels");
        f.orbitals.forEach((o, i) => {
          const key = manifest.key_orbitals?.find((k) => k.geometry === o.geometry && minus(k.orbital) === minus(o.orbital));
          const title = `${minus(o.orbital)} of the ${GEOM_NAMES[o.geometry]}`;
          body.append(panel(letter(i), o.caption ?? key?.caption ?? title, drawing(o, title), o, show3d(o.geometry, o.orbital), o.caption || key ? title : ""));
        });
      },
    });
    tools.remove();
  }
}

const sentence = (s) => s[0].toUpperCase() + s.slice(1);
const letter = (i) => String.fromCharCode(97 + i);
const list = (items) => (items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

// One lettered part of a multi-part figure.
function panel(mark, title, d, files, action, sub = "") {
  const el = document.createElement("div");
  el.className = "panel";
  const cap = document.createElement("p");
  cap.className = "panel-cap";
  cap.innerHTML = `<b>(${mark})</b> ${esc(title)}${sub ? `<span>${esc(sub)}</span>` : ""}`;
  const tools = document.createElement("p");
  tools.className = "fig-tools";
  tools.innerHTML = downloads(files);
  if (d.zoom) tools.append(d.zoom);
  tools.append(action);
  el.append(d.el, cap, tools);
  return el;
}

// ReShiki's own animation of the path: a video, a GIF, or a 3D model to turn while it plays.
function renderAnimation(a, half) {
  const alt = `Animation of the reaction path: ${manifest.title}`;
  const poster = a.poster ?? a.png;
  const { body, tools } = addFigure("animation", {
    caption: esc(a.caption ?? `The reaction path from reactant to product, animated by ReShiki (${manifest.level}).`),
    files: a, half,
    fill: (el) => {
      el.classList.add("plate", "motion");
      if (a.mp4) {
        el.innerHTML = `<video controls muted playsinline preload="${poster ? "none" : "metadata"}" ${reducedMotion() ? "" : "loop"}
          ${poster ? `poster="${base}${esc(poster)}"` : ""} aria-label="${esc(alt)}"><source src="${base}${esc(a.mp4)}" type="video/mp4"></video>`;
      } else if (a.gif && !reducedMotion()) {
        el.innerHTML = `<img src="${base}${esc(a.gif)}" alt="${esc(alt)}" loading="lazy">`;
      } else if (a.gif) {
        el.append(button("Play the animation", () => { el.innerHTML = `<img src="${base}${esc(a.gif)}" alt="${esc(alt)}">`; }));
      } else if (a.glb) model(el, a, alt);
    },
  });
  if (a.glb && (a.mp4 || a.gif)) tools.append(button("Turn it in 3D", (b) => { model(body, a, alt); b.remove(); }));
}

function model(el, a, alt) {
  if (!customElements.get("model-viewer")) {
    const script = document.createElement("script");
    script.type = "module";
    script.src = MODEL_VIEWER;
    document.head.append(script);
  }
  el.innerHTML = `<model-viewer src="${base}${esc(a.glb)}" alt="${esc(alt)}" camera-controls touch-action="pan-y"
    ${reducedMotion() ? "" : "autoplay"} shadow-intensity="0" interaction-prompt="none"></model-viewer>`;
}

/* ---------- Selection ---------- */

const stationAt = (frame) => GEOMS.find((g) => stationFrame[g] === frame) ?? null;
const sampleOf = (geom) => path.frames.indexOf(stationFrame[geom]);

function levelIndex(geom, label) {
  const orb = orbs[geom];
  if (!orb) return -1;
  try {
    const i = orbitalIndex(label, orb.homo);
    return i >= 0 && i < orb.energies_ev.length ? i : -1;
  } catch { return -1; }
}

// The followed orbital that is level `index` at a structure, preferring the ones that follow a
// key orbital by character over the HOMO and LUMO by energy order.
function trackThrough(geom, index) {
  if (!path) return -1;
  const k = sampleOf(geom);
  if (k < 0) return -1;
  const own = `${TRACK_PREFIX[geom]} ${orbitalLabel(index, path.homo)}`;
  const through = path.tracks.map((t, ti) => ti).filter((ti) => path.tracks[ti].indices?.[k] === index);
  return through.find((ti) => minus(path.tracks[ti].label) === own) ?? through.find((ti) => path.tracks[ti].anchor != null) ?? through[0] ?? -1;
}

// Select level `index` of a structure: as a followed orbital when the path data has it.
function choose(geom, index) {
  if (index < 0) return;
  state.label = orbitalLabel(index, orbs[geom].homo);
  setTrack(trackThrough(geom, index));
}

function setTrack(ti) {
  const changed = ti !== state.track;
  state.track = ti;
  if (changed || ti < 0) prepare();
  drawChart();
}

function nearestSample(frame) {
  let best = 0;
  path.frames.forEach((f, k) => { if (Math.abs(f - frame) < Math.abs(path.frames[best] - frame)) best = k; });
  return best;
}

// What the 3D view should draw now: an orbital that follows the path, one at a station, or none.
function current() {
  const geom = stationAt(state.frame);
  if (state.track >= 0) {
    const k = nearestSample(state.frame);
    return { kind: "path", geom, track: state.track, sample: k, index: path.tracks[state.track].indices[k],
      job: { url: base + manifest.path_orbitals, track: state.track, sample: k, iso: state.iso } };
  }
  const index = geom ? levelIndex(geom, state.label) : -1;
  if (index < 0) return { kind: "none", geom };
  return { kind: "station", geom, index, job: { url: `${base}orbitals-${geom}.json`, orbital: index, iso: state.iso } };
}

function goTo(frame) {
  stop();
  state.frame = frame;
  render();
}

// Compute the selected orbital at every sampled frame ahead of playback.
function prepare() {
  cancelBackground();
  const t = state.track;
  prep = null;
  if (t < 0) return;
  const p = (prep = { done: path.frames.map(() => false), ready: 0 });
  path.frames.forEach((_, k) =>
    orbitalMesh({ url: base + manifest.path_orbitals, track: t, sample: k, iso: state.iso }).then((mesh) => {
      if (prep !== p || !mesh) return;
      p.done[k] = true;
      p.ready++;
      $("chartSvg").querySelector(`[data-sample="${k}"]`)?.classList.add("ready");
      if (state.waiting) (p.ready === p.done.length ? play : updatePlay)();
    }).catch(() => {}));
}

/* ---------- Rendering ---------- */

let wanted = "";

function render() {
  const now = current();
  stage.setAtoms(frames[state.frame], manifest.changing_bonds ?? []);
  const key = now.job ? JSON.stringify(now.job) : "";
  wanted = key;
  const mesh = now.job && cached(now.job);
  if (mesh || !now.job) {
    stage.setSurface(mesh ?? null);
    $("status").textContent = "";
  } else {
    if (now.kind !== "path") stage.setSurface(null);
    $("status").textContent = "Drawing the orbital…";
    orbitalMesh(now.job, { urgent: true }).then((m) => {
      if (wanted !== key || !m) return;
      stage.setSurface(m);
      stage.render();
      $("status").textContent = "";
    }).catch((err) => { if (wanted === key) $("status").textContent = `The orbital could not be drawn (${err.message}).`; });
  }
  stage.render();
  renderReadout(now);
  updateCursor();
  const geom = stationAt(state.frame);
  document.querySelectorAll("#stations button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.geom === geom)));
  document.querySelectorAll("#views button").forEach((b) => {
    const k = manifest.key_orbitals[b.dataset.key];
    b.setAttribute("aria-pressed", String(k.geometry === geom && now.index === levelIndex(geom, minus(k.orbital))));
  });
  $("isoControl").hidden = !now.job;
}

function renderReadout(now) {
  const step = `step ${state.frame + 1} of ${energies.length}`;
  const where = now.geom;
  let html;
  if (now.kind === "none") {
    const missing = where && orbs[where] ? `${state.label} is outside the levels calculated here.`
      : `${state.label} is drawn at the reactant, transition state and product. Choose a line in the chart to follow an orbital along the path.`;
    html = `<p class="ro-name"><b>${where ? GEOM_TITLES[where] : `On the path, ${step}`}</b></p>
      <p class="ro-meta">${num(energies[state.frame], 1, true)} kcal/mol relative to the reactant</p><p>${missing}</p>`;
  } else {
    const onPath = now.kind === "path";
    const track = onPath && path.tracks[now.track];
    const orb = !onPath && orbs[now.geom];
    const homo = onPath ? path.homo : orb.homo;
    const energy = onPath ? track.energies_ev[now.sample] : orb.energies_ev[now.index];
    const share = atomShare(onPath ? path.shells : orb.shells, onPath ? track.coefficients[now.sample] : orb.coefficients[now.index], new Set(manifest.reacting_atoms));
    const key = where && manifest.key_orbitals?.find((k) => k.geometry === where && levelIndex(where, minus(k.orbital)) === now.index);
    // A followed orbital's caption describes it at the structure it was followed from.
    const anchored = onPath && track.anchor != null && track.anchor !== now.sample;
    const caption = key?.caption ?? (!onPath ? "" : anchored ? `Followed along the path from the ${esc(trackOrigin(track))}: ${esc(track.caption)}` : track.caption);
    html = `<p class="ro-name"><b>${orbitalLabel(now.index, homo)}</b> ${where ? `of the ${GEOM_NAMES[where]}` : `on the path, ${step}`}</p>
      <p class="ro-meta">${num(energy, 2)} eV, ${now.index <= homo ? "filled" : "empty"}</p>
      ${caption ? `<p class="ro-caption">${key || !anchored ? esc(caption) : caption}</p>` : ""}
      <p>${Math.round(share * 100)}% of its weight sits on the atoms whose bonds change.</p>`;
  }
  if ($("readout").innerHTML !== html) $("readout").innerHTML = html;
}

// "Reactant LUMO" -> "reactant's LUMO"
function trackOrigin(track) {
  const [geom] = Object.entries(TRACK_PREFIX).find(([, p]) => track.label.startsWith(p + " ")) ?? [];
  return geom ? `${GEOM_NAMES[geom]}'s ${minus(track.label.slice(TRACK_PREFIX[geom].length + 1))}` : minus(track.label);
}

function renderStations() {
  const e = manifest.energies_kcal;
  $("stations").innerHTML = GEOMS.map((g) => `<button type="button" data-geom="${g}" aria-pressed="false">
    ${manifest.structures?.[g] ? `<span class="plate"><img src="${base}${esc(manifest.structures[g])}" alt=""></span>` : ""}
    <span class="st-name">${GEOM_TITLES[g]}</span><span class="st-e">${num(e[g], 1, true)} kcal/mol</span></button>`).join("");
  $("stations").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => goTo(stationFrame[b.dataset.geom])));
}

function renderViews() {
  const keys = (manifest.key_orbitals ?? []).filter((k) => orbs[k.geometry]);
  if (!keys.length) return;
  $("views").hidden = false;
  $("views").innerHTML = manifest.key_orbitals.map((k, i) => (orbs[k.geometry] ? `<button type="button" data-key="${i}" aria-pressed="false">
    <b>${esc(k.caption)}</b><span>${esc(minus(k.orbital))} of the ${GEOM_NAMES[k.geometry]}</span></button>` : "")).join("");
  $("views").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    const k = manifest.key_orbitals[b.dataset.key];
    choose(k.geometry, levelIndex(k.geometry, minus(k.orbital)));
    goTo(stationFrame[k.geometry]);
  }));
}

/* ---------- Chart: energy profile above, orbital energies below, one shared path axis ---------- */

function niceTicks(lo, hi, about) {
  const raw = (hi - lo) / about;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(Math.round(t / step) * step);
  return out;
}

function levelWindow(geom) {
  const orb = orbs[geom];
  const wanted = (manifest.key_orbitals ?? []).filter((k) => k.geometry === geom).map((k) => levelIndex(geom, minus(k.orbital))).filter((i) => i >= 0);
  const lo = Math.max(0, Math.min(orb.homo - 4, ...wanted));
  const hi = Math.min(orb.energies_ev.length - 1, Math.max(orb.homo + 3, ...wanted));
  return Array.from({ length: hi - lo + 1 }, (_, k) => lo + k);
}

function drawChart() {
  const W = $("chart").clientWidth;
  if (!W || !energies) return;
  const svg = $("chartSvg");
  const focused = document.activeElement?.closest?.("#chartSvg .lvl");
  const refocus = focused && [focused.dataset.geom, focused.dataset.index];
  const small = W < 460;
  const stations = GEOMS.filter((g) => orbs[g]);
  const n = energies.length;
  const ML = 56, MR = 10;
  const HP = small ? 160 : 190, HA = 64, HL = stations.length ? (small ? 250 : 300) : 0, HB = 26;
  const H = HP + HA + HL + HB;
  const axisY = HP + 20;

  // Orbital levels first: their widest row at either end sets how far the path axis is inset.
  const top = HP + HA + 10, bottom = HP + HA + HL - 8;
  const shown = stations.map((g) => ({ g, orb: orbs[g], levels: levelWindow(g), rows: [] }));
  const all = shown.flatMap((s) => s.levels.map((i) => s.orb.energies_ev[i])).concat(path ? path.tracks.flatMap((t) => t.energies_ev) : []);
  const lo = Math.min(...all), hi = Math.max(...all);
  const yL = stations.length ? (e) => top + 6 + (1 - (e - lo) / (hi - lo || 1)) * (bottom - top - 12) : null;
  const gap = 3, barMax = small ? 15 : 22;
  for (const s of shown)
    // Levels closer than 7 px share a row, side by side, as degenerate levels are drawn.
    for (const i of s.levels) {
      const y = yL(s.orb.energies_ev[i]);
      const row = s.rows.at(-1);
      if (row && row.y - y < 7) row.items.push(i);
      else s.rows.push({ y, items: [i] });
    }
  const most = (s) => Math.max(...s.rows.map((r) => r.items.length));
  const widest = Math.max(1, ...shown.filter((s) => s.g !== "ts").map(most));
  const PAD = Math.max(20, (widest * (barMax + gap)) / 2 + 6);
  const x0 = ML + PAD, x1 = W - MR - PAD;
  const x = (f) => x0 + (f / (n - 1)) * (x1 - x0);

  // Profile
  const eMin = Math.min(...energies), eMax = Math.max(...energies);
  const span = eMax - eMin || 1;
  const yP = (v) => 30 + (1 - (v - eMin) / span) * (HP - 30 - 16);
  const curve = energies.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${yP(v).toFixed(1)}`).join("");
  const pTicks = niceTicks(eMin, eMax, small ? 3 : 4);
  let out = `<g class="profile">
    <text class="axis-title" transform="translate(12 ${(HP + 14) / 2}) rotate(-90)" text-anchor="middle">Energy (kcal/mol)</text>
    <line class="axis" x1="${ML}" y1="14" x2="${ML}" y2="${axisY}"/>
    ${pTicks.map((t) => `<line class="axis" x1="${ML - 4}" x2="${ML}" y1="${yP(t)}" y2="${yP(t)}"/><text class="tick" x="${ML - 7}" y="${yP(t) + 4}" text-anchor="end">${num(t, 0)}</text>`).join("")}
    <line class="zero" x1="${ML}" x2="${W - MR}" y1="${yP(0)}" y2="${yP(0)}"/>
    <path class="curve" d="${curve}"/>
    ${GEOMS.map((g) => {
      const f = stationFrame[g], above = g !== "product" || energies[f] >= 0;
      return `<circle class="mark" cx="${x(f)}" cy="${yP(energies[f])}" r="3.5"/>
        <text class="value" x="${x(f)}" y="${yP(energies[f]) + (above ? -10 : 18)}" text-anchor="middle">${num(energies[f], 1, g !== "reactant")}${g === "ts" ? "‡" : ""}</text>`;
    }).join("")}
  </g>
  <g class="pathaxis">
    <line class="axis" x1="${ML}" x2="${W - MR}" y1="${axisY}" y2="${axisY}"/>
    ${path ? path.frames.map((f, k) => `<line class="sample${prep?.done[k] ? " ready" : ""}" data-sample="${k}" x1="${x(f)}" x2="${x(f)}" y1="${axisY}" y2="${axisY + 5}"/>`).join("") : ""}
    ${GEOMS.map((g) => `<line class="axis" x1="${x(stationFrame[g])}" x2="${x(stationFrame[g])}" y1="${axisY}" y2="${axisY + 7}"/>
      <text class="station" x="${x(stationFrame[g])}" y="${axisY + 30}" text-anchor="middle">${small || g === "ts" ? GEOM_SHORT[g] : GEOM_TITLES[g]}</text>`).join("")}
  </g>`;

  // Orbital energies
  if (stations.length) {
    const spacing = Math.min(...stations.slice(1).map((g, k) => x(stationFrame[g]) - x(stationFrame[stations[k]])), 2 * PAD + 40);
    out += `<g class="levels">
      <text class="axis-title" transform="translate(12 ${(top + bottom) / 2}) rotate(-90)" text-anchor="middle">Orbital energy (eV)</text>
      <line class="axis" x1="${ML}" y1="${top}" x2="${ML}" y2="${bottom}"/>
      ${niceTicks(lo, hi, 5).map((t) => `<line class="axis" x1="${ML - 4}" x2="${ML}" y1="${yL(t)}" y2="${yL(t)}"/><text class="tick" x="${ML - 7}" y="${yL(t) + 4}" text-anchor="end">${num(t, 0)}</text>`).join("")}
      ${(path?.tracks ?? []).map((t, ti) => {
        const d = t.energies_ev.map((e, k) => `${k ? "L" : "M"}${x(path.frames[k]).toFixed(1)},${yL(e).toFixed(1)}`).join("");
        const sel = ti === state.track;
        return `<g class="trk${sel ? " sel" : ""}${t.anchor == null ? " frontier" : ""}" data-track="${ti}"><path class="hit" d="${d}"/><path class="line" d="${d}"/><title>${esc(minus(t.label))} along the path</title></g>`;
      }).join("")}`;
    for (const s of shown) {
      const { g, orb, rows } = s;
      const bar = Math.max(6, Math.min(barMax, (spacing - 6 - (most(s) - 1) * gap) / most(s)));
      const cx = x(stationFrame[g]);
      out += `<g class="col" data-col="${g}" role="radiogroup" aria-label="Orbital levels of the ${GEOM_NAMES[g]}">`;
      for (const row of rows) {
        const width = row.items.length * bar + (row.items.length - 1) * gap;
        row.items.forEach((i, k) => {
          const xa = cx - width / 2 + k * (bar + gap), y = yL(orb.energies_ev[i]);
          const label = orbitalLabel(i, orb.homo);
          const sel = state.track >= 0 ? path.tracks[state.track].indices[sampleOf(g)] === i : label === state.label;
          const occ = orb.occupations[i] > 0;
          const next = stations[stations.indexOf(g) + 1];
          const right = next ? x(stationFrame[next]) - cx > 120 : false;
          out += `<g class="lvl ${occ ? "occ" : "virt"}${sel ? " sel" : ""}" role="radio" aria-checked="${sel}" tabindex="${sel ? 0 : -1}"
            data-geom="${g}" data-index="${i}" aria-label="${label} of the ${GEOM_NAMES[g]}, ${num(orb.energies_ev[i], 2)} eV, ${occ ? "filled" : "empty"}">
            <rect class="hit" x="${xa - gap / 2}" y="${y - 7}" width="${bar + gap}" height="14"/>
            ${sel ? `<line class="half pos" x1="${xa}" x2="${xa + bar / 2}" y1="${y}" y2="${y}"/><line class="half neg" x1="${xa + bar / 2}" x2="${xa + bar}" y1="${y}" y2="${y}"/>`
              : `<line class="bar" x1="${xa}" x2="${xa + bar}" y1="${y}" y2="${y}"/>`}
            <text class="lvl-label" x="${right ? cx + width / 2 + 6 : cx - width / 2 - 6}" y="${y + 4}" text-anchor="${right ? "start" : "end"}">${label} ${num(orb.energies_ev[i], 1)}</text></g>`;
        });
      }
      out += "</g>";
    }
    out += `${(path?.tracks ?? []).map((_, ti) => `<circle class="trk-dot" data-dot="${ti}" r="3"/>`).join("")}</g>`;
  }
  out += `<text class="axis-title" x="${(ML + W - MR) / 2}" y="${H - 6}" text-anchor="middle">Reaction path (IRC)</text>
    <g class="cursor"><line id="cursorLine" y2="${H - HB}"/><circle id="cursorDot" r="4.5"/><text id="cursorValue" class="value"></text></g>`;

  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("height", H);
  svg.innerHTML = out;
  geo = { x, yP, yL, x0, x1, n };
  $("frame").style.cssText = `left:${x0 - 12}px;width:${x1 - x0 + 24}px;top:${axisY - 12}px`;
  $("play").style.top = `${axisY - 17}px`;
  if (refocus) svg.querySelector(`.lvl[data-geom="${refocus[0]}"][data-index="${refocus[1]}"]`)?.focus();
  updateCursor();
}

function updateCursor() {
  if (!geo) return;
  const cx = geo.x(state.frame), e = energies[state.frame];
  const geom = stationAt(state.frame);
  $("frame").value = state.frame;
  $("frame").setAttribute("aria-valuetext", `${geom ? GEOM_TITLES[geom] : `Step ${state.frame + 1} of ${geo.n}`}, ${num(e)} kcal/mol`);
  $("cursorLine").setAttribute("x1", cx);
  $("cursorLine").setAttribute("x2", cx);
  $("cursorLine").setAttribute("y1", geo.yP(e));
  $("cursorDot").setAttribute("cx", cx);
  $("cursorDot").setAttribute("cy", geo.yP(e));
  const value = $("cursorValue");
  value.textContent = geom ? "" : num(e, 1, true);
  const left = cx > (geo.x0 + geo.x1) / 2;
  value.setAttribute("x", cx + (left ? -9 : 9));
  value.setAttribute("y", geo.yP(e) - 8);
  value.setAttribute("text-anchor", left ? "end" : "start");
  $("chartSvg").querySelectorAll(".col").forEach((c) => c.classList.toggle("here", c.dataset.col === geom));
  if (!path) return;
  // Each followed orbital's energy at the cursor, interpolated between sampled frames.
  let k = path.frames.findIndex((f) => f >= state.frame);
  if (k < 0) k = path.frames.length - 1;
  const a = Math.max(0, k - 1), fa = path.frames[a], fb = path.frames[k];
  const t = fb === fa ? 0 : Math.min(1, Math.max(0, (state.frame - fa) / (fb - fa)));
  path.tracks.forEach((trk, ti) => {
    const dot = $("chartSvg").querySelector(`[data-dot="${ti}"]`);
    if (!dot) return;
    dot.setAttribute("cx", cx);
    dot.setAttribute("cy", geo.yL(trk.energies_ev[a] + (trk.energies_ev[k] - trk.energies_ev[a]) * t));
    dot.classList.toggle("sel", ti === state.track);
  });
}

/* ---------- Playback ---------- */

let raf = 0, timer = 0, pausedAt = -1;

function play() {
  if (prep && prep.ready < prep.done.length) {
    state.waiting = true;
    updatePlay();
    return;
  }
  state.waiting = false;
  state.playing = true;
  updatePlay();
  const n = energies.length;
  // Play the whole path from the reactant, unless resuming where it was paused.
  if (state.frame !== pausedAt || state.frame >= n - 1) state.frame = 0;
  pausedAt = -1;
  if (reducedMotion()) {
    // No continuous motion: step through a few structures instead.
    const stops = [...new Set(Array.from({ length: 7 }, (_, i) => Math.round((i * (n - 1)) / 6)).concat(stationFrame.ts))].sort((a, b) => a - b);
    timer = setInterval(() => {
      const next = stops.find((f) => f > state.frame);
      if (next === undefined) return stop();
      state.frame = next;
      render();
      if (next === n - 1) stop();
    }, 900);
    return;
  }
  const from = state.frame, began = performance.now(), duration = 6500;
  const tick = (now) => {
    const frame = Math.min(n - 1, Math.round(from + ((now - began) / duration) * (n - 1)));
    if (frame !== state.frame) { state.frame = frame; render(); }
    if (frame >= n - 1) stop();
    else raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

function stop() {
  cancelAnimationFrame(raf);
  clearInterval(timer);
  state.playing = state.waiting = false;
  updatePlay();
}

function updatePlay() {
  const b = $("play");
  b.classList.toggle("playing", state.playing);
  b.classList.toggle("waiting", state.waiting);
  b.setAttribute("aria-label", state.playing ? "Pause" : state.waiting ? "Preparing the orbital along the path" : "Play the reaction path");
  $("chartNote").textContent = state.waiting
    ? `Preparing the orbital along the path: ${prep.ready} of ${prep.done.length} structures.`
    : path ? "Lines follow single orbitals along the path. Choose a line or a level, then play to watch that orbital change."
    : "Orbitals are calculated at the reactant, transition state and product.";
}

/* ---------- Events ---------- */

function wire() {
  updatePlay();
  $("frame").max = energies.length - 1;
  $("frame").addEventListener("input", (e) => goTo(Number(e.target.value)));
  $("play").addEventListener("click", () => {
    if (!state.playing && !state.waiting) return play();
    stop();
    pausedAt = state.frame;
  });
  $("iso").addEventListener("input", (e) => {
    state.iso = Number(e.target.value);
    $("isoValue").textContent = state.iso.toFixed(3);
    render();
  });
  $("iso").addEventListener("change", () => { stop(); prepare(); drawChart(); });
  $("resetView").addEventListener("click", () => { stage.fit(frames[stationFrame.ts], manifest.reacting_atoms); stage.render(); });
  $("touchToggle").addEventListener("click", (e) => {
    const on = e.currentTarget.getAttribute("aria-pressed") !== "true";
    e.currentTarget.setAttribute("aria-pressed", String(on));
    $("viewer").classList.toggle("touch-on", on);
  });
  onThemeChange(() => { stage.retheme(); stage.render(); });

  const svg = $("chartSvg");
  const pick = (el) => {
    const lvl = el.closest(".lvl"), trk = el.closest(".trk");
    if (lvl) { choose(lvl.dataset.geom, Number(lvl.dataset.index)); goTo(stationFrame[lvl.dataset.geom]); }
    else if (trk) { setTrack(Number(trk.dataset.track)); goTo(state.frame); }
    return Boolean(lvl || trk);
  };
  const frameAt = (clientX) => {
    const px = clientX - svg.getBoundingClientRect().left;
    return Math.round(Math.min(1, Math.max(0, (px - geo.x0) / (geo.x1 - geo.x0))) * (geo.n - 1));
  };
  let dragging = false;
  svg.addEventListener("pointerdown", (e) => {
    if (e.button || e.target.closest(".lvl, .trk")) return;
    dragging = true;
    svg.setPointerCapture(e.pointerId);
    goTo(frameAt(e.clientX));
  });
  svg.addEventListener("pointermove", (e) => { if (dragging) goTo(frameAt(e.clientX)); });
  for (const type of ["pointerup", "pointercancel"]) svg.addEventListener(type, () => { dragging = false; });
  svg.addEventListener("click", (e) => pick(e.target));
  svg.addEventListener("keydown", (e) => {
    const lvl = e.target.closest(".lvl");
    if (!lvl) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(lvl); return; }
    const step = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    const cols = GEOMS.filter((g) => orbs[g]);
    const geom = cols[cols.indexOf(lvl.dataset.geom) + step[0]] ?? lvl.dataset.geom;
    // Up and down move by energy; left and right keep the same label in the next structure.
    const label = orbitalLabel(Number(lvl.dataset.index) + step[1], orbs[lvl.dataset.geom].homo);
    const index = levelIndex(geom, label);
    const target = svg.querySelector(`.lvl[data-geom="${geom}"][data-index="${index}"]`);
    if (!target) return;
    choose(geom, index);
    goTo(stationFrame[geom]);
    svg.querySelector(`.lvl[data-geom="${geom}"][data-index="${index}"]`)?.focus();
  });
}

main().catch((err) => {
  $("title").textContent = "This reaction did not load";
  $("summary").innerHTML = `${esc(err.message)}. Check the link, or go back to the <a href="./">list of reactions</a>.`;
});
