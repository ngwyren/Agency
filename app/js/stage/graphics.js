/* Graphics levels (Low, Medium, High) and render resolution: the Auto ladder that holds the frame rate. */
import { toast } from '../lib/dom.js';
import { renderer } from './core.js';
import { setShadows } from './lighting.js';
import { resize, wake } from './loop.js';
import { engine } from './pipeline.js';

const DPR_CAP = Math.min(window.devicePixelRatio || 1, 2);
let dpr = Math.min(DPR_CAP, 1.5); // the scene's own pixels to a CSS pixel
/* Graphics settings, like a game's: three levels, Low, Medium and High. Until one is picked in the menu, the app starts on
   Medium and holds the frame rate by walking a ladder of steps (render resolution goes first, then the level), climbing
   to High when the machine has room to spare. */
/* [level, resolution, full]. The resolution is the scene's: 1 = the screen's pixel density capped at 1.5x. With `full` the
   picture is still the screen's own (2x on a retina screen): the frames add up to it (TAAU, see pipeline.js), so the scene can
   be drawn at 1.125x and be seen at 2x. That costs an eighth more than showing the 1.125x picture as it is, where drawing it
   all at 2x doubles the frame (measured on the CPU renderer); at 1x it costs what the plain 1.125x picture did, and is still
   the sharper of the two. The top step draws all of the screen's pixels, for machines that can. Without `full` the screen
   shows the scene's pixels as they are: for machines on which even the little that TAAU costs is too much. */
const STEPS = [
  [2, 1.34, 1],
  [2, 1, 1],
  [2, 0.75, 1],
  [1, 0.75, 1],
  [1, 0.6, 1],
  [1, 0.6, 0],
  [0, 0.6, 0],
  [0, 0.45, 0],
];
const pixelsFor = (tier, share) => {
  const pr = Math.min(DPR_CAP, Math.min(DPR_CAP, 1.5) * share);
  return tier >= 1 ? Math.max(Math.min(1, DPR_CAP), pr) : Math.max(0.6, pr);
}; // Medium and High never drop below 1:1
// what a step comes to on this screen: the level, the scene's pixels and the picture's to a CSS pixel
const drawn = ([tier, share, full]) => [tier, pixelsFor(tier, share), full ? DPR_CAP : pixelsFor(tier, share)];
// A plain 1x screen has nothing between the levels: steps that would change nothing there are left out, so Auto loses no
// seconds on them
const LADDER = STEPS.filter((s, i) => !i || drawn(s).join() !== drawn(STEPS[i - 1]).join());
const SCREEN_MS = [20.8, 22.2, 25]; // frame times of 48, 45 and 40 Hz screens
const PRESET = { high: [2, 1, 1], medium: [1, 0.75, 1], low: [0, 0.6, 0] };
const gfx = {
  mode: (() => {
    try {
      return localStorage.getItem('dmc-gfx') || 'auto';
    } catch (e) {
      return 'auto';
    }
  })(),
  step: -1,
  scale: 1, // the scene's pixels against the picture's, along one side
  avg: 16.7,
  jit: 4,
  fps: 60,
  calm: 0,
  slowN: 0,
  fastN: 0,
  climbedAt: 0,
  blocked: {},
  work: 0, // ms of the processor's own work in a frame (script and handing the frame to the GPU), smoothed
  screen: 0, // ms between two refreshes of this screen, once known
  cap: 0, // a frame time that lower graphics did not shorten (see gfxStep): the frames are held back by something else
  held: 0, // the frame time at the last step down
  noGain: 0, // steps down in a row that left the frame time as it was
  from: -1, // the step that row began on
  cut: false, // Auto itself turned the shadows off during that row
  since: 0, // when Auto took the step it is on
  kept: -1, // the step remembered for the next visit
  loadFrom: 0, // when furniture began arriving, while it still is (see gfxLoading)
};
/* The screen's refresh interval: the shortest steady gap between animation frames seen so far (the middle one of five in a
   row, so a lone short gap after a long frame does not count). Read on every animation frame, drawn or not: before the office
   has loaded the page has nothing to draw, and its frames come exactly as fast as the screen refreshes. */
const beat = new Float32Array(5),
  beatSorted = new Float32Array(5);
