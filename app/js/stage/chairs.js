/* Swivel chairs on castors (the desk, meeting and reception chairs) carry whoever sits on them, and move only with someone
   on them or a hand on them:
     sitting down  near the chair a hand goes to the armrest nearest and pulls it out and round toward them; they step in
                   front of it, turn their back to it, sit, and roll in to the desk with it;
     getting up    hands on the armrests, they push back and turn toward the way out, stand up clear of the desk, and push
                   the chair back in with a hand as they step off;
     talking       the chair turns its sitter toward whoever they talk with (talk.js), rolled back a little to clear the desk.
   Where a chair goes out to is chosen among a few pulls and turns: the one facing the person (or the way out) best whose
   standing spot and chair stay clear of the furniture, the walls and the people about. None clear: straight in and up. */
import { REDUCE, clamp } from '../lib/util.js';
import { chars } from './characters.js';
import { G, T } from './core.js';
import { handTo } from './reach.js';
import { partnerOf } from './talk.js';

const SWIVEL = /embody|office.?chair|executive|task.?chair|swivel/i,
  // radians the chair may be turned out by: up to all the way round (from behind, in a tight row: spun round to sit)
  TURNS = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4, 1.8, -1.8, 2.3, -2.3, Math.PI],
  PULLS = [0.25, 0.32, 0.4, 0.5], // metres it may be pulled back by
  ARM = 0.63, // the armrests' height, as a share of the chair's
  REACH = 0.75, // metres from the standing spot at which the hand meets the chair and starts pulling it
  UP_S = 0.45, // seconds to push back before standing up, and a little more the further it turns
  TUCK_S = 0.8, // seconds to roll in once seated, likewise
  WAIT_MS = 3000, // how long someone waits seated for room behind them to get up
  YIELD_MS = 2500, // how long someone about to sit waits for a passer-by to clear the way the chair goes out
  LOOK = 1.6; // metres of a passer-by's way ahead that count as where they are about to be
/* Armrests, as measured on the chair models: by bands of height (a share of the chair's height), how far in their inner
   edges come (a share of the chair's half-width), over the depth they span (a share of how far its seat's front edge is
   ahead of its column). Only those a Minion's hips are wider than: it is squeezed in between them when seated
   (chairSqueeze), never through them. The Embody's pads are narrower apart than their supports below. */
const ARMS = [
    {
      re: /embody/i,
      bands: [
        [0.53, 0.617, 0.8],
        [0.617, 0.67, 0.625],
      ],
      z: [-0.25, 0.55],
    },
  ],
  SQUEEZE = 0.7, // the narrowest it is squeezed to, as a share of its width
  ROOM = 0.012; // metres kept between skin and armrest
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)),
  ease = k => k * k * (3 - 2 * k);
/* The chair from (b0, t0) to (b1, t1), k of the way: rolled back before it turns on the way out, turned straight before it
   rolls in on the way home, so its corners never swing into the desk. */
function slide(ch, b0, t0, b1, t1, k) {
  const first = ease(clamp(k / 0.6, 0, 1)),
    then = ease(clamp((k - 0.4) / 0.6, 0, 1)),
    out = b1 >= b0;
  ch.back = b0 + (b1 - b0) * (out ? first : then);
  ch.turn = t0 + (t1 - t0) * (out ? then : first);
}

/* The swivel chairs among the streamed furniture, each with its resting place and how far it is out of it now (back:
   pulled back along its seat's facing, metres; turn: about its column, radians, from that facing). The facing (ys) is its
   sitter's (square to their desk) while someone has it, and its own resting angle (yaw0, set a little askew in the room)
   otherwise: a chair someone sits on turns square under them. */
let list = [],
  listFor = null;
