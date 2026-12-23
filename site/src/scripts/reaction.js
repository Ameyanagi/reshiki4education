// The interactive parts of a reaction page. The page itself (text, figures, files) is built by
// src/pages/reactions/[id].astro; this adds the figure menus, the zip and the two 3D explorers:
// canonical orbitals (one view, their energies charted) and localized orbitals (one panel each).
import { atomShare, orbitalLabel } from "./orbitals.js";
import { GEOMS, GEOM_NAMES, GEOM_TITLES, byCharacter, dataUrl, esc, letter, minus, niceTicks, num, shortName } from "./chem.js";
import { onThemeChange, reducedMotion } from "./dom.js";
import { bindLook, createPanels, PAIRS } from "./explorer-controls.js";
import { figures as setupFigures } from "./figures.js";
import { animate, playbackSettings } from "./playback.js";

const $ = (id) => document.getElementById(id);
const GEOM_SHORT = { reactant: "R", ts: "TS‡", product: "P" };
const TRACK_PREFIX = { reactant: "Reactant", ts: "TS", product: "Product" };
const RESHIKI_LESSONS = new Set(["sn2-chloride-bromomethane", "diels-alder-butadiene-ethylene"]);
const list = (items) => (items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

const id = $("reaction").dataset.id;
const useReshiki = RESHIKI_LESSONS.has(id);
const file = (name) => dataUrl(id, name);
// The computed path, shared by both explorers.
let manifest, frames, energies, stationFrame, path, ibo, runtime;
const MAX_PANELS = 6;

const json = async (name) => {
  const r = await fetch(file(name));
  if (!r.ok) throw new Error(`${name} did not load (HTTP ${r.status})`);
  return r.json();
};

async function main() {
  figures();
  const runtimePromise = useReshiki
    ? Promise.all([import("./reshiki-stage.js"), import("./lesson-scenes.js")]).then(([stageMod, scenesMod]) => ({
        createView: stageMod.createView,
        createStage: stageMod.createStage,
        hold: stageMod.hold,
        createLessonScenes: scenesMod.createLessonScenes,
      }))
    : Promise.all([import("./stage.js"), import("./orbital-client.js")]).then(([stageMod, clientMod]) => ({
        createView: stageMod.createView,
        createStage: stageMod.createStage,
        cached: clientMod.cached,
        cancelBackground: clientMod.cancelBackground,
        orbitalMesh: clientMod.orbitalMesh,
      }));
  manifest = await json("manifest.json");
  const xyz = await (await fetch(file("irc.xyz"))).text();
  frames = parseXyz(xyz).slice(0, manifest.irc_kcal.length);
  energies = manifest.irc_kcal.slice(0, frames.length);
  stationFrame = { reactant: 0, ts: energies.indexOf(Math.max(...energies)), product: energies.length - 1 };
  if (manifest.path_orbitals) path = await json(manifest.path_orbitals).catch(() => null);
  if (manifest.ibo_path && $("explore-ibo")) ibo = await json(manifest.ibo_path).catch(() => null);
  runtime = await runtimePromise;
  const canonical = explorer($("explore"), "mo");
  if (ibo) explorer($("explore-ibo"), "ibo");
  // "Turn it in 3D" under a ReShiki orbital picture: follow that orbital in the canonical explorer.
  if (path) document.querySelectorAll("[data-show3d]").forEach((b) => {
    b.hidden = false;
    b.addEventListener("click", () => canonical.show(JSON.parse(b.dataset.show3d)));
  });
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

// The IRC chart offers the path structures, the orbital-energy chart the orbitals along the path.
function figures() {
  setupFigures($("reaction"), (name, el) => [
    ...(name === "irc" ? [{ label: "Path structures (irc.xyz)", href: file("irc.xyz"), download: "irc.xyz" }] : []),
    ...(name === "orbital-energies" && manifest?.path_orbitals ? [{ label: "Orbitals along the path (JSON)", href: file(manifest.path_orbitals), download: manifest.path_orbitals }] : []),
    ...(el.dataset.schematic ? [{ label: "ReShiki's schematic profile (.rsk)", href: file(el.dataset.schematic), download: el.dataset.schematic }] : []),
  ]);
}

/* ---------- Shared by both explorers ---------- */

const stationAt = (frame) => GEOMS.find((g) => stationFrame[g] === frame) ?? null;

// The followed orbital for a key orbital ({ geometry, orbital }): tracks are labelled
// "Reactant LUMO", "TS HOMO−1", …, and a merged track lists the labels it replaces in `also`.
function trackOf(key) {
  if (!path) return -1;
  const label = `${TRACK_PREFIX[key.geometry]} ${minus(key.orbital)}`;
  return path.tracks.findIndex((t) => minus(t.label) === label || t.also?.some((l) => minus(l) === label));
}

// "Reactant LUMO" -> "the reactant's LUMO"
function originOf(label) {
  const [geom] = Object.entries(TRACK_PREFIX).find(([, p]) => label.startsWith(p + " ")) ?? [];
  return geom ? `the ${GEOM_NAMES[geom]}'s ${minus(label.slice(TRACK_PREFIX[geom].length + 1))}` : `the ${minus(label)}`;
}
const trackOrigin = (track) => originOf(track.label);
const aliases = (t) => (t.also?.length ? `; it is also ${list(t.also.map(originOf))} at every frame` : "");

// Localized orbitals: each in its own colour pair.
const swatch = (i) => {
  const [a, b] = PAIRS[i % PAIRS.length].map((c) => `rgb(${c.join()})`);
  return `<i class="sw" style="background:linear-gradient(90deg, ${a} 50%, ${b} 50%)"></i>`;
};
const atomName = (i) => `${frames[0][i].el}${i + 1}`;

/* ---------- One explorer ---------- */

// The molecule along the computed path in `root`, with canonical orbitals (`mo`: one followed
// orbital, `track`, index into path.tracks or -1 for none) or localized orbitals (`ibo`: `ibos`,
// indices into ibo.ibos, several at once, one panel each, all turned and zoomed by one view).
function explorer(root, mode) {
  const el = (name) => root.querySelector(`[data-el="${name}"]`);
  const state = { frame: 0, ibos: new Set(), track: -1, iso: 0.04, playing: false, waiting: false };
  const view = runtime.createView();
  const scenes = runtime.createLessonScenes?.(path, ibo, manifest.charge, MAX_PANELS) ?? null;
  if (scenes) addEventListener("pagehide", (e) => { if (!e.persisted) scenes.close(); });
  let prep = null, geo = null, wanted = "", cancel = () => {}, pausedAt = -1;
  const playback = playbackSettings(root);

  // IRC frame index of each structure the orbitals were computed at.
  const samples = () => (mode === "ibo" ? ibo.frames.map((f) => f.frame) : path?.frames ?? []);

  const nearestIndex = (at, frame) => {
    let best = 0;
    at.forEach((f, k) => { if (Math.abs(f - frame) < Math.abs(at[best] - frame)) best = k; });
    return best;
  };
  const nearestSample = (frame) => nearestIndex(samples(), frame);

  // The surfaces to draw at one sampled structure: each ticked localized orbital, or the followed one.
  function jobsAt(sample) {
    if (mode === "ibo") return [...state.ibos].sort((a, b) => a - b).map((i) => ({ url: file(manifest.ibo_path), ibo: i, sample, iso: state.iso, owner: mode }));
    return state.track >= 0 ? [{ url: file(manifest.path_orbitals), track: state.track, sample, iso: state.iso, owner: mode }] : [];
  }

  function setTrack(ti) {
    if (ti === state.track) return;
    stop();
    state.track = ti;
    prepare();
    drawChart();
  }

  function goTo(frame) {
    stop();
    state.frame = frame;
    render();
  }

  // Compute the shown orbitals at every sampled structure ahead of playback.
  function prepare() {
    if (scenes) return;
    runtime.cancelBackground(mode);
    prep = null;
    if (!jobsAt(0).length) return;
    const p = (prep = { done: samples().map(() => false), ready: 0 });
    p.done.forEach((_, k) =>
      Promise.all(jobsAt(k).map((job) => runtime.orbitalMesh(job))).then((meshes) => {
        if (prep !== p || meshes.includes(null)) return;
        p.done[k] = true;
        p.ready++;
        el("chartSvg").querySelector(`[data-sample="${k}"]`)?.classList.add("ready");
        if (state.waiting) (p.ready === p.done.length ? play : updatePlay)();
      }).catch(() => {}));
  }

  /* Rendering */

  // ReShiki's scenes: one request is drawn at a time, to the picture on the page, and only the newest other one
  // waits. `drawing` resolves when none is left; `shown` is the request on the page.
  let asked = null, drawing = null, shown = null;
  const DRAWING = ["Drawing the orbital…", "Drawing the orbitals…"];
  const rest = () => runtime.hold?.(view, state.playing || !!drawing);

  function draw(request) {
    if (!drawing && request.key === shown?.key) return;
    asked = request;
    el("status").textContent = request.bare ? "" : DRAWING[Number(request.items.length > 1)];
    drawing ??= (async () => {
      while (asked) {
        const next = asked;
        asked = null;
        await drawOne(next);
      }
      if (DRAWING.includes(el("status").textContent)) el("status").textContent = "";
      drawing = null;
      rest();
    })();
    rest();
  }

  async function drawOne(request) {
    const { items, selection } = request;
    const open = ({ atoms, job, colors }) => scenes.get(atoms, job, colors);
    try {
      // The scenes on the page stay the newest in the cache, so none is closed before it is replaced.
      shown?.items.forEach(open);
      const ready = [];
      for (const item of items) {
        if (asked) return;
        ready.push(await open(item));
      }
      // While scrubbing, a structure passed on the way is shown, but never another orbital, level or look.
      if (asked && asked.selection !== selection) return;
      shown = request;
      await Promise.all(items.map((item, i) => item.stage.setScene(ready[i])));
    } catch (err) {
      if (asked) return;
      // The picture on the page belongs to another request. This one is not tried again until something changes.
      shown = { ...request, items: [] };
      items.forEach((item) => item.stage.setScene(null));
      el("status").textContent = `The orbital could not be drawn (${err.message}).`;
    }
  }

  function render() {
    const jobs = samples().length ? jobsAt(nearestSample(state.frame)) : [];
    const sample = jobs.length ? jobs[0].sample : -1;
    // Localized orbitals come from ReShiki's own IRC run: draw the structure they were computed on.
    const atoms = mode === "ibo" && sample >= 0 ? ibo.frames[sample].atoms : frames[state.frame];
    // One panel per ticked localized orbital, in list order; the single viewer when none is ticked.
    const stages = mode === "ibo" ? panels(jobs.map((job) => ({ key: job.ibo, label: `${swatch(job.ibo)}${esc(ibo.ibos[job.ibo].name)}` }))) : [];
    const panelled = stages.length > 0;
    if (!panelled) stages.push(stage);
    // With "Structure only", or no orbital picked, the canonical view draws the IRC frame itself.
    const bare = !jobs.length || view.look.style === "none";
    if (scenes) {
      if (panelled) stage.setScene(null);
      const bareJob = { sample: path?.frames?.length ? nearestIndex(path.frames, state.frame) : 0 };
      draw({
        bare,
        key: JSON.stringify([jobs, bare && (sample < 0 || mode === "mo") ? state.frame : bare]),
        selection: JSON.stringify([jobs.map((job) => ({ ...job, sample: 0 })), bare]),
        items: stages.map((s, i) => ({ stage: s, atoms, job: bare ? bareJob : jobs[i], colors: !bare && mode === "ibo" ? PAIRS[jobs[i].ibo % PAIRS.length] : undefined })),
      });
    } else {
      stages.forEach((s) => s.setAtoms(atoms, manifest.changing_bonds ?? []));
      const key = JSON.stringify(jobs);
      wanted = key;
      // Each localized orbital in its own panel and colour pair; a canonical orbital in the two phase colours.
      const show = (meshes) => {
        if (panelled) meshes.forEach((mesh, i) => stages[i].setSurfaces([{ mesh, pair: jobs[i].ibo }]));
        else stage.setSurfaces(meshes.map((mesh) => ({ mesh })));
      };
      const ready = jobs.map(runtime.cached);
      if (ready.every(Boolean)) {
        show(ready);
        el("status").textContent = "";
      } else {
        // The surfaces of a neighbouring frame stay up until these arrive.
        el("status").textContent = "Drawing the orbital…";
        Promise.all(jobs.map((job) => runtime.orbitalMesh(job, { urgent: true }))).then((meshes) => {
          if (wanted !== key || meshes.includes(null)) return;
          show(meshes);
          stages.forEach((s) => s.render());
          el("status").textContent = "";
        }).catch((err) => { if (wanted === key) el("status").textContent = `The orbital could not be drawn (${err.message}).`; });
      }
      stages.forEach((s) => s.render());
    }
    renderReadout(sample, bare);
    updateCursor();
    const geom = stationAt(state.frame);
    el("stations").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.geom === geom)));
    if (mode === "mo") el("tracks").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.track) === state.track)));
    el("isoControl").hidden = !jobs.length;
  }

  // Where ReShiki's picture was computed: the orbitals exist only at some steps of the path.
  function sampledAt(sample, bare) {
    if (!scenes || sample < 0) return "";
    const what = mode === "ibo" ? "3D view" : bare ? "Orbital energy" : "3D view and orbital energy";
    return `<p>${what} from step ${samples()[sample] + 1}, the nearest of ${samples().length} computed structures.</p>`;
  }

  function renderReadout(sample, bare) {
    const where = stationAt(state.frame);
    const place = where ? `the ${GEOM_NAMES[where]}` : `the path, step ${state.frame + 1} of ${energies.length}`;
    let html;
    if (mode === "ibo") {
      const shown = [...state.ibos].sort((a, b) => a - b);
      html = `<p class="ro-name"><b>${shown.length ? "Localized orbitals" : where ? GEOM_TITLES[where] : "On the path"}</b>${shown.length ? ` at ${place}` : ""}</p>
        <p class="ro-meta">${num(energies[state.frame], 1, true)} kcal/mol relative to the reactant</p>
        <p class="ro-caption">${shown.map((i) => `<span class="ro-ibo">${swatch(i)}${esc(ibo.ibos[i].name)}</span>`).join("")}</p>${sampledAt(sample, bare)}`;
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
        <p>${Math.round(share * 100)}% of its weight sits on the atoms whose bonds change.</p>${sampledAt(sample, bare)}`;
    }
    if (el("readout").innerHTML !== html) el("readout").innerHTML = html;
  }

  // Each button jumps to a frame of the path and gives that frame's energy, as the chart does.
  function renderStations() {
    el("stations").innerHTML = GEOMS.map((g) => `<button type="button" data-geom="${g}" aria-pressed="false">
      <span class="st-name">${GEOM_TITLES[g]}</span><span class="st-e">${num(energies[stationFrame[g]], 1, true)} kcal/mol</span></button>`).join("");
    el("stations").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => goTo(stationFrame[b.dataset.geom])));
  }

  function renderTracks() {
    el("tracks").innerHTML = path.tracks.map((t, i) => `<button type="button" data-track="${i}" aria-pressed="false">
      <svg class="swatch${byCharacter(t) ? " character" : ""}" viewBox="0 0 28 10" aria-hidden="true"><line x1="1" x2="27" y1="5" y2="5"/></svg>
      <span><b><i>${letter(i)}</i> ${esc(byCharacter(t) ? t.caption : minus(t.label))}</b>
      <span>${byCharacter(t) ? `Followed by character from ${esc(trackOrigin(t))}${esc(aliases(t))}` : esc(t.caption)}</span></span></button>`).join("");
    el("tracks").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
      const ti = Number(b.dataset.track), t = path.tracks[ti];
      setTrack(ti);
      // A character track is described at the structure it starts from: go there.
      if (byCharacter(t)) goTo(path.frames[t.anchor]);
      else render();
    }));
  }

  // Localized orbitals: tick several to watch them change together along the path.
  function renderIbos() {
    const ul = el("ibos");
    ul.innerHTML = ibo.ibos.map((o, i) => {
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
      quiet.forEach((i) => ul.querySelector(`[data-ibo="${i}"]`).closest("label").classList.add("quiet"));
      ul.insertAdjacentHTML("beforeend", `<button type="button" class="linklike ibo-more" aria-expanded="false">Show ${quiet.length} orbitals that barely change</button>`);
      const more = ul.querySelector(".ibo-more");
      more.addEventListener("click", () => {
        const all = ul.classList.toggle("all");
        more.setAttribute("aria-expanded", String(all));
        more.textContent = all ? "Show only the orbitals that change" : `Show ${quiet.length} orbitals that barely change`;
      });
    }
    ul.querySelectorAll("input").forEach((box) => box.addEventListener("change", () => {
      if (box.checked && state.ibos.size >= MAX_PANELS) {
        box.checked = false;
        el("chartNote").textContent = `Up to ${MAX_PANELS} localized orbitals at once: untick one first.`;
        return;
      }
      stop();
      state.ibos[box.checked ? "add" : "delete"](Number(box.dataset.ibo));
      prepare();
      drawChart();
      render();
    }));
  }

  /* Chart: ReShiki-style energy profile above, followed orbitals' energies below, one path axis */

  function drawChart() {
    const W = el("chart").clientWidth;
    if (!W) return;
    const small = W < 460;
    const tracks = mode === "mo" ? path?.tracks ?? [] : [];
    const n = energies.length;
    const ML = 52, MR = tracks.length ? (small ? 26 : 132) : 12, PAD = small ? 20 : 28;
    const HP = small ? 150 : 220, HA = 46, HL = tracks.length ? (small ? 190 : 220) : 0, HB = 24;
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
      ${samples().map((f, k) => `<line class="sample${prep?.done[k] ? " ready" : ""}" data-sample="${k}" x1="${x(f)}" x2="${x(f)}" y1="${axisY}" y2="${axisY + 5}"/>`).join("")}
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
    out += `<g class="cursor"><line data-el="cursorLine" y2="${H - HB}"/><circle data-el="cursorDot" r="4.5"/><text data-el="cursorValue" class="value"></text><text data-el="cursorOrbital" class="value"></text></g>`;

    const svg = el("chartSvg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("height", H);
    svg.innerHTML = out;
    geo = { x, yP, yL, x0, x1, n };
    el("frame").style.cssText = `left:${x0 - 12}px;width:${x1 - x0 + 24}px;top:${axisY - 12}px`;
    el("play").style.top = `${axisY - 17}px`;
    updateCursor();
  }

  function updateCursor() {
    if (!geo) return;
    const cx = geo.x(state.frame), e = energies[state.frame];
    const geom = stationAt(state.frame);
    const left = cx > (geo.x0 + geo.x1) / 2;
    const place = (node, y, text) => {
      node.textContent = text;
      node.setAttribute("x", cx + (left ? -9 : 9));
      node.setAttribute("y", y);
      node.setAttribute("text-anchor", left ? "end" : "start");
    };
    el("frame").value = state.frame;
    el("frame").setAttribute("aria-valuetext", `${geom ? GEOM_TITLES[geom] : `Step ${state.frame + 1} of ${geo.n}`}, ${num(e)} kcal/mol`);
    el("cursorLine").setAttribute("x1", cx);
    el("cursorLine").setAttribute("x2", cx);
    el("cursorLine").setAttribute("y1", geo.yP(e));
    el("cursorDot").setAttribute("cx", cx);
    el("cursorDot").setAttribute("cy", geo.yP(e));
    place(el("cursorValue"), geo.yP(e) - 9, geom ? "" : num(e, 1, true));
    place(el("cursorOrbital"), 0, "");
    const at = samples().length ? nearestSample(state.frame) / (samples().length - 1 || 1) : 0;
    root.querySelectorAll("[data-spark]").forEach((l) => { l.setAttribute("x1", 2 + at * 76); l.setAttribute("x2", 2 + at * 76); });
    if (mode !== "mo" || !path) return;
    // Each followed orbital's energy at the cursor, interpolated between sampled frames.
    let k = path.frames.findIndex((f) => f >= state.frame);
    if (k < 0) k = path.frames.length - 1;
    const a = Math.max(0, k - 1), fa = path.frames[a], fb = path.frames[k];
    const t = fb === fa ? 0 : Math.min(1, Math.max(0, (state.frame - fa) / (fb - fa)));
    path.tracks.forEach((trk, ti) => {
      const dot = el("chartSvg").querySelector(`[data-dot="${ti}"]`);
      if (!dot) return;
      const ev = trk.energies_ev[a] + (trk.energies_ev[k] - trk.energies_ev[a]) * t;
      dot.setAttribute("cx", cx);
      dot.setAttribute("cy", geo.yL(ev));
      dot.classList.toggle("sel", ti === state.track);
      if (ti === state.track) place(el("cursorOrbital"), geo.yL(ev) - 9, `${num(ev, 1)} eV`);
    });
  }

  /* Playback */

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
    // Play from the reactant, unless resuming where it was paused.
    const at = state.frame === pausedAt ? pausedAt : 0;
    pausedAt = -1;
    rest();
    // Without motion (reduced motion), step through a few structures instead.
    const stops = reducedMotion() ? [...new Set(Array.from({ length: 7 }, (_, i) => Math.round((i * (n - 1)) / 6)).concat(stationFrame.ts))].sort((a, b) => a - b) : null;
    // ReShiki's pictures set the pace: the path moves on once the one for this frame is up.
    // Orbitals are shown at every structure they were computed at, in order.
    const visit = () => (scenes && jobsAt(0).length && view.look.style !== "none" ? samples() : null);
    cancel = animate(playback, { n, at, duration: 6500, stops, visit,
      onFrame: (pos) => { const frame = Math.round(pos); if (frame !== state.frame) { state.frame = frame; render(); } return drawing; },
      onEnd: stop });
  }

  function stop() {
    cancel();
    state.playing = state.waiting = false;
    rest();
    updatePlay();
  }

  function updatePlay() {
    const b = el("play");
    b.classList.toggle("playing", state.playing);
    b.classList.toggle("waiting", state.waiting);
    b.setAttribute("aria-label", state.playing ? "Pause" : state.waiting ? "Preparing the orbital along the path" : "Play the reaction path");
    el("chartNote").textContent = state.waiting
      ? `Preparing the orbitals along the path: ${prep.ready} of ${prep.done.length} structures.`
      : mode === "ibo" ? "Tick the orbitals to show. Each small curve is how that orbital’s population shifts along the path; the number is its total change."
      : !path ? ""
      : path.tracks.some(byCharacter) && !path.tracks.every(byCharacter) ? "Pick an orbital to follow. In the lower graph, solid lines are the HOMO and LUMO by energy order; dashed lines follow one orbital by its character."
      : "Pick an orbital to follow; the lower graph shows its energy along the path.";
    if (scenes && samples().length) el("chartNote").textContent += ` The orbitals are drawn at the ${samples().length} structures marked on the path axis, and playback waits for each picture.`;
  }

  /* Events */

  function wire() {
    updatePlay();
    el("frame").max = energies.length - 1;
    el("frame").addEventListener("input", (e) => goTo(Number(e.target.value)));
    el("play").addEventListener("click", () => {
      if (!state.playing && !state.waiting) return play();
      stop();
      pausedAt = state.frame;
    });
    el("iso").addEventListener("input", (e) => {
      state.iso = Number(e.target.value);
      el("isoValue").textContent = state.iso.toFixed(3);
      render();
    });
    el("iso").addEventListener("change", () => { stop(); prepare(); drawChart(); });
    el("resetView").addEventListener("click", () => {
      stage.fit(frames[stationFrame.ts], manifest.reacting_atoms);
      if (!scenes) view.stages.forEach((s) => s.render());
    });
    onThemeChange(() => view.stages.forEach((s) => { s.retheme(); if (!scenes) s.render(); }));

    // Drag anywhere on the chart to move along the path; click a line to follow that orbital.
    const svg = el("chartSvg");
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

  /* Start */

  el("grid").hidden = false;
  const stage = runtime.createStage(el("viewer"), view);
  const panels = mode === "ibo" ? createPanels(el("iboGrid"), el("viewer"), view, runtime.createStage) : null;
  bindLook(root, view, () => { if (scenes) render(); });
  renderStations();
  if (mode === "ibo") {
    // Start with the localized orbitals that move electrons (at least 0.1 e; up to three).
    const moving = ibo.ibos.map((o, i) => [Math.abs(o.delta_population ?? 0), i]).sort((a, b) => b[0] - a[0]);
    moving.filter(([d], k) => k === 0 || d >= 0.1).slice(0, 3).forEach(([, i]) => state.ibos.add(i));
    renderIbos();
    state.frame = stationFrame.ts;
  } else {
    // Start on the transition-state orbital the page discusses.
    const first = manifest.key_orbitals?.find((k) => k.geometry === "ts") ?? manifest.key_orbitals?.[0];
    state.frame = stationFrame[first?.geometry ?? "ts"];
    state.track = first ? trackOf(first) : path?.tracks.length ? 0 : -1;
    if (path?.tracks.length) renderTracks();
  }
  el(mode === "ibo" ? "ibos" : "tracks").hidden = mode === "mo" && !path?.tracks.length;
  wire();
  stage.fit(frames[stationFrame.ts], manifest.reacting_atoms);
  new ResizeObserver(drawChart).observe(el("chart"));
  if (!scenes) {
    // Orbitals along the whole path are computed once the explorer comes near the screen.
    new IntersectionObserver((entries, seen) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      prepare();
      drawChart();
    }, { rootMargin: "300px" }).observe(root);
  }
  render();

  return {
    // Follow one canonical orbital ({ geometry, orbital }) from where it was drawn, and scroll here.
    show(key) {
      const ti = trackOf(key);
      if (ti >= 0) setTrack(ti);
      goTo(stationFrame[key.geometry]);
      root.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    },
  };
}

main().catch((err) => {
  $("explore").querySelector(".explorer-grid").replaceWith(`The 3D view did not load (${err.message}). Reload the page; if it keeps failing, report it on GitHub.`);
});
