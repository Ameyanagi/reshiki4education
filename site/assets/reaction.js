import { atomShare, orbitalLabel } from "./orbitals.js";
import { cached, cancelBackground, orbitalMesh } from "./orbital-client.js";
import { chemTitle, esc, num, onThemeChange, reducedMotion, showDrawing, zoomDrawing } from "./chem.js";
import { createStage, PAIRS } from "./stage.js";
import { figureMenu, saveBlob } from "./figmenu.js";

const $ = (id) => document.getElementById(id);
const GEOMS = ["reactant", "ts", "product"];
const GEOM_NAMES = { reactant: "reactant", ts: "transition state", product: "product" };
const GEOM_TITLES = { reactant: "Reactant", ts: "Transition state", product: "Product" };
const GEOM_SHORT = { reactant: "R", ts: "TS‡", product: "P" };
const TRACK_PREFIX = { reactant: "Reactant", ts: "TS", product: "Product" };
const minus = (label) => label.replace("-", "−");

const id = new URLSearchParams(location.search).get("id");
const base = `data/${encodeURIComponent(id)}/`;
// `mode` chooses localized orbitals (`ibos`, indices into ibo.ibos, several at once) or one
// canonical orbital (`track`, index into path.tracks, or -1 for none).
const state = { frame: 0, mode: "mo", ibos: new Set(), track: -1, iso: 0.04, playing: false, waiting: false };
let manifest, frames, energies, stationFrame, path, ibo, stage, prep, geo;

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
  stationFrame = { reactant: 0, ts: energies.indexOf(Math.max(...energies)), product: energies.length - 1 };
  if (manifest.path_orbitals) path = await json(manifest.path_orbitals).catch(() => null);
  if (manifest.ibo_path) ibo = await json(manifest.ibo_path).catch(() => null);
  if (ibo) {
    // Start with the three localized orbitals that change most.
    state.mode = "ibo";
    ibo.ibos.map((o, i) => [Math.abs(o.delta_population ?? 0), i]).sort((a, b) => b[0] - a[0]).slice(0, 3).forEach(([, i]) => state.ibos.add(i));
  }

  $("explore").hidden = false;
  stage = createStage($("viewer"));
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
  renderFiles();
  $("commands").textContent = (manifest.commands ?? []).join("\n");
}

/* ---------- Files ---------- */

const DRAWING_NAMES = { scheme: "Reaction scheme", mechanism: "Mechanism with curved arrows", profile: "Energy profile (schematic)",
  "mo-reactant": "Orbital energy levels of the reactant", "mo-ts": "Orbital energy levels of the transition state", "mo-product": "Orbital energy levels of the product" };

