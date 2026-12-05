import { atomShare, evaluate, makeGrid, orbitalIndex, orbitalLabel, prepareBasis, toCube } from "./orbitals.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const GEOM_NAMES = { reactant: "reactant", ts: "transition state", product: "product" };

const id = new URLSearchParams(location.search).get("id");
const base = `data/${encodeURIComponent(id)}/`;
const state = { geom: "ts", orbital: null, iso: 0.04, mode: "static", frame: 0, playing: null };
const orbitals = {};
const cubes = new Map();
let manifest, viewer, irc;

async function main() {
  manifest = await (await fetch(base + "manifest.json")).json();
  irc = await (await fetch(base + "irc.xyz")).text();
  renderText();
  viewer = $3Dmol.createViewer($("viewer"), { backgroundColor: css("--panel") });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    viewer.setBackgroundColor(css("--panel"));
    drawProfile();
    show();
  });
  for (const g of Object.keys(GEOM_NAMES)) orbitals[g] = await (await fetch(`${base}orbitals-${g}.json`)).json();

  document.querySelectorAll("[data-geom]").forEach((b) => b.addEventListener("click", () => selectGeometry(b.dataset.geom)));
  $("iso").addEventListener("input", (e) => { state.iso = Number(e.target.value); show(); });
  $("frame").max = manifest.irc_kcal.length - 1;
  $("frame").addEventListener("input", (e) => { stop(); setFrame(Number(e.target.value)); });
  $("play").addEventListener("click", () => (state.playing ? stop() : play()));
  const tsFrame = manifest.irc_kcal.indexOf(Math.max(...manifest.irc_kcal));
  state.frame = tsFrame;
  $("frame").value = tsFrame;
  drawProfile();

  const first = manifest.key_orbitals.find((k) => k.geometry === "ts") ?? manifest.key_orbitals[0];
  if (first) selectGeometry(first.geometry, orbitalIndex(first.orbital, orbitals[first.geometry].homo));
  else selectGeometry("ts", orbitals.ts.homo);
}

