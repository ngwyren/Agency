/* Office life: how each person feels, and what they do when no task needs them, run the way games run lifelike people.
   - Needs (energy, stress, social; team/life.js) drift with what someone is doing: work tires and stresses, a meeting is
     company, a break restores. A failed step adds stress, a hand-in takes a little off. The face shows them (face.js).
   - When free, a person weighs every option by how much it would help right now (utility, as in The Sims) and picks one
     of the best two: research at the desk, a coffee, a rest on a sofa when stressed, a bite at the pantry or a browse at
     the shelf. What was just done counts for less, so nobody loops on one thing.
   - Each option runs as a small state machine (go, at, back: a StateTree's states), claims its spot first (places.js:
     Smart Objects), and gives way at once when work arrives: a task's steps, meetings and hand-ins always win.
   - Nobody says a word here. What is said in the office is what the agents really said or wrote (agents/runner.js,
     agents/meeting.js, data/chat.js), so nobody walks over for a talk, or meets, without one of those behind it.
   A few people at most are away at a time, and two never leave in the same instant. */
import { REDUCE, clamp } from '../lib/util.js';
import { chars } from './characters.js';
import { G, api } from './core.js';
import { goHome, goTo } from './errands.js';
import { selId } from './input.js';
import { MECH } from './mechanics.js';
import { claim, kinds, release } from './places.js';
import { suits } from './seatfit.js';
import { S, working } from '../state.js';
import { skillOf } from '../team/growth.js';
import { ACTIVITIES, DRIFT, JOLT, NEEDS, SCORE, SCREENS } from '../team/life.js';
import { STAFF } from '../team/team.js';

const PEOPLE = ['Michael', ...STAFF];
const pick = a => a[Math.floor(Math.random() * a.length)];
const between = ([a, b]) => a + Math.random() * (b - a);
// the pause at the desk before thinking again (MECH.every: the rule "how often someone gets up")
const gap = () => MECH.every * 1000 * (0.15 + Math.random() * 0.3);

// a person's needs and plans, made on first use: needs start spread out, so the office does not move in step
function lifeOf(c) {
  if (!c.life) {
    c.life = { act: null, nextThink: performance.now() + 3000 + Math.random() * 9000, last: '' };
    c.needs = Object.fromEntries(
      NEEDS.map(([k, , v]) => [k, clamp(v + (Math.random() - 0.5) * (k === 'stress' ? 0.4 : 0.55), 0.05, 0.95)]),
    );
  }
  return c.life;
}

// what experience (team/growth.js) takes off the strain of work: up to 45% less tiring and 55% less stressful
function calmOf(id) {
  const s = skillOf(S.growth[id]);
  return { energy: 1 - 0.45 * s, stress: 1 - 0.55 * s };
}
// needs drift by what someone is doing; an activity under way gives what it gives, spread over its length
function drift(c, id, dt) {
  const n = c.needs,
    act = c.life.act;
  if (act && act.phase === 'at' && act.gives) {
    for (const k in act.gives) n[k] = clamp(n[k] + (act.gives[k] * dt) / act.dur, 0, 1);
    return;
  }
  const st = c.st,
    d = working(st) ? DRIFT.work : st === 'meet' || c.spot === 'meet' ? DRIFT.meet : c.path ? DRIFT.walk : DRIFT.desk,
    calm = calmOf(id); // the experienced tire and tense up less at the same work
  for (const k in d) {
    const f = k === 'stress' && d[k] > 0 ? calm.stress : k === 'energy' && d[k] < 0 ? calm.energy : 1;
    n[k] = clamp(n[k] + d[k] * dt * f, 0, 1);
  }
}
// a state change jolts the needs: an error stings, a hand-in is a relief (api.agent calls this)
function lifeState(id, prev, st) {
  const c = chars[id];
  if (!c || st === prev) return;
  lifeOf(c);
  const j = JOLT[st];
  if (j) for (const k in j) c.needs[k] = clamp(c.needs[k] + j[k] * (k === 'stress' && j[k] > 0 ? calmOf(id).stress : 1), 0, 1);
}

const deskAct = act => act && (act.name === 'research' || act.name === 'stay');
// free: at their desk, nothing assigned, not walking, not picked out by you (Michael only with no task running)
function isFree(id) {
  const c = chars[id];
  if (!c || !c.life || c.path || c.spot !== 'desk' || selId === id) return false;
  if (c.life.act) return false;
  if (c.st !== 'idle' && c.st !== 'done') return false;
  return !(id === 'Michael' && api.busy);
}
// called away: their own work, a meeting or a hand-in; Michael, any task at all
const calledAway = id => {
  const st = chars[id].st;
  return working(st) || st === 'meet' || st === 'deliver' || st === 'walk' || st === 'wait' || (id === 'Michael' && api.busy);
};

// stop what someone is doing; home: walk back, unless someone else has already sent them elsewhere
function stop(id, home) {
  const c = chars[id],
    act = c && c.life && c.life.act;
  if (!act) return;
  c.life.act = null;
  c.deskWork = false;
  c.life.nextThink = performance.now() + gap();
  release(id);
  if (home && act.dest && c.dest === act.dest && c.spot !== 'desk') goHome(id);
}
function finish(id, now) {
  const c = chars[id],
    act = c.life.act;
  release(id);
  c.deskWork = false;
  if (!act.away) {
    c.life.act = null;
    c.life.nextThink = act.urgent ? now : now + gap();
    return;
  }
  act.phase = 'back';
  act.label = 'Về bàn làm việc';
  goHome(id).then(() => {
    if (c.life.act === act) {
      c.life.act = null;
      c.life.nextThink = performance.now() + gap();
    }
  });
  act.dest = c.dest;
}