let beatN = 0;
function gfxBeat(dt) {
  if (!(dt > 2 && dt < 100)) return;
  beat[beatN++ % 5] = dt;
  if (beatN < 5) return;
  beatSorted.set(beat);
  beatSorted.sort();
  if (!gfx.screen || beatSorted[2] < gfx.screen) gfx.screen = beatSorted[2];
}
/* The step this machine holds is remembered for the next visit, which then opens on it: a fast machine is sharp from the first
   second, and a slow one does not stutter its way down again. A step counts as held after 8 s of steady frames on it; a step
   down is remembered at once. */
const STEP_KEY = 'dmc-gfx-step';
function keepStep() {
  if (gfx.kept === gfx.step) return;
  gfx.kept = gfx.step;
  try {
    localStorage.setItem(STEP_KEY, LADDER[gfx.step].join());
  } catch (e) {}
}
function keptStep() {
  try {
    const was = localStorage.getItem(STEP_KEY);
    return LADDER.findIndex(x => x.join() === was); // by what the step is, not its number: the ladder may change
  } catch (e) {
    return -1;
  }
}
const initGraphics = () => renderer.setPixelRatio(dpr);
/* Low has a scene pass of its own, so going there or back needs nearly every shader again. They are built first, while the
   old picture goes on; only then does the step take effect. */
let asked = 0;
function gfxApply(step) {
  const turn = ++asked;
  if (!engine || !engine.turns(step[0])) return gfxPut(step);
  gfx.calm = Infinity;
  engine.ahead(step[0]).then(() => {
    if (turn === asked) gfxPut(step);
  });
}
function gfxPut(step) {
  const [tier, pr, full] = drawn(step),
    out = engine === false ? pr : full; // without the effects (engine false) nothing builds the larger picture
  dpr = pr;
  gfx.scale = pr / out;
  if (engine) engine.level = tier;
  if (Math.abs(out - renderer.getPixelRatio()) > 0.01) {
    renderer.setPixelRatio(out);
    resize();
  }
  gfx.calm = performance.now() + 1800;
  gfx.slowN = gfx.fastN = 0; // shaders recompile after a change: don't judge those frames
}
function gfxStart() {
  // returns the tier to start on
  if (gfx.mode !== 'auto') {
    const p = PRESET[gfx.mode] || PRESET.high;
    gfxApply(p);
    return p[0];
  } // an old saved 'cinematic' opens on High
  // Auto starts on the step this machine held last time. The first time it starts on Medium and climbs to High once the
  // machine shows it holds 60 frames a second there: starting on High made a slow machine stutter for its first seconds,
  // then stutter again at each step down (every level change rebuilds shaders). A step up costs one such rebuild, on a
  // machine that has the time for it.
  gfx.kept = keptStep();
  gfx.step = gfx.kept >= 0 ? gfx.kept : LADDER.findIndex(x => x[0] <= 1);
  gfx.since = performance.now();
  const st = LADDER[gfx.step];
  gfxApply(st);
  return st[0];
}
const gfxCalm = (ms = 2500) => {
  gfx.calm = Math.max(gfx.calm, performance.now() + ms);
  gfx.slowN = gfx.fastN = 0;
}; // loads and shader compiles stall the page: not the GPU's fault
/* Furniture arriving stalls frames (a file read, textures sent up, shaders built for a first draw), every time the view
   zooms in on something new: Auto does not judge those frames, nor the second after them. It used to, and a machine that
   draws the office easily was stepped down while it loaded, then had to earn each step back (or lost one for the visit,
   having climbed to it while more was loading). Only for the first 15 s of a stretch: on a slow connection furniture
   arrives for minutes, and a slow machine must still be helped meanwhile. */
