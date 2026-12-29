/* Going places: goTo, home desks, group moves planned so nobody collides, meeting spots. */
import { REDUCE } from '../lib/util.js';
import { chars } from './characters.js';
import { G } from './core.js';
import { wake } from './loop.js';
import { MECH, paceOf } from './mechanics.js';
import { walkCurve } from './movement.js';
import { openSpots } from './office.js';
import { arrive, fitSpot, takeSeat } from './seating.js';
import { STAFF } from '../team/team.js';

function goTo(id, dest) {
  const c = chars[id];
  if (!c) return Promise.resolve(false);
  dest = fitSpot(dest);
  if (c.onArrive) {
    const prev = c.onArrive;
    c.onArrive = null;
    prev(false);
  }
  c.dest = dest;
  c.via = null; // (where a walk into a swivel chair really ends: chairs.js)
  c.spot = 'moving';
  const from = { x: c.root.position.x, z: c.root.position.z };
  if (REDUCE || !G.office || Math.hypot(dest.x - from.x, dest.z - from.z) < 0.05) {
    c.path = null;
    arrive(c);
    c.w.sit = c.tw.sit;
    return Promise.resolve(true);
  }
  c.path = (G.nav ? G.nav.path(from, dest, false) : [from, dest]).slice(1);
  c.pi = 0;
  c.prog = null;
  c.ghostUntil = 0;
  c.dodge = {};
  let L = 0;
  c.path.forEach((p, i) => {
    const q = i ? c.path[i - 1] : from;
    L += Math.hypot(p.x - q.x, p.z - q.z);
  });
  c.hurry = L > 9;
  c.speed = paceOf(c, c.hurry);
  wake();
  return new Promise(res => {
    c.onArrive = res;
  });
}
const seatOf = id =>
  G.anchors['SEAT_' + id] || G.anchors['STAND_' + id] || G.fallback[id] || { x: G.center.x, z: G.center.z, yaw: 0, sit: false };
const homeOf = id => {
  const a = seatOf(id);
  return { x: a.x, z: a.z, yaw: a.yaw, sit: a.sit !== false, spot: 'desk' };
};
const goHome = id => goTo(id, homeOf(id));
/* group moves (into a meeting and back to the desks): everyone's path is known up front, so what is left to choose is when
   each person sets off. Taken in turn (the longest walk first), each leaves at the first moment, at least `gap` after the one
   before, at which they would never come within MECH.space of anyone walking, getting up or sitting down. Nobody meets in the
   doorway, and nobody squeezes past someone taking their seat. Speeds (setting off and slowing to a stop included) and the time to get up are those goTo and
   animateChar use. */
const UP = 0.9,
  DOWN = 0.6; // seconds: out of the chair before the first step (pushed back, turned, up); into it after the last (chairs.js)