const loose = new Set(); // chairs let go of while out (a walk cut short): they roll home by themselves, slowly
function chairList() {
  const s = G.stream;
  if (!s || !s.copies) return [];
  if (listFor === s) return list;
  listFor = s;
  loose.clear();
  list = s
    .copies(k => SWIVEL.test(k))
    .map(cp => {
      const e = cp.M.elements,
        sc = new T.Vector3().setFromMatrixScale(cp.M),
        [a, b] = cp.box;
      return {
        id: cp.id,
        i: cp.i,
        arms: ARMS.find(a => a.re.test(cp.key)) || null,
        p0: new T.Vector3().setFromMatrixPosition(cp.M),
        rot0: cp.M.clone().setPosition(0, 0, 0),
        yaw0: Math.atan2(e[8], e[10]),
        ys: Math.atan2(e[8], e[10]), // the way its seat faces (the sitter's desk); set by whoever takes it
        side: ((b[0] - a[0]) / 2) * sc.x, // half its width
        front: b[2] * sc.z, // its seat's front edge, ahead of its column
        h: (b[1] - a[1]) * sc.y,
        back: 0,
        turn: 0,
        by: null,
      };
    });
  return list;
}
const M = new T.Matrix4();
function show(ch) {
  M.makeRotationY(ch.ys + ch.turn - ch.yaw0).multiply(ch.rot0);
  const p = at(ch);
  M.setPosition(p.x, ch.p0.y, p.z);
  G.stream.move(ch.id, ch.i, M);
}
// the turn that leaves the chair at its resting angle, and whether it is anywhere but at rest
const home = ch => wrap(ch.yaw0 - ch.ys),
  away = ch => ch.back > 1e-4 || Math.abs(wrap(ch.ys + ch.turn - ch.yaw0)) > 1e-3;
// the chair's facing measured from ys instead, looking the same (how its new sitter sees it)
function rebase(ch, ys) {
  ch.turn = wrap(ch.ys + ch.turn - ys);
  ch.ys = ys;
}
// where the chair's column is (or would be, pulled back by `back`)
function at(ch, back = ch.back, out = { x: 0, z: 0 }) {
  out.x = ch.p0.x - Math.sin(ch.ys) * back;
  out.z = ch.p0.z - Math.cos(ch.ys) * back;
  return out;
}
function chairAt(x, z) {
  let best = null,
    bd = 0.3;
  for (const ch of chairList()) {
    const d = Math.hypot(ch.p0.x - x, ch.p0.z - z);
    if (d < bd) {
      bd = d;
      best = ch;
    }
  }
  return best;
}
// how far in front of the chair's column a person stands to sit down on it: its seat's edge and their back clear
const standOff = (c, ch) => ch.front * 0.92 + (c.bodyR || 0.24) + 0.03;

/* Seats are measured (seating.js) with every chair where it rests: a chair pulled out would put the backrest in the wrong
   place. */
function atRest(fn) {
  const out = list.filter(away);
  const kept = out.map(ch => [ch.back, ch.turn, ch.ys]);
  for (const ch of out) {
    ch.back = ch.turn = 0;
    ch.ys = ch.yaw0;
    show(ch);
  }
  try {
    return fn();
  } finally {
    out.forEach((ch, k) => {
      [ch.back, ch.turn, ch.ys] = kept[k];
      show(ch);
    });
  }
}

/* nothing in the way of a body (or a chair) of radius r at x, z between heights y0 and y1: furniture, walls, other people
   (unless `firm`: people can step aside) */
function clear(x, z, r, y0, y1, boxes, ch, c, firm) {
  for (const b of boxes) {
    if (b.model === ch.id && b.i === ch.i) continue;
    if (b.max[1] - b.min[1] < 0.04 || b.min[1] > G.floorY + y1 || b.max[1] < G.floorY + y0) continue; // a rug, or above or below
    const dx = Math.max(b.min[0] - x, 0, x - b.max[0]),
      dz = Math.max(b.min[2] - z, 0, z - b.max[2]);
    if (dx * dx + dz * dz < r * r) return false;
  }
  if (G.nav && !G.nav.isOpen(x, z) && Math.hypot(x - ch.p0.x, z - ch.p0.z) > ch.side + 0.15) return false; // a wall
  if (!firm)
    for (const id in chars) {
      const o = chars[id];
      if (o !== c && Math.hypot(o.root.position.x - x, o.root.position.z - z) < r + (o.bodyR || 0.24)) return false;
    }
  // nor where another chair is going (pulled out by someone getting up or sitting down) or its sitter will stand
  for (const k of list) {
    const v = k !== ch && k.by && k.by.ch && k.by.ch.ch === k && k.by.ch.o;
    if (!v || !BUSY.has(k.by.ch.phase)) continue;
    const p = at(k, v.back);
    if (Math.hypot(p.x - x, p.z - z) < r + k.side * 0.85) return false;
    if (!firm && v.F && Math.hypot(v.F.x - x, v.F.z - z) < r + (k.by.bodyR || 0.24)) return false;
  }
  return true;
}
const BUSY = new Set(['in', 'up', 'rise']);
/* Room to spin round on the chair (feelings.js): rolled back by the first of `backs` where nothing is within reach of the
   seat or the sitter's knees, whichever way they face; null when there is none. */