function renderText() {
  document.title = `${manifest.title} · Reaction Orbitals`;
  $("crumb").innerHTML = `McMurry chapter ${manifest.chapter}, <a href="https://openstax.org/books/organic-chemistry/pages/${esc(manifest.openstax)}">section ${esc(manifest.section)}: ${esc(manifest.section_title)}</a>` +
    manifest.also.map((a) => `; see also <a href="https://openstax.org/books/organic-chemistry/pages/${esc(a.openstax)}">section ${esc(a.section)}: ${esc(a.title)}</a>`).join("");
  $("title").textContent = manifest.title;
  $("summary").textContent = manifest.summary;
  $("scheme").src = base + "scheme.svg";
  $("scheme").alt = `Reaction scheme: ${manifest.title}`;
  $("lookFor").innerHTML = manifest.look_for.map((t) => `<li>${esc(t)}</li>`).join("");
  if (manifest.gas_phase_note) { $("gasNote").hidden = false; $("gasNote").textContent = manifest.gas_phase_note; }
  $("keys").innerHTML = manifest.key_orbitals.map((k, i) =>
    `<li><button type="button" data-key="${i}"><b>${esc(k.orbital)} of the ${GEOM_NAMES[k.geometry]}</b>${esc(k.caption)}</button></li>`).join("");
  $("keys").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    const k = manifest.key_orbitals[b.dataset.key];
    selectGeometry(k.geometry, orbitalIndex(k.orbital, orbitals[k.geometry].homo));
    $("viewer").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }));
  const e = manifest.energies_kcal;
  const rows = [
    ["Barrier, forward", `${manifest.barrier_kcal.forward.toFixed(1)} kcal/mol`],
    ["Barrier, reverse", `${manifest.barrier_kcal.reverse.toFixed(1)} kcal/mol`],
    ["Reaction energy", `${e.product.toFixed(1)} kcal/mol`],
    ["Imaginary frequency at the TS", `${Math.abs(manifest.imaginary_cm1).toFixed(0)}i cm⁻¹`],
    ["Method", manifest.level],
    ["Calculated with", `ReShiki ${manifest.reshiki_version} (${manifest.engine})`],
  ];
  $("facts").innerHTML = rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${esc(v)}</td></tr>`).join("");
  $("downloads").innerHTML = manifest.files.map((f) => `<li><a href="${base}${f}" download>${f}</a></li>`).join("");
  $("commands").textContent = manifest.commands.join("\n");
}

function selectGeometry(geom, orbital) {
  stop();
  state.mode = "static";
  state.geom = geom;
  const orb = orbitals[geom];
  state.orbital = orbital ?? (state.orbital !== null && state.orbital < orb.energies_ev.length ? state.orbital : orb.homo);
  document.querySelectorAll("[data-geom]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.geom === geom)));
  drawLadder();
  show();
}

function drawLadder() {
  const orb = orbitals[state.geom];
  const lo = Math.max(0, orb.homo - 5), hi = Math.min(orb.energies_ev.length - 1, orb.homo + 4);
  const levels = [];
  for (let i = lo; i <= hi; i++) levels.push(i);
  const es = levels.map((i) => orb.energies_ev[i]);
  const min = Math.min(...es) - 1, max = Math.max(...es) + 1;
  const y = (e) => (1 - (e - min) / (max - min)) * 100;
  const keys = new Set(manifest.key_orbitals.filter((k) => k.geometry === state.geom).map((k) => orbitalIndex(k.orbital, orb.homo)));
  const ticks = [];
  for (let t = Math.ceil(min / 5) * 5; t <= max; t += 5) ticks.push(`<span class="tick" style="top:${y(t)}%">${t} eV</span>`);
  // Spread near-degenerate levels so each stays clickable.
  const GAP = 6.5;
  const tops = levels.map((i) => 4 + 0.92 * y(orb.energies_ev[i]));
  for (let k = 1; k < tops.length; k++) tops[k] = Math.min(tops[k], tops[k - 1] - GAP);
  tops[tops.length - 1] = Math.max(tops.at(-1), 3);
  for (let k = tops.length - 2; k >= 0; k--) tops[k] = Math.max(tops[k], tops[k + 1] + GAP);
  $("ladder").innerHTML = ticks.join("") + levels.map((i, k) => {
    const label = orbitalLabel(i, orb.homo);
    return `<button type="button" class="${orb.occupations[i] > 0 ? "occ" : ""}" data-orb="${i}" style="top:${tops[k]}%" aria-pressed="${i === state.orbital}"
      aria-label="${label}, ${orb.energies_ev[i].toFixed(2)} eV"><span class="bar"></span><span class="name ${keys.has(i) ? "key" : ""}">${label}</span><span class="ev">${orb.energies_ev[i].toFixed(1).replace("-", "−")}</span></button>`;
  }).join("");
  $("ladder").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    state.orbital = Number(b.dataset.orb);
    $("ladder").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    show();
  }));
}

function cubeFor(geom, index) {
  const key = `${geom}:${index}`;
  if (!cubes.has(key)) {
    const orb = orbitals[geom];
    orb.basis ??= prepareBasis(orb.shells, orb.atoms);
    orb.grid ??= makeGrid(orb.atoms);
    const values = evaluate(orb.basis, orb.coefficients[index], orb.grid);
    cubes.set(key, new $3Dmol.VolumeData(toCube(orb.atoms, orb.grid, values), "cube"));
  }
  return cubes.get(key);
}

// Turn the view once so the two farthest-apart reacting atoms run left to right.
function orient(orb) {
  const ids = manifest.reacting_atoms;
  let best = null, dmax = 0;
  for (const a of ids) for (const b of ids) {
    const v = [0, 1, 2].map((k) => orb.atoms[b].xyz[k] - orb.atoms[a].xyz[k]);
    const d = Math.hypot(...v);
    if (d > dmax) { dmax = d; best = v.map((c) => c / d); }
  }
  if (!best) return;
  const axis = { x: 0, y: best[2], z: -best[1] }; // best × x̂
  const s = Math.hypot(axis.y, axis.z);
  if (s < 1e-6) return;
  viewer.rotate((Math.atan2(s, best[0]) * 180) / Math.PI, { x: 0, y: axis.y / s, z: axis.z / s });
}

function xyzOf(orb) {
  return `${orb.atoms.length}\n\n` + orb.atoms.map((a) => `${a.el} ${a.xyz.join(" ")}`).join("\n");
}

function styleModel() {
  viewer.setStyle({}, { stick: { radius: 0.13, colorscheme: "Jmol" }, sphere: { scale: 0.24, colorscheme: "Jmol" } });
}

function show() {
  if (state.mode !== "static") return;
  const orb = orbitals[state.geom];
  viewer.clear();
  viewer.addModel(xyzOf(orb), "xyz");
  styleModel();
  if (state.geom === "ts") {
    for (const [a, b] of manifest.changing_bonds ?? []) {
      const [p, q] = [orb.atoms[a].xyz, orb.atoms[b].xyz];
      viewer.addCylinder({ start: { x: p[0], y: p[1], z: p[2] }, end: { x: q[0], y: q[1], z: q[2] }, radius: 0.07, dashed: true, color: css("--muted") });
    }
  }
  const label = orbitalLabel(state.orbital, orb.homo);
  $("status").textContent = `Drawing ${label}…`;
  $("isoValue").textContent = state.iso.toFixed(3);
  // Let the status paint before the grid evaluation blocks the thread.
  requestAnimationFrame(() => setTimeout(() => {
    if (state.mode !== "static") return;
    const vol = cubeFor(state.geom, state.orbital);
    viewer.addIsosurface(vol, { isoval: state.iso, color: css("--phase-pos"), opacity: 0.82, smoothness: 2 });
    viewer.addIsosurface(vol, { isoval: -state.iso, color: css("--phase-neg"), opacity: 0.82, smoothness: 2 });
    if (!viewer.__fitted) { viewer.zoomTo(); orient(orb); viewer.__fitted = true; }
    viewer.render();
    $("status").textContent = `${label} of the ${GEOM_NAMES[state.geom]}`;
  }, 0));
  const share = atomShare(orb.shells, orb.coefficients[state.orbital], new Set(manifest.reacting_atoms));
  const key = manifest.key_orbitals.find((k) => k.geometry === state.geom && orbitalIndex(k.orbital, orb.homo) === state.orbital);
  $("readout").innerHTML = `<strong>${label}, ${orb.energies_ev[state.orbital].toFixed(2)} eV, ${orb.occupations[state.orbital] > 0 ? "filled" : "empty"}</strong>
    <p>${Math.round(share * 100)}% of its weight sits on the atoms whose bonds change.</p>${key ? `<p>${esc(key.caption)}</p>` : ""}`;
  viewer.render();
}

function enterPath() {
  if (state.mode === "path") return;
  state.mode = "path";
  document.querySelectorAll("[data-geom]").forEach((b) => b.setAttribute("aria-pressed", "false"));
  viewer.clear();
  viewer.addModelsAsFrames(irc, "xyz");
  styleModel();
  $("status").textContent = "Reaction path (IRC). Pick a structure above to see orbitals.";
  $("readout").innerHTML = "";
}

function setFrame(i) {
  enterPath();
  state.frame = i;
  $("frame").value = i;
  viewer.setFrame(i);
  viewer.render();
  updateCursor();
}

function play() {
  enterPath();
  $("play").textContent = "Pause";
  const n = manifest.irc_kcal.length;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const stride = reduce ? Math.ceil(n / 6) : 1;
  if (state.frame >= n - 1) state.frame = 0;
  state.playing = setInterval(() => {
    const next = state.frame + stride;
    if (next >= n) { setFrame(n - 1); stop(); return; }
    setFrame(next);
  }, reduce ? 700 : Math.max(16, 4000 / n));
}

function stop() {
  if (state.playing) clearInterval(state.playing);
  state.playing = null;
  $("play").textContent = "Play path";
}

const PROFILE = { w: 800, h: 210, l: 56, r: 16, t: 26, b: 30 };
function profileXY() {
  const e = manifest.irc_kcal;
  const min = Math.min(...e), max = Math.max(...e);
  const pad = (max - min) * 0.12 || 1;
  const { w, h, l, r, t, b } = PROFILE;
  const x = (i) => l + (i / (e.length - 1)) * (w - l - r);
  const y = (v) => t + (1 - (v - (min - pad)) / (max - min + 2 * pad)) * (h - t - b);
  return { e, x, y, min, max };
}

function drawProfile() {
  const { e, x, y } = profileXY();
  const { w, h, l, r, b } = PROFILE;
  const path = e.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const ts = e.indexOf(Math.max(...e));
  const mark = (i, name, anchor) => `<circle cx="${x(i)}" cy="${y(e[i])}" r="4" class="dot"/>
    <text x="${x(i)}" y="${y(e[i]) - 10}" text-anchor="${anchor}" class="value">${name} ${e[i].toFixed(1)}</text>`;
  $("profile").innerHTML = `
    <line class="axis" x1="${l}" y1="${h - b}" x2="${w - r}" y2="${h - b}"/>
    <line class="axis" x1="${l}" y1="${PROFILE.t}" x2="${l}" y2="${h - b}"/>
    <text x="${l - 8}" y="${y(0) + 4}" text-anchor="end">0</text>
    <text x="${l}" y="${h - 8}">reactant</text><text x="${w - r}" y="${h - 8}" text-anchor="end">product</text>
    <text x="${(l + w - r) / 2}" y="${h - 8}" text-anchor="middle">reaction coordinate (IRC), energy in kcal/mol</text>
    <path class="curve" d="${path}"/>
    ${mark(0, "R", "start")}${mark(ts, "TS", "middle")}${mark(e.length - 1, "P", "end")}
    <line class="cursor" id="cursor" y1="${PROFILE.t}" y2="${h - b}"/>`;
  updateCursor();
}

function updateCursor() {
  const { x, e } = profileXY();
  const c = $("cursor");
  if (!c) return;
  c.setAttribute("x1", x(state.frame));
  c.setAttribute("x2", x(state.frame));
  $("frameLabel").textContent = `${e[state.frame].toFixed(1)} kcal/mol`;
}

main().catch((err) => {
  $("title").textContent = "This reaction did not load";
  $("summary").textContent = `${err.message}. Check the link, or go back to the list of reactions.`;
});
