/* The office's rules, live: apply, save, reset (definitions in team/mechanics.js). */
import { clamp } from '../lib/util.js';
import { chars } from './characters.js';
import { G, store } from './core.js';
import { callBack, thinkSoon } from './life.js';
import { wake } from './loop.js';
import { WALKS } from '../team/life.js';
import { MECH0, MECH_DEFS } from '../team/mechanics.js';

// the office's rules (MECH_DEFS in team/mechanics.js): the live values
const MECH = { ...MECH0 },
  MECH_KEY = 'dmc-mech';
function applyMech(o, save) {
  if (o && typeof o === 'object')
    for (const [k, , , lo, hi, step] of MECH_DEFS) {
      const v = o[k] == null || o[k] === '' ? NaN : Number(o[k]);
      if (!Number.isFinite(v)) continue;
      MECH[k] = +clamp(lo + Math.round((v - lo) / step) * step, lo, hi).toFixed(4);
    }
  G.ambient = !!MECH.wander;
  if (save && store)
    try {
      store.setItem(MECH_KEY, JSON.stringify(MECH));
    } catch (_) {}
  return { ...MECH };
}
// the Quy luật sheet is gone for now: start from the defaults and drop rules saved by it, which could no longer be changed
try {
  if (store) store.removeItem(MECH_KEY);
} catch (_) {}

/* How fast someone walks: the rule's speed, but no faster than their legs carry them. A model's walk clip has its own
   stride; played faster it steps faster, and past a brisk scurry (5.5 steps a second walking, 7 hurrying) the feet would
   have to skate over the floor to keep up, so a short-legged Minion keeps to its own pace. */
const CADENCE = { walk: 5.5, hurry: 7 };
function paceOf(c, hurry) {
  // each at their own pace (team/life.js), slower when worn out, quicker when cross
  const mood = c.feelMood,
    own = (WALKS[c.id] || WALKS.You).pace * (mood === 'tired' || mood === 'sleepy' ? 0.88 : mood === 'angry' ? 1.08 : 1),
    want = (hurry ? MECH.hurry : MECH.walk) * own,
    run = hurry && c.actions?.run,
    clip = (run || c.actions?.walk)?.getClip();
  if (!clip || !c.glb) return want;
  return Math.min(
    want,
    (own * (run ? c.glb.runSpeed : c.glb.walkSpeed) * (hurry ? CADENCE.hurry : CADENCE.walk) * clip.duration) / 2,
  );
}

// read the rules, change some (the rest stay), or go back to the defaults
function mechValues() {
  return { ...MECH };
}
function setMech(o, save = true) {
  const was = MECH.wander,
    out = applyMech(o, save);
  if (was && !MECH.wander) callBack(); // no more wandering: everyone on a break comes back
  for (const id in chars) {
    const c = chars[id];
    if (c.path) c.speed = paceOf(c, c.hurry);
  } // takes effect mid-walk
  thinkSoon(MECH.every * 1000);
  wake(1500);
  return out;
}
function setAmbient(on) {
  return setMech({ wander: on ? 1 : 0 }, false);
}
function resetMech() {
  try {
    if (store) store.removeItem(MECH_KEY);
  } catch (_) {}
  return setMech(MECH0, false);
}

export { MECH, mechValues, paceOf, resetMech, setAmbient, setMech };