function roomToSpin(c, backs = [0.28, 0.38]) {
  const u = c.ch;
  if (!u || u.phase !== 'sat' || !G.stream || !G.stream.boxes) return null;
  const ch = u.ch,
    boxes = G.stream.boxes(),
    r = Math.max(ch.side, (c.seatOff || 0) + (c.bodyR || 0.24)) + 0.04,
    p = { x: 0, z: 0 };
  for (const back of backs) {
    at(ch, back, p);
    if (clear(p.x, p.z, r, 0.05, 1.0, boxes, ch, c)) return back;
  }
  return null;
}
/* Where to take the chair out to: { back, turn, F (where its sitter stands) }, F toward the direction `want` (radians, from
   the chair) as best it can be; null when no way out is clear (of the furniture only, when `firm`). */
function outPose(c, ch, want, firm) {
  const boxes = G.stream.boxes(),
    s = standOff(c, ch),
    R = (c.bodyR || 0.24) + 0.02,
    p = { x: 0, z: 0 };
  let best = null;
  for (const turn of TURNS)
    for (const back of PULLS) {
      at(ch, back, p);
      const fy = ch.ys + turn,
        F = { x: p.x + Math.sin(fy) * s, z: p.z + Math.cos(fy) * s };
      if (!clear(F.x, F.z, R, 0.1, 1.0, boxes, ch, c, firm) || !clear(p.x, p.z, ch.side * 0.85, 0.05, 0.65, boxes, ch, c, firm))
        continue;
      const score = Math.abs(wrap(Math.atan2(F.x - ch.p0.x, F.z - ch.p0.z) - want)) + back * 0.8 + Math.abs(turn) * 0.15;
      if (!best || score < best.score) best = { back, turn, F, score };
    }
  return best;
}

// the armrest on side k (-1 left, 1 right of the chair), in the world
function armrest(ch, k, v) {
  const p = at(ch),
    y = ch.ys + ch.turn,
    x = (ch.side - 0.04) * k;
  return v.set(p.x + Math.cos(y) * x + Math.sin(y) * 0.04, G.floorY + ch.h * ARM, p.z - Math.sin(y) * x + Math.cos(y) * 0.04);
}
// the hand nearer the chair, and the armrest nearer that hand
const nearer = (c, ch) => {
  const yaw = c.root.rotation.y,
    rx = -Math.cos(yaw),
    rz = Math.sin(yaw),
    p = at(ch);
  return (p.x - c.root.position.x) * rx + (p.z - c.root.position.z) * rz > 0 ? 1 : 0;
};
const g1 = new T.Vector3(),
  g2 = new T.Vector3();
function nearArm(c, ch, v) {
  const a = armrest(ch, -1, g1),
    b = armrest(ch, 1, g2),
    P = c.root.position;
  return v.copy(Math.hypot(a.x - P.x, a.z - P.z) < Math.hypot(b.x - P.x, b.z - P.z) ? a : b);
}

function letGo(u) {
  if (!u) return;
  const ch = u.ch;
  if (ch.by && chars[ch.by.id] && ch.by.ch === u) ch.by = null;
  if (away(ch)) loose.add(ch);
}
/* Is anyone walking about to go through where the chair goes out to (o: back, F), or where its sitter will stand, in the
   next LOOK metres of their way? Not those coming to stand there, nor those the sitter is in the way of: waiting would hold
   up both. */
function passing(c, ch, o) {
  const p = at(ch, o.back, { x: 0, z: 0 }),
    P = c.root.position;
  for (const id in chars) {
    const w = chars[id];
    if (w === c || !w.path || w.w.sit > 0.25 || w.pi >= w.path.length) continue;
    const wr = w.bodyR || 0.24,
      rc = ch.side * 0.85 + wr + 0.05,
      rf = (c.bodyR || 0.24) + wr,
      rs = rf + 0.1,
      end = w.path[w.path.length - 1];
    if (Math.hypot(end.x - p.x, end.z - p.z) < rc || Math.hypot(end.x - o.F.x, end.z - o.F.z) < rf) continue;
    let hit = false,
      q = w.root.position,
      k = w.pi,
      gone = 0;
    for (; gone <= LOOK; gone += 0.1) {
      if (Math.hypot(q.x - P.x, q.z - P.z) < rs) {
        hit = false; // the sitter stands in their way: going on is the way to let them by
        break;
      }
      if (Math.hypot(q.x - p.x, q.z - p.z) < rc || Math.hypot(q.x - o.F.x, q.z - o.F.z) < rf) hit = true;
      // 0.1 m on along their way
      let step = 0.1;
      while (k < w.path.length && step > 0) {
        const n = w.path[k],
          d = Math.hypot(n.x - q.x, n.z - q.z);
        if (d <= step) {
          q = n;
          step -= d;
          k++;
        } else {
          q = { x: q.x + ((n.x - q.x) / d) * step, z: q.z + ((n.z - q.z) / d) * step };
          step = 0;
        }
      }
      if (step > 0) break; // their way ends here
    }
    if (hit) return true;
  }
  return false;
}
// how far a walker still has to go along their path
function left(c) {
  let L = 0,
    q = c.root.position;
  for (let k = c.pi; k < c.path.length; k++) {
    const p = c.path[k];
    L += Math.hypot(p.x - q.x, p.z - q.z);
    q = p;
  }
  return L;
}

