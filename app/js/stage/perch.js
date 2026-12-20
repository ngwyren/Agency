/* Seats that stay where they are (an armchair, a sofa, a stool). Nobody walks into one and sits down inside it, or stands
   up in it and walks out through its back:
     sitting down  the walk ends on the floor in front of the seat, a body clear of its cushion; there they turn their back
                   to it and hop on: up first, then back onto the cushion (chairs.js: onto; seatfit.js lifts the body over
                   the edge it crosses);
     getting up    the same hop the other way, down onto that spot in front; the walk away starts there.
   Where there is no floor in front (a seat hard against a table) they sit down the old way, straight in. Chairs that move
   have their own way of being taken (chairs.js). */
import { REDUCE } from '../lib/util.js';
import { atRest, chairAt, left, onto, straight } from './chairs.js';
import { G } from './core.js';
import { rayDown, seatAt } from './seating.js';

const AHEAD = 1.6, // metres from the seat at which the walk is turned to the spot in front of it
  GAPS = [0.05, 0.1, 0.16, 0.24, 0.32], // metres kept between the cushion's edge and their back, the nearest that is floor
  ASIDE = [0, 0.12, -0.12, 0.24, -0.24, 0.36, -0.36, 0.48, -0.48], // and how far to one side of straight ahead (a table in the way)
  FACING = 0.4, // radians: turned this near away from the seat, they hop on
  TURN_MS = 1400, // or after this long (someone talking to them keeps them turned)
  wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/* The spot in front of the seat at d ({ x, z, yaw }) for someone c wide: { x, z, out, aside } (metres ahead of the seat's
   point, and to its left); null when the seat has no cushion to find or no floor in front of it a body wide. */
function standAt(c, d) {
  const nav = G.nav,
    yaw = d.yaw || 0,
    fx = Math.sin(yaw),
    fz = Math.cos(yaw),
    R = c.bodyR || 0.24,
    back = R * 1.25, // their back is this far behind their middle (bodyR is the trunk's half width),
    wide = R + 0.13, // their arms this far to each side of it, and their face as far in front
    top = seatAt(c, d.x, d.z, yaw).top;
  if (!nav || top == null || !G.stream || !G.stream.boxes) return null;
  // the cushion's front edge: forward of the seat's point, where its top ends (a seam alone is not the end)
  let edge = 0;
  atRest(() => {
    for (let a = 0.03, miss = 0; a <= 0.9 && miss < 2; a += 0.03) {
      if (rayDown(d.x + fx * a, G.floorY + top + 0.25, d.z + fz * a, 0.4)) {
        edge = a;
        miss = 0;
      } else miss++;
    }
  });
  if (edge > 0.8) return null; // no end to it: a table pushed up against the seat
  // what stands about: nothing of it within a body's width (the seat's own piece: its cushion's edge is what was measured)
  const boxes = G.stream
    .boxes()
    .filter(b => b.max[1] - b.min[1] > 0.04 && b.min[1] < G.floorY + 1 && b.max[1] > G.floorY + 0.1)
    .map(b => ({ b, own: d.x > b.min[0] && d.x < b.max[0] && d.z > b.min[2] && d.z < b.max[2] }));
  const free = (x, z) =>
    nav.isOpen(x, z) &&
    boxes.every(({ b, own }) => {
      const dx = Math.max(b.min[0] - x, 0, x - b.max[0]),
        dz = Math.max(b.min[2] - z, 0, z - b.max[2]);
      return Math.hypot(dx, dz) >= (own ? back : wide + 0.01);
    });
  for (const aside of ASIDE)
    for (const gap of GAPS) {
      const out = edge + back + gap,
        x = d.x + fx * out + fz * aside,
        z = d.z + fz * out - fx * aside;
      if (free(x, z)) return { x, z, out, aside };
    }
  return null;
}
const walkFrom = (c, to) => {
  const P = c.root.position;
  c.path = straight(P, G.nav.path({ x: P.x, z: P.z }, to, false).slice(1), (c.bodyR || 0.24) + 0.1);
  c.pi = 0;
  c.prog = null;
};
/* Each frame, before they move. Walking up to such a seat: the walk is turned to the spot in front of it. There: turned
   round, then down (the sit weight) once their back is to it. */
function perchTick(c, now) {
  if (REDUCE || !G.nav) return;
  let u = c.perch;
  const d = c.dest;
  if (c.path && d && d.sit && !c.ch && c.w.sit < 0.1 && (!u || u.dest !== d) && left(c) < AHEAD) {
    u = c.perch = { dest: d, stage: 'none' }; // (looked at once per walk)
    const S = chairAt(d.x, d.z) ? null : standAt(c, d);
    if (S) {
      Object.assign(u, { stage: 'in', x: d.x, z: d.z, yaw: d.yaw || 0, out: S.out, sx: S.x - d.x, sz: S.z - d.z });
      c.via = { x: S.x, z: S.z }; // the walk ends there, not in the seat (and again if it is re-planned)
      walkFrom(c, c.via);
    }
  }
  if (!u) return;
  if (u.stage === 'in' || u.stage === 'none') {
    if (d !== u.dest) c.perch = null; // sent elsewhere on the way
    return;
  }
  if (!c.seat || c.seat.key !== u.key) {
    c.perch = null; // put somewhere else
    return;
  }
  if (u.stage === 'turn' && !c.path) {
    u.at = u.at || now;
    c.tyaw = u.yaw;
    if (Math.abs(wrap(c.yaw - u.yaw)) < FACING || now - u.at > TURN_MS) {
      c.tw.sit = 1;
      u.stage = 'on';
    }
  }
}
/* Called away while seated on a seat they did not walk up to (seated from the start, or put there): the spot in front of
   it is worked out now, so they get off it the same way. */
function perchUp(c) {
  const s = c.seat;
  if (REDUCE || c.perch || c.ch || !s || !G.nav || c.offSeat === s) return;
  c.offSeat = s; // (looked at once per seat taken)
  const S = chairAt(s.x, s.z) ? null : standAt(c, s);
  if (S) c.perch = { dest: null, stage: 'on', key: s.key, x: s.x, z: s.z, yaw: s.yaw, out: S.out, sx: S.x - s.x, sz: S.z - s.z };
}
// On their feet again in front of the seat: the walk starts from there, not from inside it.
function perchOff(c) {
  const u = c.perch;
  if (!u || u.stage === 'in' || u.stage === 'none') return;
  c.perch = null;
  if (u.stage !== 'on' || !c.dest || !G.nav) return;
  c.root.position.x = u.x + u.sx;
  c.root.position.z = u.z + u.sz;
  walkFrom(c, c.dest);
}
// After they moved: between the spot in front of the seat and their place on it, by how far onto it they are.
function perchPlace(c) {
  const u = c.perch;
  if (!u || c.ch || (u.stage !== 'on' && u.stage !== 'turn')) return;
  const k = u.stage === 'on' ? 1 - onto(c.w.sit) : 1;
  c.short = u.out * k;
  c.root.position.x = u.x + u.sx * k;
  c.root.position.z = u.z + u.sz * k;
  if (u.stage === 'on') c.tyaw = u.yaw;
}

export { perchOff, perchPlace, perchTick, perchUp };
