// The interactive parts of a reaction page. The page itself (text, figures, files) is built by
// src/pages/reactions/[id].astro; this adds the figure menus, the zip and the 3D explorer.
import { atomShare, orbitalLabel } from "./orbitals.js";
import { cached, cancelBackground, orbitalMesh } from "./orbital-client.js";
import { GEOMS, GEOM_NAMES, GEOM_TITLES, dataUrl, esc, letter, minus, niceTicks, num } from "./chem.js";
import { onThemeChange, reducedMotion, sizeDrawing, zoomDrawing } from "./dom.js";
import { createStage, createView, PAIRS } from "./stage.js";
import { figureMenu, saveBlob } from "./figmenu.js";

const $ = (id) => document.getElementById(id);
const GEOM_SHORT = { reactant: "R", ts: "TS‡", product: "P" };
const TRACK_PREFIX = { reactant: "Reactant", ts: "TS", product: "Product" };
const list = (items) => (items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

const id = $("reaction").dataset.id;
const file = (name) => dataUrl(id, name);
// `mode` chooses localized orbitals (`ibos`, indices into ibo.ibos, several at once) or one
// canonical orbital (`track`, index into path.tracks, or -1 for none).
const state = { frame: 0, mode: "mo", ibos: new Set(), track: -1, iso: 0.04, playing: false, waiting: false };
let manifest, frames, energies, stationFrame, path, ibo, stage, prep, geo;
// Localized orbitals get one panel each (ibo index -> { el, stage }), all turned and zoomed by one view.
const view = createView(), panels = new Map();
const MAX_PANELS = 6;
const NARROW = matchMedia("(max-width: 559px)");

const json = async (name) => {
  const r = await fetch(file(name));
  if (!r.ok) throw new Error(`${name} did not load (HTTP ${r.status})`);
  return r.json();
};

async function main() {
  figures();
  manifest = await json("manifest.json");
  const xyz = await (await fetch(file("irc.xyz"))).text();
  frames = parseXyz(xyz).slice(0, manifest.irc_kcal.length);
  energies = manifest.irc_kcal.slice(0, frames.length);
  stationFrame = { reactant: 0, ts: energies.indexOf(Math.max(...energies)), product: energies.length - 1 };
  if (manifest.path_orbitals) path = await json(manifest.path_orbitals).catch(() => null);
  if (manifest.ibo_path) ibo = await json(manifest.ibo_path).catch(() => null);
  if (ibo) {
    // Start with the three localized orbitals that change most.
    state.mode = "ibo";
    ibo.ibos.map((o, i) => [Math.abs(o.delta_population ?? 0), i]).sort((a, b) => b[0] - a[0]).slice(0, 3).forEach(([, i]) => state.ibos.add(i));
  }

  $("explore").hidden = false;
  stage = createStage($("viewer"), view);
  renderStations();
  renderTracks();
  renderIbos();
  wire();

  // Start on the transition-state orbital the page discusses.
  const first = manifest.key_orbitals?.find((k) => k.geometry === "ts") ?? manifest.key_orbitals?.[0];
  state.frame = stationFrame[first?.geometry ?? "ts"];
  state.track = first ? trackOf(first) : path?.tracks.length ? 0 : -1;
  stage.fit(frames[stationFrame.ts], manifest.reacting_atoms);
  new ResizeObserver(drawChart).observe($("chart"));
  NARROW.addEventListener("change", syncPanels);
  prepare();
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

/* ---------- Figures and files ---------- */

const FORMATS = [["svg", "SVG"], ["png", "PNG"], ["mp4", "MP4 video"], ["gif", "GIF"], ["poster", "Still picture (PNG)"], ["rsk", "ReShiki file (.rsk)"]];
const fileItems = (files) => FORMATS.filter(([k]) => files[k]).map(([k, label]) => ({ label, href: file(files[k]), download: files[k] }));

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

// Menus on the figures the page was built with, the live zoom, and the zip of every file.
function figures() {
  for (const frame of document.querySelectorAll("[data-drawing]")) {
    const files = JSON.parse(frame.dataset.drawing), alt = frame.dataset.alt;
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
  for (const el of document.querySelectorAll("[data-motion]")) {
    if (reducedMotion()) el.querySelector("video")?.removeAttribute("loop");
    figureMenu(el, () => fileItems(JSON.parse(el.dataset.motion)), el.dataset.alt);
  }
  for (const el of document.querySelectorAll("[data-irc]")) {
    const svg = el.innerHTML, schematic = el.dataset.schematic;
    figureMenu(el, () => [
      { label: "SVG", run: () => saveBlob(new Blob([svg], { type: "image/svg+xml" }), `${id}-irc.svg`) },
      { label: "PNG", run: async () => saveBlob(await png(svg), `${id}-irc.png`) },
      { label: "Path structures (irc.xyz)", href: file("irc.xyz"), download: "irc.xyz" },
      ...(schematic ? [{ label: "ReShiki's schematic profile (.rsk)", href: file(schematic), download: schematic }] : []),
    ], "energy along the reaction path");
  }

  $("zipAll").addEventListener("click", async (ev) => {
    const button = ev.currentTarget;
    button.disabled = true;
    $("zipNote").textContent = "Collecting the files…";
    try {
      const { zip } = await import("./zip.js");
      const entries = await Promise.all(JSON.parse($("reaction").dataset.zip).map(async (name) => {
        const r = await fetch(file(name));
        if (!r.ok) throw new Error(name);
        return { name: `${id}/${name}`, bytes: new Uint8Array(await r.arrayBuffer()) };
      }));
      saveBlob(zip(entries), `${id}.zip`);
      $("zipNote").textContent = "";
    } catch (err) {
      $("zipNote").textContent = `${err.message} did not download. Try the single files below.`;
    }
    button.disabled = false;
  });
}

/* ---------- Selection ---------- */

const stationAt = (frame) => GEOMS.find((g) => stationFrame[g] === frame) ?? null;

// The followed orbital for a key orbital ({ geometry, orbital }): tracks are labelled
// "Reactant LUMO", "TS HOMO−1", …, and a merged track lists the labels it replaces in `also`.
function trackOf(key) {
  if (!path) return -1;
  const label = `${TRACK_PREFIX[key.geometry]} ${minus(key.orbital)}`;
  return path.tracks.findIndex((t) => minus(t.label) === label || t.also?.some((l) => minus(l) === label));
}

// IRC frame index of each structure the current kind of orbital was computed at.
const samples = () => (state.mode === "ibo" ? ibo.frames.map((f) => f.frame) : path?.frames ?? []);

function nearestSample(frame) {
  const at = samples();
  let best = 0;
  at.forEach((f, k) => { if (Math.abs(f - frame) < Math.abs(at[best] - frame)) best = k; });
  return best;
}

// The surfaces to draw at one sampled structure: each selected localized orbital, or the followed one.
function jobsAt(sample) {
  if (state.mode === "ibo") return [...state.ibos].sort((a, b) => a - b).map((i) => ({ url: file(manifest.ibo_path), ibo: i, sample, iso: state.iso }));
  return state.track >= 0 ? [{ url: file(manifest.path_orbitals), track: state.track, sample, iso: state.iso }] : [];
}

function setTrack(ti) {
  if (ti === state.track) return;
  stop();
  state.track = ti;
  prepare();
  drawChart();
}

function setMode(mode) {
  if (mode === state.mode || (mode === "ibo" ? !ibo : !path)) return;
  stop();
  state.mode = mode;
  $("ibos").hidden = mode !== "ibo";
  $("tracks").hidden = mode !== "mo" || !path?.tracks.length;
  document.querySelectorAll("#modes button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
  prepare();
  drawChart();
  render();
}

function goTo(frame) {
  stop();
  state.frame = frame;
  render();
}

// Compute the selected orbitals at every sampled structure ahead of playback.
function prepare() {
  cancelBackground();
  prep = null;
  if (!jobsAt(0).length) return;
  const p = (prep = { done: samples().map(() => false), ready: 0 });
  p.done.forEach((_, k) =>
    Promise.all(jobsAt(k).map((job) => orbitalMesh(job))).then((meshes) => {
      if (prep !== p || meshes.includes(null)) return;
      p.done[k] = true;
      p.ready++;
      $("chartSvg").querySelector(`[data-sample="${k}"]`)?.classList.add("ready");
      if (state.waiting) (p.ready === p.done.length ? play : updatePlay)();
    }).catch(() => {}));
}

/* ---------- Rendering ---------- */

let wanted = "";

function render() {
  const jobs = samples().length ? jobsAt(nearestSample(state.frame)) : [];
  const sample = jobs.length ? jobs[0].sample : -1;
  // Localized orbitals come from ReShiki's own IRC run: draw the structure they were computed on.
  const atoms = state.mode === "ibo" && sample >= 0 ? ibo.frames[sample].atoms : frames[state.frame];
  syncPanels();
  const panelled = state.mode === "ibo" && jobs.length > 0;
  const stages = panelled ? jobs.map((job) => panels.get(job.ibo).stage) : [stage];
  stages.forEach((s) => s.setAtoms(atoms, manifest.changing_bonds ?? []));
  const key = JSON.stringify(jobs);
  wanted = key;
  // Each localized orbital in its own panel, in its own colour pair; a canonical orbital in the two phase colours.
  const show = (meshes) => {
    if (panelled) meshes.forEach((mesh, i) => stages[i].setSurfaces([{ mesh, pair: jobs[i].ibo }]));
    else stage.setSurfaces(meshes.map((mesh) => ({ mesh })));
  };
  const ready = jobs.map(cached);
  if (ready.every(Boolean)) {
    show(ready);
    $("status").textContent = "";
  } else {
    // The surfaces of a neighbouring frame stay up until these arrive.
    $("status").textContent = "Drawing the orbital…";
    Promise.all(jobs.map((job) => orbitalMesh(job, { urgent: true }))).then((meshes) => {
      if (wanted !== key || meshes.includes(null)) return;
      show(meshes);
      stages.forEach((s) => s.render());
      $("status").textContent = "";
    }).catch((err) => { if (wanted === key) $("status").textContent = `The orbital could not be drawn (${err.message}).`; });
  }
  stages.forEach((s) => s.render());
  renderReadout(sample);
  updateCursor();
  const geom = stationAt(state.frame);
  document.querySelectorAll("#stations button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.geom === geom)));
  document.querySelectorAll("#tracks button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.track) === state.track)));
  $("isoControl").hidden = !jobs.length;
}

// One panel per ticked localized orbital, in list order; the single viewer for canonical orbitals.
function syncPanels() {
  const want = state.mode === "ibo" ? [...state.ibos].sort((a, b) => a - b) : [];
  for (const [i, panel] of panels) if (!want.includes(i)) { panel.stage.dispose(); panel.el.remove(); panels.delete(i); }
  const grid = $("iboGrid");
  want.forEach((i, k) => {
    let panel = panels.get(i);
    if (!panel) {
      const el = document.createElement("div");
      el.className = "ibo-panel";
      el.innerHTML = `<p class="ibo-label">${swatch(i)}${esc(ibo.ibos[i].name)}</p>`;
      panel = { el, stage: createStage(el, view) };
      panels.set(i, panel);
    }
    if (grid.children[k] !== panel.el) grid.insertBefore(panel.el, grid.children[k] ?? null); // list order
  });
  // One column on a phone: three side by side would each be too small to read.
  const n = want.length, cols = Math.min(n, NARROW.matches ? 1 : 3), rows = Math.ceil(n / cols);
  grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  // Square panels: the frame takes the grid's shape (within its maximum height).
  $("viewer").closest(".viewer-frame").style.aspectRatio = n > 1 ? `${cols} / ${rows}` : "";
  grid.hidden = !n;
  $("viewer").hidden = n > 0;
}

// "Reactant LUMO" -> "the reactant's LUMO"
function originOf(label) {
  const [geom] = Object.entries(TRACK_PREFIX).find(([, p]) => label.startsWith(p + " ")) ?? [];
  return geom ? `the ${GEOM_NAMES[geom]}'s ${minus(label.slice(TRACK_PREFIX[geom].length + 1))}` : `the ${minus(label)}`;
}
const trackOrigin = (track) => originOf(track.label);

function renderReadout(sample) {
  const where = stationAt(state.frame);
  const place = where ? `the ${GEOM_NAMES[where]}` : `the path, step ${state.frame + 1} of ${energies.length}`;
  let html;
  if (state.mode === "ibo") {
    const shown = [...state.ibos].sort((a, b) => a - b);
    html = `<p class="ro-name"><b>${shown.length ? "Localized orbitals" : where ? GEOM_TITLES[where] : "On the path"}</b>${shown.length ? ` at ${place}` : ""}</p>
      <p class="ro-meta">${num(energies[state.frame], 1, true)} kcal/mol relative to the reactant</p>
      <p class="ro-caption">${shown.map((i) => `<span class="ro-ibo">${swatch(i)}${esc(ibo.ibos[i].name)}</span>`).join("")}</p>`;
  } else if (sample < 0) {
    html = `<p class="ro-name"><b>${where ? GEOM_TITLES[where] : "On the path"}</b>${where ? "" : `, step ${state.frame + 1} of ${energies.length}`}</p>
      <p class="ro-meta">${num(energies[state.frame], 1, true)} kcal/mol relative to the reactant</p>`;
  } else {
    const track = path.tracks[state.track];
    const index = track.indices[sample];
    const share = atomShare(path.shells, track.coefficients[sample], new Set(manifest.reacting_atoms));
    // A followed orbital's caption describes it at the structure it was followed from.
    const away = track.anchor != null && track.anchor !== sample;
    html = `<p class="ro-name"><b>${orbitalLabel(index, path.homo)}</b> of ${place}</p>
      <p class="ro-meta">${num(track.energies_ev[sample], 2)} eV, ${index <= path.homo ? "filled" : "empty"}</p>
      <p class="ro-caption">${away ? `Followed along the path from ${esc(trackOrigin(track))}: ` : ""}${esc(track.caption)}</p>
      <p>${Math.round(share * 100)}% of its weight sits on the atoms whose bonds change.</p>`;
  }
  if ($("readout").innerHTML !== html) $("readout").innerHTML = html;
}

function renderStations() {
  const e = manifest.energies_kcal;
  $("stations").innerHTML = GEOMS.map((g) => `<button type="button" data-geom="${g}" aria-pressed="false">
    <span class="st-name">${GEOM_TITLES[g]}</span><span class="st-e">${num(e[g], 1, true)} kcal/mol</span></button>`).join("");
  $("stations").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => goTo(stationFrame[b.dataset.geom])));
}

// HOMO and LUMO follow energy order; the others follow one orbital's character.
const byCharacter = (t) => t.anchor != null;
// A short chemical name for a line's end: the caption up to its first comma, colon or bracket.
const shortName = (t) => (byCharacter(t) ? t.caption.split(/[,:]| \(/)[0].trim() : minus(t.label));
const aliases = (t) => (t.also?.length ? `; it is also ${list(t.also.map(originOf))} at every frame` : "");

function renderTracks() {
  if (!path?.tracks.length) { $("tracks").hidden = true; return; }
  $("tracks").innerHTML = path.tracks.map((t, i) => `<button type="button" data-track="${i}" aria-pressed="false">
    <svg class="swatch${byCharacter(t) ? " character" : ""}" viewBox="0 0 28 10" aria-hidden="true"><line x1="1" x2="27" y1="5" y2="5"/></svg>
    <span><b><i>${letter(i)}</i> ${esc(byCharacter(t) ? t.caption : minus(t.label))}</b>
    <span>${byCharacter(t) ? `Followed by character from ${esc(trackOrigin(t))}${esc(aliases(t))}` : esc(t.caption)}</span></span></button>`).join("");
  $("tracks").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    const ti = Number(b.dataset.track), t = path.tracks[ti];
    setTrack(ti);
    // A character track is described at the structure it starts from: go there.
    if (byCharacter(t)) goTo(path.frames[t.anchor]);
    else render();
  }));
}

// Localized orbitals: tick several to watch them change together along the path.
const swatch = (i) => {
  const [a, b] = PAIRS[i % PAIRS.length].map((c) => `rgb(${c.join()})`);
  return `<i class="sw" style="background:linear-gradient(90deg, ${a} 50%, ${b} 50%)"></i>`;
};
const atomName = (i) => `${frames[0][i].el}${i + 1}`;

function renderIbos() {
  $("modes").hidden = !(ibo && path?.tracks.length);
  $("ibos").hidden = state.mode !== "ibo";
  $("tracks").hidden = state.mode !== "mo" || !path?.tracks.length;
  if (!ibo) return;
  $("ibos").innerHTML = ibo.ibos.map((o, i) => {
    const s = o.sparkline ?? [], lo = Math.min(...s), hi = Math.max(...s);
    const points = s.map((v, k) => `${(2 + (k / (s.length - 1 || 1)) * 76).toFixed(1)},${(20 - ((v - lo) / (hi - lo || 1)) * 16).toFixed(1)}`).join(" ");
    return `<label><input type="checkbox" data-ibo="${i}"${state.ibos.has(i) ? " checked" : ""}>${swatch(i)}
      <span class="ibo-name"><b>${esc(o.name)}</b><span>${esc((o.atoms ?? []).map(atomName).join("–"))}</span></span>
      <svg class="spark" viewBox="0 0 80 24" aria-hidden="true"><polyline points="${points}"/><line data-spark="${i}" y1="2" y2="22"/></svg>
      <span class="ibo-delta">${o.delta_population == null ? "" : `${num(o.delta_population, 2, true)} e`}</span></label>`;
  }).join("");
  // Orbitals that gain or lose less than 0.1 e are bystanders: hide them behind a button.
  const quiet = ibo.ibos.flatMap((o, i) => Math.abs(o.delta_population ?? 0) < 0.1 ? [i] : []);
  if (quiet.length && quiet.length < ibo.ibos.length) {
    quiet.forEach((i) => $("ibos").querySelector(`[data-ibo="${i}"]`).closest("label").classList.add("quiet"));
    $("ibos").insertAdjacentHTML("beforeend", `<button type="button" class="linklike ibo-more" aria-expanded="false">Show ${quiet.length} orbitals that barely change</button>`);
    const more = $("ibos").querySelector(".ibo-more");
    more.addEventListener("click", () => {
      const all = $("ibos").classList.toggle("all");
      more.setAttribute("aria-expanded", String(all));
      more.textContent = all ? "Show only the orbitals that change" : `Show ${quiet.length} orbitals that barely change`;
    });
  }
  $("ibos").querySelectorAll("input").forEach((box) => box.addEventListener("change", () => {
    if (box.checked && state.ibos.size >= MAX_PANELS) {
      box.checked = false;
      $("chartNote").textContent = `Up to ${MAX_PANELS} localized orbitals at once: untick one first.`;
      return;
    }
    stop();
    state.ibos[box.checked ? "add" : "delete"](Number(box.dataset.ibo));
    prepare();
    drawChart();
    render();
  }));
}

/* ---------- Chart: ReShiki-style energy profile above, followed orbitals below, one path axis ---------- */

function drawChart() {
  const W = $("chart").clientWidth;
  if (!W || !energies) return;
  const small = W < 460;
  const tracks = state.mode === "mo" ? path?.tracks ?? [] : [];
  const n = energies.length;
  const ML = 52, MR = tracks.length ? (small ? 26 : 132) : 12, PAD = small ? 20 : 28;
  const HP = small ? 190 : 220, HA = 46, HL = tracks.length ? (small ? 190 : 220) : 0, HB = 24;
  const H = HP + HA + HL + HB;
  const x0 = ML + PAD, x1 = W - MR - PAD;
  const x = (f) => x0 + (f / (n - 1)) * (x1 - x0);
  const axisY = HP + 22;
  const axis = (ticks, y, top, bottom, title) => `<text class="axis-title" transform="translate(11 ${(top + bottom) / 2}) rotate(-90)" text-anchor="middle">${title}</text>
    <line class="axis" x1="${ML}" y1="${top}" x2="${ML}" y2="${bottom}"/>
    ${ticks.map((t) => `<line class="axis" x1="${ML - 5}" x2="${ML}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${ML - 8}" y="${y(t) + 4}" text-anchor="end">${num(t, 0)}</text>`).join("")}`;

  // Energy profile, drawn as ReShiki draws it: a level bar at R, TS‡ and P and the IRC curve between.
  const pTicks = niceTicks(Math.min(...energies), Math.max(...energies), 3);
  const pLo = Math.min(...energies, ...pTicks), pHi = Math.max(...energies, ...pTicks);
  const yP = (v) => 30 + (1 - (v - pLo) / (pHi - pLo || 1)) * (HP - 30 - 26);
  const curve = energies.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${yP(v).toFixed(1)}`).join("");
  const bar = small ? 13 : 18;
  let out = `<g class="profile">${axis(pTicks, yP, yP(pHi), yP(pLo), "ΔE (kcal/mol)")}
    <text class="method" x="${ML + 6}" y="${yP(pHi) + 12}">${esc(manifest.level.split(",")[0])}</text>
    <path class="curve" d="${curve}"/>
    ${GEOMS.map((g) => {
      const f = stationFrame[g], y = yP(energies[f]), above = g === "ts" || (g === "reactant" && energies[f] >= energies[stationFrame.product]);
      return `<line class="level" x1="${x(f) - bar}" x2="${x(f) + bar}" y1="${y}" y2="${y}"/>
        <text class="level-label" x="${x(f)}" y="${y + (above ? -9 : 19)}" text-anchor="middle">${GEOM_SHORT[g]} ${num(energies[f])}</text>`;
    }).join("")}
  </g>
  <g class="pathaxis">
    <line class="axis" x1="${x0 - PAD}" x2="${x1 + PAD}" y1="${axisY}" y2="${axisY}"/>
    ${samples().length ? samples().map((f, k) => `<line class="sample${prep?.done[k] ? " ready" : ""}" data-sample="${k}" x1="${x(f)}" x2="${x(f)}" y1="${axisY}" y2="${axisY + 5}"/>`).join("") : ""}
    <text class="axis-title" x="${(x0 + x1) / 2}" y="${H - 6}" text-anchor="middle">Reaction path (IRC step)</text>
  </g>`;

  // Followed orbitals: solid in energy order, dashed by character, as in ReShiki's correlation diagram.
  let yL = null;
  if (tracks.length) {
    const top = HP + HA + 8, bottom = HP + HA + HL - 6;
    const all = tracks.flatMap((t) => t.energies_ev);
    const ticks = niceTicks(Math.min(...all), Math.max(...all), 4);
    const lo = Math.min(...all, ...ticks), hi = Math.max(...all, ...ticks);
    yL = (e) => top + 6 + (1 - (e - lo) / (hi - lo || 1)) * (bottom - top - 12);
    // End labels, pushed apart where lines finish close together.
    const ends = tracks.map((t, i) => ({ i, y: yL(t.energies_ev.at(-1)) })).sort((a, b) => a.y - b.y);
    for (let k = 1; k < ends.length; k++) ends[k].y = Math.max(ends[k].y, ends[k - 1].y + 14);
    out += `<g class="levels">${axis(ticks, yL, top, bottom, "Orbital energy (eV)")}
      ${tracks.map((t, i) => {
        const d = t.energies_ev.map((e, k) => `${k ? "L" : "M"}${x(path.frames[k]).toFixed(1)},${yL(e).toFixed(1)}`).join("");
        const end = ends.find((e) => e.i === i).y, last = yL(t.energies_ev.at(-1));
        const name = shortName(t);
        return `<g class="trk${i === state.track ? " sel" : ""}${byCharacter(t) ? " character" : ""}" data-track="${i}">
          <path class="hit" d="${d}"/><path class="line" d="${d}"/>
          <path class="leader" d="M${x1 + 3},${last} L${x1 + PAD - 4},${end}"/>
          <text class="trk-label" x="${x1 + PAD}" y="${end + 4}"><tspan class="trk-letter">${letter(i)}</tspan>${small ? "" : ` ${esc(name.length > 19 ? name.slice(0, 18) + "…" : name)}`}</text></g>`;
      }).join("")}
      ${tracks.map((_, i) => `<circle class="trk-dot" data-dot="${i}" r="3"/>`).join("")}</g>`;
  }
  out += `<g class="cursor"><line id="cursorLine" y2="${H - HB}"/><circle id="cursorDot" r="4.5"/><text id="cursorValue" class="value"></text><text id="cursorOrbital" class="value"></text></g>`;

  const svg = $("chartSvg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("height", H);
  svg.innerHTML = out;
  geo = { x, yP, yL, x0, x1, n };
  $("frame").style.cssText = `left:${x0 - 12}px;width:${x1 - x0 + 24}px;top:${axisY - 12}px`;
  $("play").style.top = `${axisY - 17}px`;
  updateCursor();
}

function updateCursor() {
  if (!geo) return;
  const cx = geo.x(state.frame), e = energies[state.frame];
  const geom = stationAt(state.frame);
  const left = cx > (geo.x0 + geo.x1) / 2;
  const place = (el, y, text) => {
    el.textContent = text;
    el.setAttribute("x", cx + (left ? -9 : 9));
    el.setAttribute("y", y);
    el.setAttribute("text-anchor", left ? "end" : "start");
  };
  $("frame").value = state.frame;
  $("frame").setAttribute("aria-valuetext", `${geom ? GEOM_TITLES[geom] : `Step ${state.frame + 1} of ${geo.n}`}, ${num(e)} kcal/mol`);
  $("cursorLine").setAttribute("x1", cx);
  $("cursorLine").setAttribute("x2", cx);
  $("cursorLine").setAttribute("y1", geo.yP(e));
  $("cursorDot").setAttribute("cx", cx);
  $("cursorDot").setAttribute("cy", geo.yP(e));
  place($("cursorValue"), geo.yP(e) - 9, geom ? "" : num(e, 1, true));
  place($("cursorOrbital"), 0, "");
  const at = samples().length ? nearestSample(state.frame) / (samples().length - 1 || 1) : 0;
  document.querySelectorAll("[data-spark]").forEach((l) => { l.setAttribute("x1", 2 + at * 76); l.setAttribute("x2", 2 + at * 76); });
  if (state.mode !== "mo" || !path) return;
  // Each followed orbital's energy at the cursor, interpolated between sampled frames.
  let k = path.frames.findIndex((f) => f >= state.frame);
  if (k < 0) k = path.frames.length - 1;
  const a = Math.max(0, k - 1), fa = path.frames[a], fb = path.frames[k];
  const t = fb === fa ? 0 : Math.min(1, Math.max(0, (state.frame - fa) / (fb - fa)));
  path.tracks.forEach((trk, ti) => {
    const dot = $("chartSvg").querySelector(`[data-dot="${ti}"]`);
    if (!dot) return;
    const ev = trk.energies_ev[a] + (trk.energies_ev[k] - trk.energies_ev[a]) * t;
    dot.setAttribute("cx", cx);
    dot.setAttribute("cy", geo.yL(ev));
    dot.classList.toggle("sel", ti === state.track);
    if (ti === state.track) place($("cursorOrbital"), geo.yL(ev) - 9, `${num(ev, 1)} eV`);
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
    ? `Preparing the orbitals along the path: ${prep.ready} of ${prep.done.length} structures.`
    : state.mode === "ibo" ? "Tick the orbitals to show. Each small curve is how that orbital’s population shifts along the path; the number is its total change."
    : !path ? ""
    : path.tracks.some(byCharacter) && !path.tracks.every(byCharacter) ? "Solid lines are the HOMO and LUMO by energy order. Dashed lines follow one orbital by its character."
    : "";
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
    $("iboGrid").classList.toggle("touch-on", on);
  });
  onThemeChange(() => view.stages.forEach((s) => { s.retheme(); s.render(); }));
  document.querySelectorAll("#modes button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  // "Turn it in 3D" under a ReShiki orbital picture: follow that orbital here.
  if (path) document.querySelectorAll("[data-show3d]").forEach((b) => {
    b.hidden = false;
    b.addEventListener("click", () => {
      const key = JSON.parse(b.dataset.show3d), ti = trackOf(key);
      setMode("mo");
      if (ti >= 0) setTrack(ti);
      goTo(stationFrame[key.geometry]);
      $("explore").scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    });
  });

  // Drag anywhere on the chart to move along the path; click a line to follow that orbital.
  const svg = $("chartSvg");
  const frameAt = (clientX) => {
    const px = clientX - svg.getBoundingClientRect().left;
    return Math.round(Math.min(1, Math.max(0, (px - geo.x0) / (geo.x1 - geo.x0))) * (geo.n - 1));
  };
  let dragging = false;
  svg.addEventListener("pointerdown", (e) => {
    if (e.button || e.target.closest(".trk")) return;
    dragging = true;
    svg.setPointerCapture(e.pointerId);
    goTo(frameAt(e.clientX));
  });
  svg.addEventListener("pointermove", (e) => { if (dragging) goTo(frameAt(e.clientX)); });
  for (const type of ["pointerup", "pointercancel"]) svg.addEventListener(type, () => { dragging = false; });
  svg.addEventListener("click", (e) => {
    const trk = e.target.closest(".trk");
    if (!trk) return;
    setTrack(Number(trk.dataset.track));
    render();
  });
}

main().catch((err) => {
  $("explore").hidden = false;
  $("explore").querySelector(".explorer-grid").replaceWith(`The 3D view did not load (${err.message}). Reload the page; if it keeps failing, report it on GitHub.`);
});