/* Each person, each frame, before they move: what their chair does, and whether they hold still a moment (true: pushing
   back before standing up, or letting someone by before pulling the chair out). */
function chairTick(c, dt, now) {
  if (REDUCE || !G.stream || !G.stream.copies) return false;
  const P = c.root.position;
  let u = c.ch;
  if (u && listFor !== G.stream) u = c.ch = null; // a new office
  // put somewhere else (placed at their desk, a new office): the chair they were on goes home
  if (u && (u.phase === 'sat' || u.phase === 'tuck') && Math.hypot(at(u.ch).x - P.x, at(u.ch).z - P.z) > 0.3) {
    letGo(u);
    u = c.ch = null;
  }
  if (!u || u.phase === 'leave') {
    if (!u && c.w.sit > 0.9 && !c.path) {
      // seated on a swivel chair (from the start, or after a sit the old way): it is theirs while they sit
      const ch = chairAt(P.x, P.z);
      if (ch && (!ch.by || ch.by === c)) {
        loose.delete(ch);
        ch.by = c;
        ch.ys = c.tyaw; // square under them
        ch.turn = ch.back = 0;
        show(ch);
        u = c.ch = { ch, phase: 'sat' };
      }
    } else if (c.path && c.dest && c.dest.sit && c.w.sit < 0.1 && left(c) < 1.6) {
      const n = startIn(c);
      if (n) u = n;
    }
  }
  if (!u) return false;
  const ch = u.ch;
  switch (u.phase) {
    case 'in': {
      if (c.dest !== u.dest) {
        // sent elsewhere on the way: the chair is let go where it is
        letGo(u);
        c.ch = null;
        return false;
      }
      if (c.path) {
        // someone about to walk through where the chair goes out to (behind a row of seats): at the chair, before pulling
        // it out, wait for them to go by first
        const togo = left(c);
        if (togo < REACH + 0.15 && Math.abs(ch.back - u.b0) < 0.05 && passing(c, ch, u.o)) {
          u.held = u.held || now;
          if (now - u.held < YIELD_MS) return true;
        } else u.held = 0;
        slide(ch, u.b0, u.t0, u.o.back, u.o.turn, clamp((REACH - togo) / (REACH - 0.1), 0, 1));
      } else {
        ch.back = u.o.back;
        ch.turn = u.o.turn;
        u.phase = 'turn'; // there: turn round, back to the chair
        c.tyaw = ch.ys + ch.turn;
        c.tw.sit = 0;
        c.via = null;
      }
      show(ch);
      return false;
    }
    case 'turn':
    case 'sit':
    case 'tuck':
    case 'sat':
      if (c.path) {
        // called away: push back and get up (or, not seated yet, just go)
        if (c.w.sit > 0.25) startUp(c, u, now);
        else leave(c, u, now);
        return !!c.ch && (c.ch.phase === 'up' || !!c.ch.wait); // pushing back, or waiting for room to
      }
      if (u.phase === 'turn') {
        c.tyaw = ch.ys + ch.turn;
        c.tw.sit = Math.abs(wrap(c.yaw - c.tyaw)) < 0.35 ? 1 : 0; // sit once facing away from it
        if (c.tw.sit) u.phase = 'sit';
      } else if (u.phase === 'sit') {
        if (c.w.sit > 0.92) {
          u.phase = 'tuck';
          u.at = now;
          u.b0 = ch.back;
          u.t0 = ch.turn;
        }
      } else if (u.phase === 'tuck') {
        const k = clamp((now - u.at) / 1000 / (TUCK_S + Math.abs(u.t0) * 0.25), 0, 1);
        slide(ch, u.b0, u.t0, 0, 0, k);
        if (k >= 1) u.phase = 'sat';
        show(ch);
      } else swivel(c, ch, dt);
      return false;
    case 'up': {
      const k = clamp((now - u.at) / 1000 / (UP_S + Math.abs(u.o.turn - u.t0) * 0.25), 0, 1);
      slide(ch, u.b0, u.t0, u.o.back, u.o.turn, k);
      show(ch);
      if (k < 1) return true; // still pushing back: seated
      u.phase = 'rise';
      return false;
    }
    case 'rise':
      if (c.w.sit < 0.3) leave(c, u, now);
      return false;
    case 'leave': {
      // pushed back in as they step off; home by the time they are a stride away (or after a while, if they are held up)
      const k = clamp(Math.hypot(P.x - u.F.x, P.z - u.F.z) / 0.55, 0, 1);
      slide(ch, u.o.back, u.o.turn, 0, home(ch), k); // to its resting angle
      u.k = k;
      show(ch);
      if (k >= 1 || now - u.at > 3000) {
        letGo(u);
        c.ch = null;
      }
      return false;
    }
  }
  return false;
}
function startIn(c) {
  const d = c.dest,
    ch = chairAt(d.x, d.z);
  if (!ch || (ch.by && ch.by !== c && ch.by.ch && ch.by.ch.ch === ch)) return null;
  const P = c.root.position,
    ys = d.yaw != null ? d.yaw : ch.yaw0;
  const keep = [ch.ys, ch.turn];
  rebase(ch, ys);
  const want = Math.atan2(P.x - ch.p0.x, P.z - ch.p0.z),
    o = outPose(c, ch, want) || outPose(c, ch, want, true); // people in the way step aside
  if (!o) {
    [ch.ys, ch.turn] = keep;
    return null; // no way in that is clear: straight in, the old way
  }
  if (c.ch) letGo(c.ch); // the last chair, still being pushed in
  loose.delete(ch);
  ch.by = c;
  // the walk ends in front of the chair, not in it: the way there from here (and again if the walk is re-planned)
  c.via = { x: o.F.x, z: o.F.z };
  c.path = G.nav ? straight(P, G.nav.path({ x: P.x, z: P.z }, c.via, false).slice(1)) : [c.via];
  c.pi = 0;
  c.prog = null;
  return (c.ch = { ch, phase: 'in', o, dest: d, b0: ch.back, t0: ch.turn });
}
/* A walk planned from beside a chair starts at the middle of the nearest floor cell, which can be back toward the chair:
   cut straight across to the furthest point that is open floor all the way from here, a body wide. */