function gfxLoading(busy, now) {
  if (!busy) {
    gfx.loadFrom = 0;
    return;
  }
  if (!gfx.loadFrom) gfx.loadFrom = now;
  if (now - gfx.loadFrom > 15000) return;
  gfx.calm = Math.max(gfx.calm, now + 1000);
  gfx.slowN = gfx.fastN = 0;
}
function gfxWatch(ft, now, work) {
  if (work < 250) gfx.work += (work - gfx.work) * (gfx.work ? 0.08 : 1);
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
  /* Slow frames that come dead steady are not always a slow GPU. Lower graphics would cost picture and win nothing when:
     - the frames come as fast as this page has ever seen them come (gfx.screen): a browser saving battery holds 30 a second
       (Low Power Mode, battery saver), a 40 to 50 Hz screen holds its own rate;
     - lower graphics were tried and changed nothing (gfx.cap, set in gfxStep).
     A screen known to refresh faster that shows a steady 30 or 40 a second is something else: a GPU that misses every other
     refresh, and it must step down. (Any steady 30 or 40 used to count as a cap, whatever the screen: a laptop that could
     not hold a step it had climbed to then stayed on that step at 30 frames a second.) */
  const steady = gfx.jit < 2;
  if (gfx.cap && gfx.avg < gfx.cap * 0.8) gfx.cap = 0; // the frames come faster again: what held them back is gone
  let capped;
  if (gfx.cap) capped = gfx.avg < gfx.cap + 2.5;
  else if (gfx.screen) capped = steady && gfx.avg < gfx.screen + 1.5;
  else {
    // the screen's rate is not known yet: take the usual caps for one (30 a second, and 48, 45 and 40 Hz screens)
    capped = steady && Math.abs(gfx.avg - 33.3) < 2.5;
    for (const p of SCREEN_MS) capped = capped || (steady && Math.abs(gfx.avg - p) < 0.8);
  }
  if (gfx.avg > 21 && !capped) {
    gfx.fastN = 0;
    if (++gfx.slowN > 30) gfxStep(1, now);
  } // under ~48 fps for half a second: step down. (It was 40: between 40 and 60 a 60 Hz screen shows frames for one
  // refresh and then two, unevenly, and that reads as stutter, not as a lower frame rate)
  else {
    gfx.held = gfx.noGain = 0; // the frames are fine, or held: a later step down starts a new row
    gfx.cut = false;
    if (gfx.avg < 18.5) {
      gfx.slowN = 0;
      if (now - gfx.since > 8000) keepStep();
      // a steady 60: try one step up. After ~6 s when that changes the level (its shaders are built again, a hitch), after
      // ~3 s when it only sharpens the picture: a machine with room to spare then shows it crisp seconds sooner
      const up = LADDER[gfx.step - 1];
      if (++gfx.fastN > (up && up[0] === LADDER[gfx.step][0] ? 180 : 360)) gfxStep(-1, now);
    } else gfx.slowN = gfx.fastN = 0;
  }
}
function gfxStep(dir, now) {
  const to = gfx.step + dir;
  if (dir < 0 && (to < 0 || (gfx.blocked[to] || 0) > now)) {
    gfx.fastN = 0;
    return;
  }
  if (dir > 0) {
    /* Did the last step down change anything? Four in a row that left the frame time as it was (dead steady, and within
       2.5 ms: a screen shows a frame for a whole number of refreshes, 8 ms apart at the least) cut the GPU's work to less
       than half (see LADDER), so a GPU missing every other refresh would have caught up. It did not: the frames are held
       back by something lower graphics cannot fix (a frame-rate cap that began mid-visit, or the processor). Take the
       picture back to where the row began, and stay there until the frames come faster. */
    const same = gfx.jit < 2 && Math.abs(gfx.avg - gfx.held) < 2.5;
    gfx.noGain = same ? gfx.noGain + 1 : 0;
    if (!same) {
      gfx.from = gfx.step;
      gfx.cut = false;
    }
    gfx.held = gfx.avg;
    if (gfx.noGain >= 4) {
      gfx.cap = gfx.avg;
      gfx.held = gfx.noGain = 0;
      if (gfx.cut) setShadows(true);
      gfx.cut = false;
      if (gfx.from !== gfx.step) {
        gfx.step = gfx.from;
        gfx.since = now;
        keepStep(); // the steps down were not the machine's doing
        gfxApply(LADDER[gfx.step]);
      }
      gfx.slowN = 0;
      return;
    }
  }
  if (dir > 0 && to >= LADDER.length) {
    // already at the bottom: shadows are the last thing to go
    if (renderer.shadowMap.enabled) {
      setShadows(false);
      gfx.cut = true;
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
  gfx.since = now;
  if (dir > 0) keepStep();
  gfxApply(LADDER[to]);
}
function setGfx(mode) {
  gfx.mode = mode;
  gfx.blocked = {};
  gfx.cap = gfx.held = gfx.noGain = 0;
  gfx.cut = false;
  try {
    localStorage.setItem('dmc-gfx', mode);
  } catch (e) {}
  if (engine) gfxStart();
  wake(2500);
}

export { DPR_CAP, dpr, gfx, gfxBeat, gfxCalm, gfxLoading, gfxStart, gfxWatch, initGraphics, setGfx };