function renderFiles() {
  const files = manifest.files ?? [];
  const has = (f) => files.includes(f);
  const link = (f, text) => `<a href="${base}${esc(f)}" download>${text}</a>`;
  const e = manifest.irc_kcal, lo = Math.min(...e), hi = Math.max(...e);
  const curve = `<svg viewBox="0 0 120 80" aria-hidden="true"><path d="${e.map((v, i) => `${i ? "L" : "M"}${(10 + (i / (e.length - 1)) * 100).toFixed(1)},${(68 - ((v - lo) / (hi - lo || 1)) * 56).toFixed(1)}`).join("")}"/></svg>`;
  const card = ({ thumb, title, text, links }) => `<li class="card"><div class="card-thumb">${thumb}</div>
    <p><b>${esc(title)}</b><span>${esc(text)}</span><span class="card-links">${links.join("")}</span></p></li>`;
  const picture = (f) => `<img src="${base}${esc(f)}"alt="">`;
  // ReShiki's MO diagrams are left out while their energy axis is unverified.
  const stems = files.filter((f) => f.endsWith(".rsk")).map((f) => f.slice(0, -4)).filter((s) => !(manifest.figures?.mo?.status && s.startsWith("mo-")));
  const data = [[manifest.ibo_path, "Localized orbitals along the path", "Coefficients for the 3D view (JSON)"],
    [manifest.path_orbitals, "Canonical orbitals along the path", "Coefficients and energies for the 3D view (JSON)"],
    ["manifest.json", "Energies and text of this page", "Barrier, IRC energies, captions and commands (JSON)"]].filter(([f]) => f);
  const groups = [
    ["Structures", [
      ...GEOMS.filter((g) => has(`${g}.xyz`)).map((g) => card({ thumb: has(`${g}-2d.svg`) ? picture(`${g}-2d.svg`) : "", title: GEOM_TITLES[g],
        text: "Optimized structure, Cartesian coordinates", links: [link(`${g}.xyz`, "XYZ")] })),
      ...(has("irc.xyz") ? [card({ thumb: curve, title: "Reaction path", text: `${e.length} structures along the IRC, in order`, links: [link("irc.xyz", "XYZ")] })] : []),
    ]],
    ["Drawings", stems.map((s) => card({ thumb: has(`${s}.svg`) ? picture(`${s}.svg`) : "", title: DRAWING_NAMES[s] ?? s, text: "Editable in ReShiki",
      links: [link(`${s}.rsk`, "ReShiki file"), ...["svg", "png"].filter((x) => has(`${s}.${x}`)).map((x) => link(`${s}.${x}`, x.toUpperCase()))] }))],
    ["Data", data.map(([f, title, text]) => card({ thumb: `<span class="glyph" aria-hidden="true">{ }</span>`, title, text, links: [link(f, "JSON")] }))],
  ];
  $("files").innerHTML = groups.filter(([, cards]) => cards.length).map(([name, cards]) => `<h3>${name}</h3><ul class="cards">${cards.join("")}</ul>`).join("") +
    `<details class="allfiles"><summary>All ${files.length} files by name</summary><ul class="downloads">${files.map((f) => `<li>${link(f, esc(f))}</li>`).join("")}</ul></details>`;

  $("zipAll").addEventListener("click", async (ev) => {
    const names = [...new Set([...files, "manifest.json", manifest.ibo_path].filter(Boolean))];
    const button = ev.currentTarget;
    button.disabled = true;
    $("zipNote").textContent = "Collecting the files…";
    try {
      const { zip } = await import("./zip.js");
      const entries = await Promise.all(names.map(async (name) => {
        const r = await fetch(base + name);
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

/* ---------- Figures ---------- */

const CHART_SCALE = 4; // ReShiki's chart figures are exported small; its drawings use the default
const FORMATS = [["svg", "SVG"], ["png", "PNG"], ["mp4", "MP4 video"], ["gif", "GIF"], ["poster", "Still picture (PNG)"], ["rsk", "ReShiki file (.rsk)"]];
const fileItems = (files) => FORMATS.filter(([k]) => files[k]).map(([k, label]) => ({ label, href: base + files[k], download: files[k] }));
let figureCount = 0;
const figureOf = {};

// One numbered figure in `host`. `fill(body)` adds the picture, which brings its own menu.
function addFigure(key, host, { caption, fill, half = false, action }) {
  const n = (figureOf[key] = ++figureCount);
  const fig = document.createElement("figure");
  fig.className = `fig${half ? " fig-half" : ""}`;
  fig.id = `figure-${n}`;
  const body = document.createElement("div");
  body.className = "fig-body";
  fill(body);
  const cap = document.createElement("figcaption");
  cap.innerHTML = `<p><b>Figure ${n}.</b> ${caption}</p>`;
  if (action) {
    const tools = document.createElement("p");
    tools.className = "fig-tools";
    tools.append(action);
    cap.append(tools);
  }
  fig.append(body, cap);
  host.append(fig);
  return fig;
}

function button(text, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "linklike";
  b.textContent = text;
  b.addEventListener("click", () => onClick(b));
  return b;
}

// A ReShiki drawing: its exported image, with the files and the live zoomable drawing in its menu.
function drawing(files, alt, scale) {
  const frame = document.createElement("div");
  frame.className = "drawing-frame";
  const el = document.createElement("div");
  el.className = "drawing";
  frame.append(el);
  showDrawing(el, base + (files.svg ?? files.png), alt, files.svg ? scale : 0.5);
  let zoomed = false;
  figureMenu(frame, () => [
    ...fileItems(files),
    files.rsk && !zoomed && { label: "Zoom (live drawing)", run: async () => {
      zoomed = true;
      frame.dataset.note = "Loading ReShiki…";
      try {
        await zoomDrawing(el, base + files.rsk, alt, scale);
        delete frame.dataset.note;
      } catch {
        zoomed = false;
        frame.dataset.note = "The live drawing did not load";
      }
    } },
  ].filter(Boolean), alt);
  return frame;
}

// ReShiki's own animation: a video with a poster frame, or a GIF. Nothing plays until asked.
function motion(a, alt) {
  const el = document.createElement("div");
  el.className = "plate motion";
  const poster = a.poster ?? a.png;
  if (a.mp4)
    el.innerHTML = `<video controls muted playsinline preload="${poster ? "none" : "metadata"}" ${reducedMotion() ? "" : "loop"}
      ${poster ? `poster="${base}${esc(poster)}"` : ""} aria-label="${esc(alt)}"><source src="${base}${esc(a.mp4)}" type="video/mp4"></video>`;
  else if (a.gif && !reducedMotion()) el.innerHTML = `<img src="${base}${esc(a.gif)}" alt="${esc(alt)}" loading="lazy">`;
  else if (a.gif) el.append(button("Play the animation", () => { el.innerHTML = `<img src="${base}${esc(a.gif)}" alt="${esc(alt)}">`; }));
  figureMenu(el, () => fileItems(a), alt);
  return el;
}

// The computed IRC as a figure in ReShiki's profile style: every IRC step is a point, with level
// bars at the reactant, transition state and product. Black on white, like ReShiki's exports.
function ircSvg() {
  const e = manifest.irc_kcal, n = e.length, ts = e.indexOf(Math.max(...e));
  const W = 560, H = 370, L = 66, T = 36, B = 52, PAD = 30;
  const ticks = niceTicks(Math.min(...e), Math.max(...e), 5);
  const lo = Math.min(...e, ...ticks), hi = Math.max(...e, ...ticks);
  const x = (i) => L + PAD + (i / (n - 1)) * (W - L - 2 * PAD - 8), y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const font = `font-family="Helvetica, Arial, sans-serif"`;
  const level = (i, name, above) => `<line x1="${x(i) - 20}" x2="${x(i) + 20}" y1="${y(e[i])}" y2="${y(e[i])}" stroke="#000" stroke-width="3"/>
    <text x="${x(i)}" y="${y(e[i]) + (above ? -12 : 22)}" text-anchor="middle" font-size="15" ${font} stroke="#fff" stroke-width="4" paint-order="stroke">${name} ${num(e[i])}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>
    <line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="#000"/>
    ${ticks.map((t) => `<line x1="${L - 5}" x2="${L}" y1="${y(t)}" y2="${y(t)}" stroke="#000"/><text x="${L - 9}" y="${y(t) + 4.5}" text-anchor="end" font-size="13" ${font}>${num(t, 0)}</text>`).join("")}
    <text transform="translate(16 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle" font-size="14" ${font}>ΔE (kcal/mol)</text>
    <line x1="${L}" x2="${W - 8}" y1="${H - B}" y2="${H - B}" stroke="#000"/>
    ${[0, ts, n - 1].map((i) => `<line x1="${x(i)}" x2="${x(i)}" y1="${H - B}" y2="${H - B + 5}" stroke="#000"/><text x="${x(i)}" y="${H - B + 19}" text-anchor="middle" font-size="13" ${font}>${i}</text>`).join("")}
    <text x="${(x(0) + x(n - 1)) / 2}" y="${H - 8}" text-anchor="middle" font-size="14" ${font}>Reaction coordinate (IRC step)</text>
    <text x="${L + 8}" y="${T + 12}" font-size="12" ${font}>${esc(manifest.level.split(",")[0])} IRC, ${n} points</text>
    <path d="${e.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("")}" fill="none" stroke="#000" stroke-width="1"/>
    ${e.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="1.5"/>`).join("")}
    ${level(0, "R", e[0] >= e[n - 1])}${level(ts, "TS‡", true)}${level(n - 1, "P", e[0] < e[n - 1])}</svg>`;
}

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

function ircFigure(schematic) {
  const svg = ircSvg();
  const el = document.createElement("div");
  el.className = "drawing plate irc";
  el.innerHTML = svg;
  el.firstElementChild.setAttribute("role", "img");
  el.firstElementChild.setAttribute("aria-label", `Energy along the computed reaction path: ${manifest.title}`);
  figureMenu(el, () => [
    { label: "SVG", run: () => saveBlob(new Blob([svg], { type: "image/svg+xml" }), `${id}-irc.svg`) },
    { label: "PNG", run: async () => saveBlob(await png(svg), `${id}-irc.png`) },
    { label: "Path structures (irc.xyz)", href: base + "irc.xyz", download: "irc.xyz" },
    ...(schematic?.rsk ? [{ label: "ReShiki's schematic profile (.rsk)", href: base + schematic.rsk, download: schematic.rsk }] : []),
  ], "energy along the reaction path");
  return el;
}

const toExplorer = () => $("explore").scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
const show3d = (key) => button("Turn it in 3D", () => {
  const ti = trackOf(key);
  setMode("mo");
  if (ti >= 0) setTrack(ti);
  goTo(stationFrame[key.geometry]);
  toExplorer();
});
const sentence = (s) => s[0].toUpperCase() + s.slice(1);
const letter = (i) => String.fromCharCode(97 + i);
const list = (items) => (items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

// Lettered parts of one figure: pictures of the same kind side by side.
function strip(body, items) {
  body.classList.add("panels");
  items.forEach(({ title, sub, files, alt, action, scale }, i) => {
    const el = document.createElement("div");
    el.className = "panel";
    const cap = document.createElement("p");
    cap.className = "panel-cap";
    cap.innerHTML = `<b>(${letter(i)})</b> ${esc(title)}${sub ? `<span>${esc(sub)}</span>` : ""}`;
    el.append(drawing(files, alt, scale), cap);
    if (action) {
      const tools = document.createElement("p");
      tools.className = "fig-tools";
      tools.append(action);
      el.append(tools);
    }
    body.append(el);
  });
}

function renderFigures() {
  const f = manifest.figures ?? {};
  const host = $("figures");
  const names = manifest.names?.reactant?.length && manifest.names?.product?.length
    ? ` ${esc(sentence(manifest.names.reactant.join(" + ")))} gives ${esc(manifest.names.product.join(" + "))}.` : "";

  // The ReShiki path animation leads the page when there is one; otherwise the mechanism does.
  if (f.animation?.mp4 || f.animation?.gif)
    addFigure("animation", $("heroFigure"), {
      caption: esc(f.animation.caption ?? `The reaction path from reactant to product, animated by ReShiki (${manifest.level}).`),
      fill: (body) => body.append(motion(f.animation, `Animation of the reaction path: ${manifest.title}`)),
      action: button("Turn it yourself", toExplorer),
    });
  const lead = manifest.mechanism ?? { svg: "scheme.svg", png: "scheme.png", rsk: "scheme.rsk" };
  addFigure("mechanism", figureOf.animation ? host : $("heroFigure"), {
    caption: esc(lead.caption ?? (manifest.mechanism ? "Mechanism, with curved arrows for the movement of electron pairs." : "Reaction scheme.")) + names,
    fill: (body) => body.append(drawing(lead, `${manifest.mechanism ? "Mechanism" : "Reaction scheme"}: ${manifest.title}`)),
  });

  // The energy along the computed IRC: ReShiki's own IRC profile when the data has one, otherwise
  // drawn here from the IRC energies. (ReShiki's placed profile is a schematic curve, kept in Files.)
  const real = f.irc_profile;
  const fig = addFigure("profile", host, {
    caption: esc(real?.caption ?? `Energy along the computed reaction path (IRC, ${manifest.level}); each point is one IRC step.`) +
      ` Forward barrier ${num(manifest.barrier_kcal.forward)} kcal/mol, reaction energy ${num(manifest.energies_kcal.product)} kcal/mol.`,
    half: true, fill: (body) => body.append(real ? drawing(real, `Energy along the reaction path: ${manifest.title}`, CHART_SCALE) : ircFigure(f.profile)),
    action: button("Follow this path in 3D", toExplorer),
  });
  // The profile shares its row with the reading notes.
  $("look").classList.add("fig-half");
  fig.after($("look"));
  $("notes").classList.add("alone");

  // ReShiki's pictures of the orbitals at the reactant, transition state and product.
  if (f.orbitals?.length)
    addFigure("orbitals", host, {
      caption: `Orbitals at the reactant, transition state and product, drawn by ReShiki (${esc(manifest.level)}).`,
      fill: (body) => strip(body, f.orbitals.map((o) => {
        const key = manifest.key_orbitals?.find((k) => k.geometry === o.geometry && minus(k.orbital) === minus(o.orbital));
        const title = `${minus(o.orbital)} of the ${GEOM_NAMES[o.geometry]}`;
        return { title: o.caption ?? key?.caption ?? title, sub: o.caption || key ? title : "", files: o, alt: title, action: path && show3d(o) };
      })),
    });

  // ReShiki's MO diagrams stay out of the page while their energy axis is unverified.
  const mo = f.mo?.status ? [] : GEOMS.filter((g) => f.mo?.[g]);
  if (mo.length)
    addFigure("mo", host, {
      caption: `Orbital energy levels of ${list(mo.map((g, i) => `(${letter(i)}) the ${GEOM_NAMES[g]}`))} (${esc(manifest.level)}).`,
      fill: (body) => strip(body, mo.map((g) => ({ title: GEOM_TITLES[g], files: f.mo[g], alt: `Orbital energy levels of the ${GEOM_NAMES[g]}`, scale: CHART_SCALE }))),
    });

  // Localized orbitals: their own animation, pictures and the curly arrows ReShiki infers from them.
  const ibo = f.ibo; // shadows the path data on purpose: these are the figures
  if (!ibo || !(ibo.animation || ibo.pictures?.length || ibo.arrows)) return;
  $("ibo").hidden = false;
  if (ibo.note) $("iboNote").textContent = ibo.note;
  const iboHost = $("iboFigures");
  if (ibo.animation)
    addFigure("iboAnimation", iboHost, {
      caption: esc(ibo.animation.caption ?? `Localized orbitals along the reaction path, animated by ReShiki (${manifest.level}).`),
      fill: (body) => body.append(motion(ibo.animation, `Localized orbitals along the reaction path: ${manifest.title}`)),
    });
  if (ibo.pictures?.length)
    addFigure("iboPictures", iboHost, {
      caption: `Localized orbitals drawn by ReShiki (${esc(manifest.level)}).`,
      fill: (body) => strip(body, ibo.pictures.map((p) => ({ title: p.caption ?? "", files: p, alt: p.caption ?? "Localized orbital" }))),
    });
  if (ibo.arrows) {
    addFigure("iboArrows", iboHost, {
      caption: esc(ibo.arrows.caption ?? "Curly arrows placed by ReShiki from the localized orbitals. They are inferences from xTB orbitals, not a verified mechanism."),
      fill: (body) => body.append(drawing(ibo.arrows, `Curly arrows placed by ReShiki: ${manifest.title}`)),
    });
  }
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
  if (state.mode === "ibo") return [...state.ibos].sort((a, b) => a - b).map((i) => ({ url: base + manifest.ibo_path, ibo: i, sample, iso: state.iso }));
  return state.track >= 0 ? [{ url: base + manifest.path_orbitals, track: state.track, sample, iso: state.iso }] : [];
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
  stage.setAtoms(frames[state.frame], manifest.changing_bonds ?? []);
  const jobs = samples().length ? jobsAt(nearestSample(state.frame)) : [];
  const sample = jobs.length ? jobs[0].sample : -1;
  const key = JSON.stringify(jobs);
  wanted = key;
  // A localized orbital keeps its own colour pair; a canonical orbital uses the two phase colours.
  const show = (meshes) => stage.setSurfaces(meshes.map((mesh, i) => ({ mesh, pair: jobs[i].ibo })));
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
      stage.render();
      $("status").textContent = "";
    }).catch((err) => { if (wanted === key) $("status").textContent = `The orbital could not be drawn (${err.message}).`; });
  }
  stage.render();
  renderReadout(sample);
  updateCursor();
  const geom = stationAt(state.frame);
  document.querySelectorAll("#stations button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.geom === geom)));
  document.querySelectorAll("#tracks button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.track) === state.track)));
  $("isoControl").hidden = !jobs.length;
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
  $("ibos").querySelectorAll("input").forEach((box) => box.addEventListener("change", () => {
    stop();
    state.ibos[box.checked ? "add" : "delete"](Number(box.dataset.ibo));
    prepare();
    drawChart();
    render();
  }));
}

/* ---------- Chart: ReShiki-style energy profile above, followed orbitals below, one path axis ---------- */

function niceTicks(lo, hi, about) {
  const raw = (hi - lo) / about;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  // Ticks run out to the round values that enclose the data, as on ReShiki's axes.
  const out = [];
  for (let t = Math.floor(lo / step + 1e-9); t <= Math.ceil(hi / step - 1e-9); t++) out.push(t * step);
  return out;
}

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
  });
  onThemeChange(() => { stage.retheme(); stage.render(); });
  document.querySelectorAll("#modes button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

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
  $("title").textContent = "This reaction did not load";
  $("summary").innerHTML = `${esc(err.message)}. Check the link, or go back to the <a href="./">list of reactions</a>.`;
});