function straight(P, path) {
  const ok = q => {
    const d = Math.hypot(q.x - P.x, q.z - P.z),
      ux = (q.x - P.x) / d,
      uz = (q.z - P.z) / d;
    for (let s = 0.2; s < d; s += 0.08)
      for (const w of [-0.14, 0, 0.14]) if (!G.nav.isOpen(P.x + ux * s - uz * w, P.z + uz * s + ux * w)) return false; // a body wide
    return true;
  };
  let k = 0;
  while (k < path.length - 1 && ok(path[k + 1])) k++;
  return path.slice(k);
}
function startUp(c, u, now) {
  const ch = u.ch,
    P = c.root.position;
  // the way out: the first point of the walk a step clear of the chair
  let q = c.dest;
  for (const p of c.path)
    if (Math.hypot(p.x - ch.p0.x, p.z - ch.p0.z) > 0.9) {
      q = p;
      break;
    }
  const want = q && Math.atan2(q.x - ch.p0.x, q.z - ch.p0.z);
  let o = q && outPose(c, ch, want);
  if (!o) {
    // no way out clear (a neighbour getting up behind them): wait a moment seated, then out all the same (they step aside)
    u.wait = u.wait || now;
    if (now - u.wait < WAIT_MS) return;
    o = q && outPose(c, ch, want, true);
    if (!o) {
      letGo(u); // walled in: up where they sit, the old way
      c.ch = null;
      return;
    }
  }
  Object.assign(u, { phase: 'up', o, at: now, b0: ch.back, t0: ch.turn, from: { x: P.x, z: P.z }, wait: 0 });
}
function leave(c, u, now) {
  const ch = u.ch,
    P = c.root.position;
  if (u.phase === 'rise') {
    // standing, in front of the chair: the walk starts here, not from the seat behind them
    P.x = u.o.F.x;
    P.z = u.o.F.z;
    if (G.nav && c.dest) {
      c.path = straight(P, G.nav.path({ x: P.x, z: P.z }, c.dest, false).slice(1));
      c.pi = 0;
      c.prog = null;
    }
  }
  Object.assign(u, {
    phase: 'leave',
    F: { x: P.x, z: P.z },
    o: { back: ch.back, turn: ch.turn },
    at: now,
    hand: nearer(c, ch),
    k: 0,
  });
}
// seated: turned toward whoever they talk with, rolled back a little to clear the desk; square to the desk to type
function swivel(c, ch, dt) {
  const fw = c.chairWant; // a feeling moving the chair (feelings.js): a spin, a fidget, a shove
  if (fw) {
    if (Math.abs(fw.turn - ch.turn) > 1e-4 || Math.abs(fw.back - ch.back) > 1e-4) {
      ch.turn = fw.turn;
      ch.back = Math.max(0, fw.back);
      show(ch);
    }
    return;
  }
  ch.turn = wrap(ch.turn); // a whole turn round ends where it began
  const o = c.w.type < 0.1 && c.w.sit > 0.9 ? partnerOf(c) : null;
  let tt = 0;
  if (o) {
    const p = at(ch, 0),
      a = wrap(Math.atan2(o.root.position.x - p.x, o.root.position.z - p.z) - ch.ys),
      most = c.talkTo || c.spot === 'desk' ? 2 : 1.1; // in a meeting, neighbours sit close
    tt = clamp(a * 0.85, -most, most);
    // never into a neighbour: the body swings round with the seat
    for (const f of [1, 0.6, 0.3, 0]) {
      const t = tt * f,
        r = (c.seatOff || 0) + 0.08,
        bx = p.x - Math.sin(ch.ys) * Math.abs(t) * 0.09 + Math.sin(ch.ys + t) * r,
        bz = p.z - Math.cos(ch.ys) * Math.abs(t) * 0.09 + Math.cos(ch.ys + t) * r;
      if (
        !Object.values(chars).some(
          q =>
            q !== c &&
            Math.hypot(
              q.root.position.x + Math.sin(q.yaw) * (q.seatOff || 0) * q.w.sit - bx,
              q.root.position.z + Math.cos(q.yaw) * (q.seatOff || 0) * q.w.sit - bz,
            ) <
              (c.bodyR || 0.24) + (q.bodyR || 0.24) + 0.02,
        )
      ) {
        tt = t;
        break;
      }
      if (!f) tt = 0;
    }
  }
  const tb = Math.min(0.18, Math.abs(tt) * 0.09),
    k = 1 - Math.exp(-dt * 3),
    step = 1.6 * dt; // radians a second at most
  const t1 = ch.turn + clamp((tt - ch.turn) * k, -step, step),
    b1 = ch.back + clamp((tb - ch.back) * k, -0.3 * dt, 0.3 * dt);
  if (Math.abs(t1 - ch.turn) > 1e-4 || Math.abs(b1 - ch.back) > 1e-4) {
    ch.turn = Math.abs(t1) < 1e-3 && !tt ? 0 : t1;
    ch.back = b1 < 1e-3 && !tb ? 0 : b1;
    show(ch);
  }
}