// go somewhere and, once there, start the clock on the activity
function walkTo(id, act, dest) {
  const c = chars[id];
  goTo(id, dest).then(ok => {
    if (c.life.act !== act) return;
    if (!ok) return stop(id, false);
    act.phase = 'at';
    act.t0 = performance.now();
    act.until = act.t0 + act.dur * 1000;
  });
  act.dest = c.dest;
}
function start(id, o, now) {
  const c = chars[id],
    a = ACTIVITIES[o.name],
    dur = between(a.secs) * (MECH.linger || 1);
  const act = {
    name: o.name,
    label: a.label,
    gives: a.gives,
    dur,
    phase: 'at',
    t0: now,
    until: now + dur * 1000,
    away: a.where !== 'desk',
  };
  c.life.act = act;
  c.life.last = o.name;
  if (!act.away) {
    c.deskWork = o.name === 'research';
    if (o.name === 'research') act.topic = pick((SCREENS[id] && SCREENS[id].topics) || ['']);
    return;
  }
  act.phase = 'go';
  lastLeave = now;
  const p = o.place;
  act.place = p;
  walkTo(id, act, { x: p.x, z: p.z, yaw: p.yaw, sit: p.sit, spot: 'poi' });
}

// a free break spot of a kind for someone, theirs from then on: a seat only if their body fits it (seatfit.js: nobody
// squeezes into an armchair narrower than they are, or sits up on its arms)
const placeFor = (who, kind) => claim(who, kind, chars[who].root.position, p => !p.sit || suits(chars[who], p));

// the free person who has waited longest decides what to do next
let lastLeave = 0;
function think(now) {
  let who = null;
  for (const id of PEOPLE) {
    const c = chars[id];
    if (!c || now < c.life.nextThink || !isFree(id)) continue;
    if (!who || c.life.nextThink < chars[who].life.nextThink) who = id;
  }
  if (!who) return;
  const c = chars[who],
    n = c.needs;
  c.life.nextThink = now + 1500; // nothing chosen: try again shortly
  const away = PEOPLE.filter(id => chars[id] && chars[id].life && chars[id].life.act && chars[id].life.act.away).length;
  const canLeave = G.ambient && G.nav && away < (api.busy ? 2 : 3) && now - lastLeave > 2500;
  const have = kinds(),
    opts = [];
  for (const name in ACTIVITIES) {
    const a = ACTIVITIES[name],
      o = { name };
    if (a.where !== 'desk' && !(canLeave && have.has(a.where))) continue;
    o.s = SCORE[name](n) * (0.85 + Math.random() * 0.3) * (name === c.life.last ? 0.6 : 1);
    opts.push(o);
  }
  opts.sort((a, b) => b.s - a.s);
  // one of the best two, the better the likelier (squared: a pressing need wins clearly)
  let [o] = opts;
  if (opts[1] && Math.random() < opts[1].s ** 2 / (opts[0].s ** 2 + opts[1].s ** 2)) o = opts[1];
  if (!o) return;
  if (ACTIVITIES[o.name].where !== 'desk') {
    o.place = placeFor(who, ACTIVITIES[o.name].where);
    if (!o.place) o = { name: 'stay' };
  }
  start(who, o, now);
}

// every frame, from the loop
let lastNow = 0;
function lifeTick(now) {
  const dt = lastNow ? clamp((now - lastNow) / 1000, 0, 0.25) : 0;
  lastNow = now;
  if (!G.office) return;
  for (const id of PEOPLE) {
    const c = chars[id];
    if (!c) continue;
    lifeOf(c);
    drift(c, id, dt);
  }
  if (REDUCE) return;
  for (const id of PEOPLE) {
    const c = chars[id],
      act = c && c.life.act;
    if (!act) continue;
    // work wins: anything else gives way; someone sent elsewhere (a meeting, home) is no longer on it
    if (calledAway(id)) {
      // back to the desk for their own work; a meeting or a hand-in moves them itself
      stop(id, working(c.st));
      continue;
    }
    if (act.dest && c.dest !== act.dest) {
      stop(id, false);
      continue;
    }
    if (act.phase !== 'at') continue;
    // a pressing need cuts reading at the desk short: up for a rest or a coffee now
    if (deskAct(act) && (c.needs.stress > 0.8 || c.needs.energy < 0.15)) act.until = act.urgent = now;
    if (now >= act.until) finish(id, now);
  }
  think(now);
}

// the rules changed: think again soon; no wandering: everyone away comes back
function thinkSoon(ms) {
  const now = performance.now();
  for (const id of PEOPLE) {
    const L = chars[id] && chars[id].life;
    if (L) L.nextThink = Math.min(L.nextThink, now + ms * (0.3 + Math.random() * 0.7));
  }
}
function callBack() {
  for (const id of PEOPLE) {
    const c = chars[id];
    if (c && c.life && c.life.act && c.life.act.away) stop(id, true);
  }
}
// what the info card shows: the needs and what someone is up to
function lifeInfo(id) {
  const c = chars[id];
  if (!c || !PEOPLE.includes(id)) return null;
  lifeOf(c);
  const act = c.life.act;
  return {
    needs: Object.fromEntries(NEEDS.map(([k, label]) => [k, { label, v: +c.needs[k].toFixed(3) }])),
    doing: act ? (act.name === 'research' && act.topic ? `${act.label}: ${act.topic}` : act.label) : '',
  };
}

export { callBack, lifeInfo, lifeState, lifeTick, placeFor, thinkSoon };
