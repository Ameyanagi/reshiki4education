// The interactive parts of a conformation page (src/pages/conformations/[id].astro): the figure menus, the zip,
// and the computed structures played in the 3D stage, with their energies charted below in the style of the
// reaction explorer's profile.
import { dataUrl, esc, isScan, niceTicks, num } from "./chem.js";
import { onThemeChange, reducedMotion } from "./dom.js";
import { createStage } from "./stage.js";
import { figures } from "./figures.js";

const root = document.getElementById("page");
const id = root.dataset.id;
const file = (name) => dataUrl(id, name);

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

async function explorer(section) {
  const el = (name) => section.querySelector(`[data-el="${name}"]`);
  const manifest = await (await fetch(file("manifest.json"))).json();
  const r = await fetch(file(manifest.frames));
  if (!r.ok) throw new Error(`${manifest.frames} did not load (HTTP ${r.status})`);
  const frames = parseXyz(await r.text()), xs = manifest.x, e = manifest.kcal, n = frames.length;
  const scan = isScan(manifest), unit = scan ? "°" : "";
  figures(root, (name) => (name === "energy" ? [{ label: "Structures (XYZ)", href: file(manifest.frames), download: manifest.frames }] : []));
  const state = { at: 0, playing: false, view: "side" };
  let raf = 0, timer = 0, geo = null;

  el("grid").hidden = false;
  const stage = createStage(el("viewer"));
  const orient = () => stage.orient(frames[0], manifest.views[state.view]);
  const lowest = Object.values(manifest.minima).find((m) => m.kcal === 0)?.name ?? "lowest structure";

  // A structure between two computed frames is drawn by interpolating the atoms, so playback runs smoothly.
  function atomsAt(t) {
    const a = Math.floor(t), b = Math.min(n - 1, a + 1), f = t - a;
    return f ? frames[a].map((atom, i) => ({ el: atom.el, xyz: atom.xyz.map((v, k) => v + (frames[b][i].xyz[k] - v) * f) })) : frames[a];
  }
  const named = (k) => manifest.points.find((p) => p.frame === k);

  function render() {
    const k = Math.round(state.at);
    stage.setAtoms(atomsAt(state.at));
    stage.render();
    const p = named(k);
    const where = scan ? `${xs[k]}°` : `step ${k + 1} of ${n}`;
    el("readout").innerHTML = `<p class="ro-name"><b>${p ? esc(p.name[0].toUpperCase() + p.name.slice(1)) : scan ? `${xs[k]}°` : "On the path"}</b>${p || !scan ? `, ${where}` : ""}</p>
      <p class="ro-meta">${num(e[k], 2, true)} kcal/mol relative to the relaxed ${esc(lowest)}</p>
      <p>${scan ? `${esc(manifest.coordinate.label[0].toUpperCase() + manifest.coordinate.label.slice(1))} held at ${xs[k]}°; everything else relaxed.` : "A structure on the computed reaction paths (IRC)."}</p>`;
    el("stations").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.frame) === k)));
    el("frame").value = k;
    el("frame").setAttribute("aria-valuetext", `${p ? `${p.name}, ` : ""}${where}, ${num(e[k], 1)} kcal/mol`);
    cursor();
  }
  function goTo(k) {
    stop();
    state.at = k;
    render();
  }

  el("stations").innerHTML = manifest.points.map((p) => `<button type="button" data-frame="${p.frame}" aria-pressed="false">
    <span class="st-name">${esc(p.name[0].toUpperCase() + p.name.slice(1))}</span><span class="st-e">${scan ? `${xs[p.frame]}°, ` : ""}${num(p.kcal, 1, true)} kcal/mol</span></button>`).join("");
  el("stations").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => goTo(Number(b.dataset.frame))));

  /* Chart: the energy of each computed structure, one dot each */

  function drawChart() {
    const W = el("chart").clientWidth;
    if (!W) return;
    const small = W < 460;
    const ML = 52, MR = 12, PAD = small ? 20 : 28, HP = small ? 170 : 220, H = HP + 70;
    const x0 = ML + PAD, x1 = W - MR - PAD;
    const x = (v) => x0 + ((v - xs[0]) / (xs[n - 1] - xs[0])) * (x1 - x0);
    const ticks = niceTicks(Math.min(...e), Math.max(...e), 3);
    const lo = Math.min(...e, ...ticks), hi = Math.max(...e, ...ticks);
    const y = (v) => 30 + (1 - (v - lo) / (hi - lo || 1)) * (HP - 30 - 26);
    const axisY = HP + 22;
    const xTicks = scan ? xs.filter((v) => v % (small ? 120 : 60) === 0) : niceTicks(0, n - 1, small ? 3 : 5).filter((v) => v <= n - 1);
    el("chartSvg").setAttribute("viewBox", `0 0 ${W} ${H}`);
    el("chartSvg").setAttribute("height", H);
    el("chartSvg").innerHTML = `<g class="profile">
      <text class="axis-title" transform="translate(11 ${(y(hi) + y(lo)) / 2}) rotate(-90)" text-anchor="middle">ΔE (kcal/mol)</text>
      <line class="axis" x1="${ML}" y1="${y(hi)}" x2="${ML}" y2="${y(lo)}"/>
      ${ticks.map((t) => `<line class="axis" x1="${ML - 5}" x2="${ML}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${ML - 8}" y="${y(t) + 4}" text-anchor="end">${num(t, 0)}</text>`).join("")}
      <path class="curve" d="${e.map((v, i) => `${i ? "L" : "M"}${x(xs[i]).toFixed(1)},${y(v).toFixed(1)}`).join("")}"/>
      ${scan ? e.map((v, i) => `<circle class="dot" cx="${x(xs[i]).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.5"/>`).join("") : ""}
    </g>
    <g class="pathaxis">
      <line class="axis" x1="${x0 - PAD}" x2="${x1 + PAD}" y1="${axisY}" y2="${axisY}"/>
      ${xTicks.map((v) => `<line class="axis" x1="${x(v)}" x2="${x(v)}" y1="${axisY}" y2="${axisY + 5}"/><text class="tick" x="${x(v)}" y="${axisY + 26}" text-anchor="middle">${v}${unit}</text>`).join("")}
      <text class="axis-title" x="${(x0 + x1) / 2}" y="${H - 6}" text-anchor="middle">${esc(manifest.coordinate.label)}</text>
    </g>
    <g class="cursor"><line data-el="cursorLine" y1="${y(hi)}" y2="${axisY}"/><circle data-el="cursorDot" r="4.5"/><text data-el="cursorValue" class="value"></text></g>`;
    geo = { x, y, x0, x1 };
    el("frame").style.cssText = `left:${x0 - 12}px;width:${x1 - x0 + 24}px;top:${axisY - 12}px`;
    el("play").style.top = `${axisY - 17}px`;
    cursor();
  }

  // The cursor follows the shown structure, between computed points while playing.
  function cursor() {
    if (!geo) return;
    const a = Math.floor(state.at), b = Math.min(n - 1, a + 1), f = state.at - a;
    const cx = geo.x(xs[a] + (xs[b] - xs[a]) * f), v = e[a] + (e[b] - e[a]) * f, cy = geo.y(v);
    const left = cx > (geo.x0 + geo.x1) / 2;
    el("cursorLine").setAttribute("x1", cx);
    el("cursorLine").setAttribute("x2", cx);
    el("cursorDot").setAttribute("cx", cx);
    el("cursorDot").setAttribute("cy", cy);
    const label = el("cursorValue");
    label.textContent = f ? "" : num(v, 1, true);
    label.setAttribute("x", cx + (left ? -9 : 9));
    label.setAttribute("y", cy - 9);
    label.setAttribute("text-anchor", left ? "end" : "start");
  }

  /* Playback: the whole sequence in about seven seconds, or a few named stops without motion */

  function play() {
    state.playing = true;
    updatePlay();
    if (Math.round(state.at) >= n - 1) state.at = 0;
    if (reducedMotion()) {
      const stops = manifest.points.map((p) => p.frame).sort((a, b) => a - b);
      timer = setInterval(() => {
        const next = stops.find((f) => f > state.at);
        if (next === undefined) return stop();
        state.at = next;
        render();
      }, 1200);
      return;
    }
    const from = state.at, began = performance.now(), duration = scan ? 7000 : 9000;
    const tick = (now) => {
      state.at = Math.min(n - 1, from + ((now - began) / duration) * (n - 1));
      render();
      if (state.at >= n - 1) stop();
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(raf);
    clearInterval(timer);
    state.playing = false;
    updatePlay();
  }
  function updatePlay() {
    el("play").classList.toggle("playing", state.playing);
    el("play").setAttribute("aria-label", state.playing ? "Pause" : "Play the computed structures");
  }

  /* Events */

  el("frame").max = n - 1;
  el("frame").addEventListener("input", (ev) => goTo(Number(ev.target.value)));
  el("play").addEventListener("click", () => (state.playing ? stop() : play()));
  el("resetView").addEventListener("click", () => { state.view = "side"; el("along").setAttribute("aria-pressed", "false"); orient(); });
  if (manifest.views.newman) {
    el("along").hidden = false;
    el("along").addEventListener("click", () => {
      state.view = state.view === "side" ? "newman" : "side";
      el("along").setAttribute("aria-pressed", String(state.view === "newman"));
      orient();
    });
  }
  const svg = el("chartSvg");
  const frameAt = (clientX) => {
    const px = clientX - svg.getBoundingClientRect().left, t = Math.min(1, Math.max(0, (px - geo.x0) / (geo.x1 - geo.x0)));
    const v = xs[0] + t * (xs[n - 1] - xs[0]);
    return xs.reduce((best, xv, k) => (Math.abs(xv - v) < Math.abs(xs[best] - v) ? k : best), 0);
  };
  let dragging = false;
  svg.addEventListener("pointerdown", (ev) => {
    if (ev.button) return;
    dragging = true;
    svg.setPointerCapture(ev.pointerId);
    goTo(frameAt(ev.clientX));
  });
  svg.addEventListener("pointermove", (ev) => { if (dragging) goTo(frameAt(ev.clientX)); });
  for (const type of ["pointerup", "pointercancel"]) svg.addEventListener(type, () => { dragging = false; });
  onThemeChange(() => { stage.retheme(); stage.render(); });
  el("chartNote").textContent = scan
    ? "Each dot is one structure with the angle held. The 3D view moves between them while playing."
    : "Each step is one structure on the computed paths.";

  updatePlay();
  orient();
  new ResizeObserver(drawChart).observe(el("chart"));
  // Start at the lowest named structure.
  state.at = manifest.points.reduce((best, p) => (p.kcal < best.kcal ? p : best), manifest.points[0])?.frame ?? 0;
  render();
}

const section = document.getElementById("explore");
explorer(section).catch((err) => {
  section.querySelector(".explorer-grid").replaceWith(`The 3D view did not load (${err.message}). Reload the page; if it keeps failing, report it on GitHub.`);
});