/* After they moved: where the chair puts them. Seated, they sit on it, turned with it; sitting down or standing up they
   are between its seat and the spot in front of it, by how far down they are. */
const cp = { x: 0, z: 0 };
function chairPlace(c) {
  const u = c.ch;
  if (!u || u.phase === 'in' || u.phase === 'turn' || u.phase === 'leave') return;
  const ch = u.ch,
    yaw = ch.ys + ch.turn,
    s = u.phase === 'sat' || u.phase === 'tuck' || u.phase === 'up' ? 0 : standOff(c, ch) * (1 - c.w.sit);
  at(ch, ch.back, cp);
  c.root.position.x = cp.x + Math.sin(yaw) * s;
  c.root.position.z = cp.z + Math.cos(yaw) * s;
  c.yaw = c.tyaw = yaw;
  c.root.rotation.y = yaw;
}

// after the body is posed: a hand on the chair while it is pulled out, pushed off from or pushed in
const hv = new T.Vector3();
function chairHands(c, now) {
  const u = c.ch;
  if (!u || !c.model) return;
  const ch = u.ch;
  if (u.phase === 'in' && c.path) {
    // reaching for it on the way in, with the hand on its side (chosen once, so it does not swap as the chair swings)
    const w = clamp((REACH + 0.25 - left(c)) / 0.3, 0, 1);
    if (w > 0 && u.hand == null) u.hand = nearer(c, ch);
    if (w > 0) handTo(c, u.hand, nearArm(c, ch, hv), w);
  } else if (u.phase === 'sit') {
    // down onto it, hands on the armrests
    const w = Math.sin(Math.PI * clamp(c.w.sit, 0, 1)) * 0.8;
    handTo(c, 0, armrest(ch, 1, hv), w);
    handTo(c, 1, armrest(ch, -1, hv), w);
  } else if (u.phase === 'up' || u.phase === 'rise') {
    // pushing off the armrests
    const w = u.phase === 'up' ? clamp((now - u.at) / 250, 0, 1) : clamp(c.w.sit * 1.4, 0, 1);
    handTo(c, 0, armrest(ch, 1, hv), w); // (the chair's +x is its sitter's left)
    handTo(c, 1, armrest(ch, -1, hv), w);
  } else if (u.phase === 'leave') {
    handTo(c, u.hand, nearArm(c, ch, hv), 1 - u.k * 2);
  }
}