function plan(moves, gap) {
  const R = MECH.space,
    list = moves
      .filter(([id]) => chars[id])
      .map(([id, dest0]) => {
        const dest = fitSpot(dest0),
          c = chars[id],
          from = { x: c.root.position.x, z: c.root.position.z },
          path = G.nav ? G.nav.path(from, dest, false) : [from, dest],
          cum = [0];
        for (let i = 1; i < path.length; i++)
          cum.push(cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z));
        const L = cum[cum.length - 1],
          speed = paceOf(c, L > 9),
          seated = c.w.sit > 0.5,
          // where they are each 1/30 s, setting off and slowing to a stop as movement.js walks them
          curve = walkCurve(L, L - (cum[cum.length - 2] || 0), speed);
        return {
          id,
          dest,
          path,
          cum,
          L,
          speed,
          curve,
          walk: (curve.length - 1) / 30,
          seated,
          up: c.w.sit > 0.25 ? UP : 0,
          t0: 0,
        };
      })
      .sort((a, b) => b.up + b.walk - (a.up + a.walk));
  if (REDUCE || !MECH.avoid) {
    list.forEach((r, i) => {
      r.t0 = REDUCE ? 0 : i * gap;
    });
    return list;
  }
  const at = (r, t) => {
    // where someone is t seconds into the plan; null while they sit (seated people are out of the way)
    const s = t - r.t0 - r.up;
    if (s < 0) return t < r.t0 && r.seated ? null : r.path[0];
    if (s >= r.walk) return !r.dest.sit || s - r.walk < DOWN ? r.path[r.path.length - 1] : null;
    const f = s * 30,
      i0 = Math.floor(f),
      d = r.curve[i0] + (r.curve[i0 + 1] - r.curve[i0]) * (f - i0);
    let i = 1;
    while (r.cum[i] < d) i++;
    const a = r.path[i - 1],
      b = r.path[i],
      k = (d - r.cum[i - 1]) / (r.cum[i] - r.cum[i - 1] || 1);
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
  };
  const end = r => r.t0 + r.up + r.walk + DOWN;
  const clash = (q, done) => {
    const t1 = Math.max(end(q), ...done.map(end));
    for (let t = 0; t <= t1; t += 0.05) {
      const Q = at(q, t);
      if (!Q) continue;
      for (const r of done) {
        const P = at(r, t);
        if (P && Math.hypot(P.x - Q.x, P.z - Q.z) < R) return true;
      }
    }
    return false;
  };
  list.forEach((q, i) => {
    const done = list.slice(0, i),
      t = i ? list[i - 1].t0 + gap : 0;
    q.t0 = t;
    while (q.t0 < t + 5 && clash(q, done)) q.t0 += 0.1; // no clear moment within 5 s: the steering sorts it out
    if (q.t0 >= t + 5) q.t0 = t;
  });
  return list;
}
// there: called with each one as they arrive
function together(moves, gap, there) {
  return Promise.all(
    plan(moves, gap).map(async r => {
      await new Promise(ok => setTimeout(ok, r.t0 * 1000));
      await goTo(r.id, r.dest);
      if (there) there(r.id);
    }),
  );
}
function placeHome(id) {
  const c = chars[id],
    a = seatOf(id),
    prev = c.onArrive;
  c.path = null;
  c.onArrive = null;
  c.dest = G.standing ? homeOf(id) : null; // restore the desk facing after a talk (faceTalker)
  c.turnedTo = null;
  c.ch = c.perch = null;
  c.root.position.set(a.x, G.floorY, a.z);
  c.yaw = c.tyaw = a.yaw || 0;
  c.w.sit = c.tw.sit = a.sit !== false ? 1 : 0;
  c.spot = 'desk';
  takeSeat(c, { ...a, sit: a.sit !== false });
  if (prev) prev(false);
}
function meetSpot(id, used = []) {
  // used: spots already given out in this meeting, so two people never share one
  const a = G.anchors['MEET_' + id];
  if (a) return a;
  const m = G.anchors.MEET_Daniel || G.anchors.MEET_Michael || G.zoneCenter.meet || { x: G.center.x, z: G.center.z };
  const ids = ['Michael', ...STAFF],
    k = Math.max(0, ids.indexOf(id)),
    ang = (k / ids.length) * Math.PI * 2,
    r = 1.5;
  let x = m.x + Math.cos(ang) * r,
    z = m.z + Math.sin(ang) * r;
  const cell = G.nav && G.nav.nearestFree(...G.nav.cellOf({ x, z }));
  if (cell) ({ x, z } = G.nav.centre(...cell));
  const apart = p => used.every(o => Math.hypot(o.x - p.x, o.z - p.z) >= 0.6);
  if (G.nav && !apart({ x, z })) {
    const alt = openSpots(12, x, z).find(apart);
    if (alt) ({ x, z } = alt);
  }
  return { x, z, yaw: Math.atan2(m.x - x, m.z - z), sit: false };
}

export { goHome, goTo, homeOf, meetSpot, placeHome, plan, seatOf, together };
