// Playing a path of n frames in an explorer (Explorer.astro's play options): back and forth (the default), in a
// loop or once, at a chosen speed. The choice is remembered in this browser, and changes apply while playing.
const KEY = "ro-playback";
const MODES = ["bounce", "loop", "once"];

export function playbackSettings(section) {
  const el = (name) => section.querySelector(`[data-el="${name}"]`);
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { /* private window: defaults */ }
  const settings = { mode: MODES.includes(saved.mode) ? saved.mode : "bounce", speed: Number(saved.speed) || 1 };
  const buttons = section.querySelectorAll("[data-play-mode]");
  const sync = () => {
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.playMode === settings.mode)));
    el("speed").value = settings.speed;
    el("speedValue").textContent = `${settings.speed}×`;
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* not kept */ }
  };
  buttons.forEach((b) => b.addEventListener("click", () => { settings.mode = b.dataset.playMode; sync(); }));
  el("speed").addEventListener("input", (e) => { settings.speed = Number(e.target.value); sync(); });
  sync();
  return settings;
}

// Move from `at` along frames 0 … n − 1, calling onFrame(position) (fractional while moving) until cancelled or,
// played once, until the end, then onEnd(). One pass takes `duration` ms at 1×. With `stops` (reduced motion),
// step from stop to stop instead, one a second at 1×. When onFrame returns a promise, as for a picture still being
// drawn, the clock stands still until it resolves. While `visit` returns frames, no step passes one of them or an
// end, however late or fast it is. Returns a function that cancels.
export function animate(settings, { n, at, duration, stops, visit, onFrame, onEnd }) {
  const last = n - 1;
  let pos = at, dir = 1, raf = 0, timer = 0, then = performance.now(), live = true;
  if (pos >= last) { if (settings.mode === "bounce") dir = -1; else pos = 0; }
  // The next position after moving `step` frames, turning or wrapping at the ends; null when played once.
  const advance = (step) => {
    if (settings.mode !== "bounce") dir = 1;
    const must = visit?.();
    if (must) {
      if (pos >= last && dir > 0) {
        if (settings.mode === "once") return null;
        if (settings.mode === "loop") return 0;
        dir = -1;
      } else if (pos <= 0) dir = 1;
      return dir > 0
        ? Math.min(pos + step, last, ...must.filter((f) => f > pos))
        : Math.max(pos - step, 0, ...must.filter((f) => f < pos));
    }
    let p = pos + dir * step;
    if (p >= last) {
      if (settings.mode === "once") return null;
      if (settings.mode === "loop") p -= last;
      else { p = 2 * last - p; dir = -1; }
    } else if (p <= 0 && dir < 0) { p = -p; dir = 1; }
    return Math.max(0, Math.min(last, p));
  };
  // Show `pos`, then go on.
  const show = (next) => {
    const drawn = onFrame(pos);
    if (drawn) drawn.then(() => { then = performance.now(); if (live) next(); });
    else next();
  };
  const cancel = () => { live = false; clearTimeout(timer); cancelAnimationFrame(raf); };
  const finish = () => { pos = last; show(onEnd); };
  if (stops) {
    const step = () => {
      const ahead = dir > 0 ? stops.filter((s) => s > pos) : stops.filter((s) => s < pos).reverse();
      if (ahead.length) pos = ahead[0];
      else if (settings.mode === "once") return finish();
      else if (settings.mode === "loop") pos = stops[0];
      else { dir = -dir; return step(); }
      show(wait);
    };
    const wait = () => { timer = setTimeout(step, 1000 / settings.speed); };
    if (settings.mode !== "bounce") dir = 1;
    show(wait);
    return cancel;
  }
  const tick = (now) => {
    const next = advance((Math.max(0, now - then) / duration) * last * settings.speed);
    then = now;
    if (next === null) return finish();
    pos = next;
    show(go);
  };
  const go = () => { raf = requestAnimationFrame(tick); };
  show(go);
  return cancel;
}
