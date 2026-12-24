// Playback along a path: with `visit`, every listed frame is shown in order however late the browser's frames come.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { animate } from "../site/src/scripts/playback.js";

const real = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame, now: performance.now };
let clock, queued;
beforeEach(() => {
  clock = 0;
  queued = null;
  performance.now = () => clock;
  globalThis.requestAnimationFrame = (f) => { queued = f; return 1; };
  globalThis.cancelAnimationFrame = () => { queued = null; };
});
afterAll(() => {
  performance.now = real.now;
  globalThis.requestAnimationFrame = real.raf;
  globalThis.cancelAnimationFrame = real.caf;
});

const N = 127, SAMPLES = [1, 6, 13, 19, 58, 59, 61, 120];
// Play `ticks` frames of the browser, each `late` ms after the last; every picture takes 3 s to draw.
async function play(mode, { at = 0, speed = 1, late = 900, ticks = 60, visit = () => SAMPLES, wait = true } = {}) {
  const seen = [], settings = { mode, speed };
  let ended = 0;
  const cancel = animate(settings, { n: N, at, duration: 6500, stops: null, visit,
    onFrame: (pos) => { seen.push(pos); return wait ? Promise.resolve().then(() => { clock += 3000; }) : undefined; },
    onEnd: () => { ended++; } });
  for (let i = 0; i < ticks && !ended; i++) {
    for (let k = 0; k < 4; k++) await Promise.resolve();
    clock += late;
    const tick = queued;
    queued = null;
    tick?.(clock);
  }
  for (let k = 0; k < 4; k++) await Promise.resolve();
  return { seen, ended, cancel, settings };
}
const sampled = (seen) => seen.filter((p) => SAMPLES.includes(p));

test("once: late frames at any speed visit each sample in order, then end", async () => {
  for (const [late, speed] of [[900, 1], [900, 3], [16, 3], [16, 1]]) {
    const { seen, ended } = await play("once", { late, speed, ticks: 2000 });
    expect(sampled(seen)).toEqual(SAMPLES);
    expect([seen[0], seen.at(-1), ended]).toEqual([0, N - 1, 1]);
  }
});

test("back and forth: each sample both ways, and both ends", async () => {
  const { seen, ended } = await play("bounce", { late: 5000, ticks: 27 });
  expect(seen).toEqual([0, ...SAMPLES, 126, ...SAMPLES.toReversed(), 0, ...SAMPLES, 126]);
  expect(ended).toBe(0);
});

test("loop: the end, then the start again", async () => {
  const { seen } = await play("loop", { late: 5000, ticks: 19 });
  expect(seen).toEqual([0, ...SAMPLES, 126, 0, ...SAMPLES, 126]);
});

test("resumes from a paused frame, and a cancelled wait goes no further", async () => {
  const { seen, cancel } = await play("once", { at: 40, late: 5000, ticks: 2 });
  expect(seen).toEqual([40, 58, 59]);
  cancel();
  expect(queued).toBeNull();
  let free;
  const shown = [];
  animate({ mode: "once", speed: 1 }, { n: N, at: 0, duration: 6500, visit: () => SAMPLES, onFrame: (p) => { shown.push(p); return new Promise((done) => { free = done; }); }, onEnd: () => shown.push("end") })();
  free();
  await Promise.resolve();
  expect([shown, queued]).toEqual([[0], null]);
});

test("without samples to visit, the clock alone decides", async () => {
  for (const visit of [null, () => null]) {
    const { seen } = await play("once", { late: 650, ticks: 3, visit, wait: false });
    seen.forEach((p, k) => expect(p).toBeCloseTo(12.6 * k));
  }
});