/* Someone walking is kept out of any chair that is out of its place (pulled out, turned round): pushed round it by `nudge`
   (movement.js: never into furniture), not through it; one who has been stuck a while (squeeze) brushes past closer.
   Chairs in their place are on the walking grid already. */
function clearOfChairs(c, nudge, squeeze) {
  if (!c.path || c.w.sit > 0.25) return;
  const P = c.root.position,
    own = c.ch && c.ch.ch;
  for (const ch of list) {
    if (ch === own || !away(ch)) continue;
    const p = at(ch),
      dx = P.x - p.x,
      dz = P.z - p.z,
      d = Math.hypot(dx, dz),
      lim = ((c.bodyR || 0.24) + ch.side * 0.8) * (squeeze ? 0.6 : 1);
    if (d < lim && d > 1e-4) nudge(c, (dx / d) * (lim - d), (dz / d) * (lim - d));
  }
}

// once a frame: chairs nobody holds roll home
function chairsFrame(dt) {
  for (const ch of loose) {
    if (ch.by) {
      loose.delete(ch);
      continue;
    }
    const d = wrap(home(ch) - ch.turn);
    ch.turn = Math.abs(d) < 1.5 * dt ? home(ch) : ch.turn + Math.sign(d) * 1.5 * dt;
    if (Math.abs(d) < 0.5) ch.back = Math.max(0, ch.back - 0.5 * dt); // straight first, then home
    if (!away(ch)) {
      ch.back = ch.turn = 0;
      ch.ys = ch.yaw0;
      loose.delete(ch);
    }
    show(ch);
  }
}

/* Seated between armrests narrower than its hips, a Minion is squeezed in: its hips and belly a little narrower (the
   hips bone scaled across, the chest above scaled back, so the rest is as it was), just enough to clear the armrests by
   ROOM, eased in as it sits and out as it gets up. Squeezed after the clip's pose and before the arms reach for the keys
   (chairSqueeze), measured on the pose as it is finally drawn, leaning in to type or not (squeezeFit, last:
   gltf-characters.js): a few hundred points of the skin of its hips and thighs, every other frame. On the two-eyed body
   the sides at armrest height go with the shoulder bones (their skin reaches far wider than the hips'): there the whole
   body up to the neck is squeezed instead, the arms with it and the head as wide as ever. Not on the one-eyed body,
   whose skin would show through its overalls at the chest. */
const SEATED = new Set(['sit', 'tuck', 'sat', 'up', 'rise']);
function rigSqueeze(model) {
  const bone = re => {
    let b = null;
    model.traverse(o => {
      if (o.isBone && !b && re.test(o.name)) b = o;
    });
    return b;
  };
  const hips = bone(/Hips$/),
    chest = bone(/Spine1$/),
    neck = bone(/Neck$/);
  if (!hips || !chest) return null;
  // each bone's own axis that runs across the body (the model's x), or none: then it is left as it is
  model.updateWorldMatrix(true, true);
  const across = (b, v = new T.Vector3(1, 0, 0)) =>
    v.applyQuaternion(b.getWorldQuaternion(new T.Quaternion()).invert().multiply(model.getWorldQuaternion(new T.Quaternion())));
  const ax = [hips, chest, neck].map(b => {
    if (!b) return null;
    const v = across(b),
      k = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
    const m = k.indexOf(Math.max(...k));
    return k[m] > 0.9 ? 'xyz'[m] : null;
  });
  if (!ax[0] || !ax[1]) return null;
  const pts = [],
    wide = [0, 0], // how far out the skin of the hips, and of the shoulders, reaches
    p = new T.Vector3(),
    inv = model.matrixWorld.clone().invert();
  model.traverse(o => {
    if (!o.isSkinnedMesh || !o.visible) return;
    const A = o.geometry.attributes.position,
      SI = o.geometry.attributes.skinIndex,
      SW = o.geometry.attributes.skinWeight;
    if (!SI || !SW) return;
    for (let j = 0; j < A.count; j++) {
      let bi = 0,
        bw = -1;
      for (let q = 0; q < 4; q++) {
        const w = SW.getComponent(j, q);
        if (w > bw) [bw, bi] = [w, SI.getComponent(j, q)];
      }
      const name = o.skeleton.bones[bi].name,
        up = /(Spine1|Spine2|Shoulder)$/.test(name); // squeezed only up to the neck
      if (!up && !/(Hips|Spine|UpLeg)$/.test(name)) continue;
      p.fromBufferAttribute(A, j).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      if (/(Hips|Shoulder)$/.test(name)) wide[up ? 1 : 0] = Math.max(wide[up ? 1 : 0], Math.abs(p.x));
      pts.push({ o, j, up, key: Math.floor(p.x / 0.025) + ',' + Math.floor(p.y / 0.025) + ',' + Math.floor(p.z / 0.025) });
    }
  });
  const seen = new Map();
  for (const q of pts) if (!seen.has(q.key + q.up)) seen.set(q.key + q.up, q);
  // back: the bone scaled back (the chest, or the neck when squeezed up to there) and its axis
  const high = wide[1] > wide[0] * 1.25 && !!ax[2];
  return {
    hips,
    chest,
    neck,
    ax,
    back: high ? neck : chest,
    bax: high ? ax[2] : ax[1],
    probes: [...seen.values()].filter(q => high || !q.up),
    s: 1,
    want: 1,
    tick: 0,
  };
}
const sv = new T.Vector3(),
  hv0 = new T.Vector3();
