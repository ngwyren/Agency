/* Graphics levels (Low, Medium, High) and render resolution: the Auto ladder that holds the frame rate. */
import { toast } from '../lib/dom.js';
import { renderer } from './core.js';
import { setShadows } from './lighting.js';
import { resize, wake } from './loop.js';
import { engine } from './pipeline.js';

const DPR_CAP = Math.min(window.devicePixelRatio || 1, 2);
let dpr = Math.min(DPR_CAP, 1.5);
/* Graphics settings, like a game's: three levels, Low, Medium and High. Until one is picked in the menu, the app starts on
   the best level the browser has (High on WebGPU, Medium on WebGL 2) and holds the frame rate by walking a ladder of steps
   (render resolution goes first, then the level) and climbs back when the machine has room to spare. */
// [level, resolution]: 1 = the screen's pixel density capped at 1.5x (the usual start), 1.34 climbs to the full 2x of a retina screen
const LADDER = [
  [2, 1.34],
  [2, 1],
  [2, 0.75],
  [1, 0.75],
  [1, 0.6],
  [0, 0.6],
  [0, 0.45],
];
const PRESET = { high: [2, 1], medium: [1, 0.75], low: [0, 0.6] };
const gfx = {
  mode: (() => {
    try {
      return localStorage.getItem('dmc-gfx') || 'auto';
    } catch (e) {
      return 'auto';
    }
  })(),
  step: -1,
  avg: 16.7,
  jit: 4,
  fps: 60,
  calm: 0,
  slowN: 0,
  fastN: 0,
  climbedAt: 0,
  blocked: {},
};
const pixelsFor = (tier, share) => {
  const pr = Math.min(DPR_CAP, Math.min(DPR_CAP, 1.5) * share);
  return tier >= 1 ? Math.max(Math.min(1, DPR_CAP), pr) : Math.max(0.6, pr);
}; // Medium and High never drop below 1:1
const initGraphics = () => renderer.setPixelRatio(dpr);
function gfxApply(tier, share) {
  if (engine) engine.level = tier;
  const pr = pixelsFor(tier, share);
  if (Math.abs(pr - dpr) > 0.01) {
    dpr = pr;
    renderer.setPixelRatio(dpr);
    resize();
  }
  gfx.calm = performance.now() + 1800;
  gfx.slowN = gfx.fastN = 0; // shaders recompile after a change: don't judge those frames
}
function gfxStart() {
  // once the renderer knows its backend; returns the tier to start on
  if (gfx.mode !== 'auto') {
    const p = PRESET[gfx.mode] || PRESET.high;
    gfxApply(p[0], p[1]);
    return p[0];
  } // an old saved 'cinematic' opens on High
  gfx.step = renderer.backend && renderer.backend.isWebGPUBackend ? 1 : LADDER.findIndex(x => x[0] <= 1);
  const st = LADDER[gfx.step];
  gfxApply(st[0], st[1]);
  return st[0];
}
const gfxCalm = (ms = 2500) => {
  gfx.calm = Math.max(gfx.calm, performance.now() + ms);
  gfx.slowN = gfx.fastN = 0;
}; // loads and shader compiles stall the page: not the GPU's fault
function gfxWatch(ft, now) {
  if (ft > 250) {
    if (!gfx.long) {
      gfx.long = true;
      return;
    }
    ft = 100;
  } // one long frame is a stall (compile, file load); several in a row is a slow machine
  else gfx.long = false;
  gfx.avg += (ft - gfx.avg) * 0.08;
  gfx.jit += (Math.abs(ft - gfx.avg) - gfx.jit) * 0.08;
  gfx.fps = 1000 / gfx.avg;
  if (gfx.mode !== 'auto' || engine === null || now < gfx.calm) return;
  // a browser saving battery holds a dead-steady 30 fps (Low Power Mode, battery saver): that is a cap, not a slow GPU
  const capped = Math.abs(gfx.avg - 33.3) < 2.5 && gfx.jit < 2;
  if (gfx.avg > 25 && !capped) {
    gfx.fastN = 0;
    if (++gfx.slowN > 24) gfxStep(1, now);
  } // under ~40 fps for a moment: step down
  else if (gfx.avg < 18.5) {
    gfx.slowN = 0;
    if (++gfx.fastN > 360) gfxStep(-1, now);
  } // a steady 60 for ~6 s: try one step up
  else gfx.slowN = gfx.fastN = 0;
}
function gfxStep(dir, now) {
  const to = gfx.step + dir;
  if (dir < 0 && (to < 0 || (gfx.blocked[to] || 0) > now)) {
    gfx.fastN = 0;
    return;
  }
  if (dir > 0 && to >= LADDER.length) {
    // already at the bottom: shadows are the last thing to go
    if (renderer.shadowMap.enabled) {
      setShadows(false);
      toast('Máy hơi chậm, mình tắt bóng đổ để văn phòng chạy mượt hơn. Bật lại trong Cảnh 3D.', 5000);
    }
    gfx.slowN = 0;
    return;
  }
  // the step we just climbed to was too much: never try it again this visit. Each change recompiles shaders (a visible
  // hitch), so Auto must not keep going back and forth on a machine at the edge
  if (dir > 0 && now - gfx.climbedAt < 8000) gfx.blocked[gfx.step] = Infinity;
  if (dir < 0) gfx.climbedAt = now;
  gfx.step = to;
  gfxApply(LADDER[to][0], LADDER[to][1]);
}
function setGfx(mode) {
  gfx.mode = mode;
  gfx.blocked = {};
  try {
    localStorage.setItem('dmc-gfx', mode);
  } catch (e) {}
  if (engine) gfxStart();
  wake(2500);
}

export { DPR_CAP, dpr, gfx, gfxCalm, gfxStart, gfxWatch, initGraphics, setGfx };