// how narrow (a share of its width) c must be to clear the armrests of chair ch, measured unsqueezed
function fit(c, sq, ch) {
  sq.hips.scale[sq.ax[0]] = sq.chest.scale[sq.ax[1]] = 1;
  if (sq.ax[2]) sq.neck.scale[sq.ax[2]] = 1;
  c.model.updateWorldMatrix(true, true);
  const yaw = ch.ys + ch.turn,
    rx = Math.cos(yaw),
    rz = -Math.sin(yaw),
    fx = Math.sin(yaw),
    fz = Math.cos(yaw),
    o = at(ch),
    a = ch.arms;
  sq.hips.getWorldPosition(hv0);
  const hx = (hv0.x - o.x) * rx + (hv0.z - o.z) * rz;
  let s = 1;
  for (const q of sq.probes) {
    q.o.getVertexPosition(q.j, sv).applyMatrix4(q.o.matrixWorld);
    const y = (sv.y - ch.p0.y) / ch.h,
      band = a.bands.find(b => y >= b[0] && y < b[1]);
    if (!band) continue;
    const lim = ch.side * band[2] - ROOM,
      dx = sv.x - o.x,
      dz = sv.z - o.z,
      z = dx * fx + dz * fz;
    if (z < ch.front * a.z[0] || z > ch.front * a.z[1]) continue;
    const off = dx * rx + dz * rz - hx; // from the hips, across
    if (off > 1e-3) s = Math.min(s, (lim - hx) / off);
    else if (off < -1e-3) s = Math.min(s, (lim + hx) / -off);
  }
  return clamp(s, SQUEEZE, 1);
}
function chairSqueeze(c, dt) {
  if (!c.model) return;
  if (c.squeeze === undefined) c.squeeze = rigSqueeze(c.model);
  const sq = c.squeeze;
  if (!sq) return;
  const u = c.ch,
    ch = u && u.ch;
  if (!(ch && ch.arms && SEATED.has(u.phase) && c.w.sit > 0.15)) sq.want = 1;
  if (sq.want === 1 && sq.s === 1) return;
  sq.s += (sq.want - sq.s) * (1 - Math.exp(-dt * (sq.want < sq.s ? 25 : 5))); // in at once, out slowly
  if (sq.want === 1 && sq.s > 0.999) sq.s = 1;
  sq.hips.scale[sq.ax[0]] = sq.s;
  sq.back.scale[sq.bax] = 1 / sq.s; // the rest as wide as ever
}
function squeezeFit(c) {
  const sq = c.squeeze,
    u = c.ch,
    ch = u && u.ch;
  if (!sq || !(ch && ch.arms && SEATED.has(u.phase) && c.w.sit > 0.15) || sq.tick++ % 2) return;
  sq.want = fit(c, sq, ch);
  sq.hips.scale[sq.ax[0]] = sq.s; // back as it is drawn
  sq.back.scale[sq.bax] = 1 / sq.s;
}

export { atRest, chairHands, chairList, chairPlace, chairSqueeze, chairTick, chairsFrame, clearOfChairs, roomToSpin, squeezeFit };
