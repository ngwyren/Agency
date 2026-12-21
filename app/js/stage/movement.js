/* Each person, each frame: steering around people, keeping apart, walking, sitting, typing, cheering. */
import { REDUCE, clamp, lerp } from '../lib/util.js';
import { SIT_Y, angLerp, chars, pickMode } from './characters.js';
import { G } from './core.js';
import { glbPose } from './gltf-characters.js';
import { MECH } from './mechanics.js';
import { confetti, puff } from './particles.js';
import { chairPlace, chairTick, clearOfChairs } from './chairs.js';
import { feelTick } from './feelings.js';
import { perchOff, perchPlace, perchTick, perchUp } from './perch.js';
import { arrive } from './seating.js';
import { faceTalker } from './talk.js';
import { working } from '../state.js';

const TURN = 11, // how quickly a body turns to face where it goes (the spring's rate, 1/s)
  SIT_RATE = 2.2; // the most of sitting down or standing up done in a second: a hop onto the seat that can be followed
/* Setting off and stopping: off from standing in a few steps (from GO0 of full speed), and slowing over the last half metre
   rather than stopping dead. The feet keep up: gltf-characters.js plays the walk at this pace. c.go is the share of full
   speed reached; errands.js plans group walks with the same rules (walkCurve). */
const GO0 = 0.3,
  slowTo = dist => clamp(0.45 + dist / 0.9, 0.45, 1),
  paced = (go, want, dt) => go + (want - go) * (1 - Math.exp(-dt * (want < go ? 8 : 4)));
// how far along a walk of L metres (its last leg `last` long) someone is, every 1/30 s from setting off to arriving
function walkCurve(L, last, speed) {
  const out = [0];
  for (let d = 0, go = GO0; d < L && out.length < 9000;) {
    const rem = L - d;
    go = paced(go, rem <= last ? slowTo(rem) : 1, 1 / 30);
    d = Math.min(L, d + (speed * go) / 30);
    out.push(d);
  }
  return out;
}

/* walking among other people:
   The path (A* on the walking grid) goes around furniture; people are moving obstacles, handled here each frame:
   steer:     look at everyone near; if we would pass closer than MECH.space within 1.6 s, lean to the side away from them
              (both keep right when it is head-on) and step back out of anyone already too close. Never turns back.
   stepAlong: a lean that would step off the walking grid is dropped; if even the straight line is blocked (after a lean),
              re-plan from here. Someone who makes no progress for 2 s re-plans and squeezes past people for a moment.
              A walker about to step into someone sitting down or getting up waits for them (inTheirWay, up to 3 s).
   separate:  after everyone moved, overlapping pairs are pushed apart (to 0.5 m; 0.44 m while squeezing past); whoever is walking
              yields to whoever stands or sits, and to anyone with furniture at their back; with furniture at the walker's
              own back, someone standing steps aside instead. Nobody walks through a chair
              someone has pulled out (chairs.js). */
function steer(c, ux, uz, now) {
  const P = c.root.position,
    sp = c.speed * c.go, // as fast as it goes right now (setting off, slowing down)
    space = MECH.space,
    rx0 = -uz,
    rz0 = ux; // (rx0, rz0): my right hand
  let ax = 0,
    az = 0;
  for (const id in chars) {
    const o = chars[id];
    if (o === c || (o.w.sit > 0.5 && !o.path)) continue; // seated people are at desks the path avoids
    const Q = o.root.position,
      rx = Q.x - P.x,
      rz = Q.z - P.z,
      d = Math.hypot(rx, rz);
    if (d > 3 || d < 1e-4) continue;
    if (d < space) {
      const k = ((space - d) / space) * 1.6;
      ax -= (rx / d) * k;
      az -= (rz / d) * k;
    }
    const wx = ux * sp - o.vx,
      wz = uz * sp - o.vz,
      w2 = wx * wx + wz * wz,
      tca = w2 > 1e-6 ? (rx * wx + rz * wz) / w2 : 0;
    if (tca <= 0 || tca > 1.6 || (rx * ux + rz * uz) / d < -0.2) continue; // moving apart, far off, or behind us
    // A stationary person beyond our next turn does not obstruct this aisle.
    // Restrict the prediction to the part of the guide actually traversed.
    const aim = c.path[c.pi];
    if (aim.guide && !o.path && sp * tca > Math.hypot(aim.x - P.x, aim.z - P.z) && Math.hypot(aim.x - Q.x, aim.z - Q.z) >= space)
      continue;
    const miss = Math.hypot(rx - wx * tca, rz - wz * tca);
    if (miss >= space) continue;
    const side = rx * rx0 + rz * rz0,
      memo = c.dodge[id];
    let dir = Math.abs(side) < 0.12 ? 1 : side > 0 ? -1 : 1;
    if (memo && now - memo.t < 600) dir = memo.dir; // keep the side we chose: no zig-zag
    c.dodge[id] = { dir, t: now };
    const k = (1 - miss / space) * (1 - tca / 1.6) * 1.8;
    ax += rx0 * dir * k;
    az += rz0 * dir * k;
  }
  if (!ax && !az) return [ux, uz];
  let vx = ux + ax,
    vz = uz + az;
  const f = vx * ux + vz * uz;
  if (f < 0.25) {
    vx += ux * (0.25 - f);
    vz += uz * (0.25 - f);
  }
  const L = Math.hypot(vx, vz) || 1;
  return [vx / L, vz / L];
}
function replan(c) {
  if (!G.nav || !c.dest) return;
  c.path = G.nav.path({ x: c.root.position.x, z: c.root.position.z }, c.via || c.dest, false).slice(1); // via: chairs.js
  c.pi = 0;
  c.prog = null;
}
/* Steered off the line (round someone in a doorway), a walker can go by a turn of their way without stepping on it. Once
   past it (or nearly on it), with the next point in clear sight over roomy floor, that next point is the one to head for:
   never back to the one behind, into whoever is coming up behind them. */
function passedBy(c) {
  const nav = G.nav,
    P = c.root.position;
  while (nav && c.pi < c.path.length - 1) {
    const a = c.path[c.pi],
      b = c.path[c.pi + 1],
      past = (P.x - a.x) * (b.x - a.x) + (P.z - a.z) * (b.z - a.z) > 0;
    // Stay on the sampled curve. Skip a missed sample only when avoidance
    // has already carried us past it, not a quarter metre before a bend.
    if (a.guide && !past) return;
    if (!(past || Math.hypot(P.x - a.x, P.z - a.z) < 0.25) || !nav.walkable(P.x, P.z) || !nav.los(P, b)) return;
    c.pi++;
    c.prog = null;
  }
}
/* Someone part way onto or off a chair can neither step aside nor be pushed, and their chair is pulled out behind them.
   A walker whose next step would take them closer than touching (plus a little air) waits for them to finish, as people do
   in a narrow aisle behind meeting chairs, instead of brushing past them: the engine test once had a walker squeeze past
   at 0.37 m behind someone sitting down, with the wall at the walker's back. At most 3 s, then the usual squeeze past. */
function inTheirWay(c, nx, nz) {
  const P = c.root.position;
  for (const id in chars) {
    const o = chars[id];
    if (o === c || o.w.sit < 0.05 || o.w.sit > 0.95) continue;
    const Q = o.root.position,
      d1 = Math.hypot(nx - Q.x, nz - Q.z);
    if (d1 < (c.bodyR + o.bodyR) * 1.04 && d1 < Math.hypot(P.x - Q.x, P.z - Q.z)) return true;
  }
  return false;
}
function stepAlong(c, dt, now) {
  passedBy(c);
  const P = c.root.position;
  let p = c.path[c.pi],
    dx = p.x - P.x,
    dz = p.z - P.z,
    dist = Math.hypot(dx, dz);
  c.go = paced(c.go, c.pi === c.path.length - 1 ? slowTo(dist) : 1, dt);
  let step = c.speed * c.go * dt;
  // A rounded turn can contain several short spans in one tick. Spend the
  // rest of this frame's stride on the next span so the feet keep their pace.
  while (p.guide && c.pi < c.path.length - 1 && dist <= step) {
    step -= dist;
    P.x = p.x;
    P.z = p.z;
    c.prog = null;
    p = c.path[++c.pi];
    dx = p.x - P.x;
    dz = p.z - P.z;
    dist = Math.hypot(dx, dz);
  }
  const end = c.pi === c.path.length - 1;
  if (dist <= step) {
    P.x = p.x;
    P.z = p.z;
    c.prog = null;
    if (++c.pi >= c.path.length) {
      arrive(c);
      return false;
    }
    return true;
  }
  let ux = dx / dist,
    uz = dz / dist;
  const nav = G.nav,
    last = end,
    onGrid = !nav || nav.walkable(P.x, P.z);
  // no leaning while still among the chairs and desks (getting up, sitting down): there the path itself is the way through
  if (MECH.avoid && onGrid && now > c.ghostUntil && !(last && dist < 1.2)) [ux, uz] = steer(c, ux, uz, now);
  let nx = P.x + ux * step,
    nz = P.z + uz * step;
  // the first leg (out of a chair) and the last (into one) cross furniture by design. In between, a lean stays on roomy
  // floor and nobody walks into furniture: after a lean or a push the straight way on can clip a corner, so re-plan (and
  // hold still for that frame)
  if (nav && !last && c.pi > 0 && nav.isOpen(P.x, P.z)) {
    if (onGrid && !nav.walkable(nx, nz)) {
      ux = dx / dist;
      uz = dz / dist;
      nx = P.x + ux * step;
      nz = P.z + uz * step;
    }
    if (!nav.isOpen(nx, nz)) {
      if (now > c.repathAt) {
        c.repathAt = now + 600;
        replan(c);
      }
      return true;
    }
  }
  if (now > c.ghostUntil && inTheirWay(c, nx, nz)) {
    if (!c.waitFrom) c.waitFrom = now;
    if (now - c.waitFrom < 3000) {
      c.go = 0; // stand and wait (setting off again eases in), and waiting is not being stuck
      c.prog = null;
      return true;
    }
  } else c.waitFrom = 0;
  P.x = nx;
  P.z = nz;
  // facing the way on, and in the last 0.4 m before a turn already turning toward the next leg (the feet keep to the path)
  const q = !end && c.path[c.pi + 1];
  if (q && dist < 0.4) {
    const ex = q.x - p.x,
      ez = q.z - p.z,
      el = Math.hypot(ex, ez) || 1,
      t = (1 - dist / 0.4) * 0.5;
    c.tyaw = Math.atan2(ux + (ex / el - ux) * t, uz + (ez / el - uz) * t);
  } else c.tyaw = Math.atan2(ux, uz);
  if (!c.prog || dist < c.prog.d - 0.1) c.prog = { d: dist, t: now };
  else if (now - c.prog.t > 2000) {
    c.prog = null;
    c.ghostUntil = now + 1800;
    if (now > c.repathAt) {
      c.repathAt = now + 600;
      replan(c);
    }
  }
  return true;
}
function separate(now) {
  const list = Object.values(chars);
  // round a chair someone has pulled out (chairs.js) first, so that keeping people apart has the last word: brushing a
  // chair is better than standing in someone. Stuck for a while (see stepAlong), one squeezes past it
  for (const c of list) clearOfChairs(c, nudge, now < c.ghostUntil);
  for (
    let pass = 0;
    pass < 3;
    pass++ // three times: in a crowd, pushing one pair apart can press another together
  )
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i],
          b = list[j];
        const ma = !!a.path && a.w.sit < 0.25,
          mb = !!b.path && b.w.sit < 0.25;
        if (!ma && !mb) continue;
        // two bodies touch at the sum of their widths; a little air beyond that. Someone squeezing past after being stuck
        // (see stepAlong) may brush closer, never inside the other
        const touch = a.bodyR + b.bodyR,
          lim = now < a.ghostUntil || now < b.ghostUntil ? touch * 0.9 : touch * 1.04;
        const A = a.root.position,
          B = b.root.position;
        let dx = B.x - A.x,
          dz = B.z - A.z,
          d = Math.hypot(dx, dz);
        if (d >= lim) continue;
        const push = lim - d;
        if (d < 1e-4) {
          dx = Math.sin(a.seed + b.seed);
          dz = Math.cos(a.seed + b.seed);
          d = 1;
        } // exactly on top: any side, the same each time
        const nx = dx / d,
          nz = dz / d,
          wa = ma ? (mb ? 0.5 : 1) : 0,
          wb = mb ? (ma ? 0.5 : 1) : 0;
        // whoever cannot be pushed (furniture behind them) leaves the whole push to the other
        const okA = wa && nudge(a, -nx * push * wa, -nz * push * wa),
          okB = wb && nudge(b, nx * push * wb, nz * push * wb);
        if (wa && wb && !okA) nudge(b, nx * push * 0.5, nz * push * 0.5);
        else if (wa && wb && !okB) nudge(a, -nx * push * 0.5, -nz * push * 0.5);
        // squeezing past someone standing, with furniture at one's back: the one standing makes way (never someone seated)
        else if (wa && !wb && !okA && b.w.sit < 0.25) nudge(b, nx * push, nz * push);
        else if (wb && !wa && !okB && a.w.sit < 0.25) nudge(a, -nx * push, -nz * push);
      }
}
function nudge(c, dx, dz) {
  // a push never moves someone into furniture
  const P = c.root.position,
    nav = G.nav;
  if (nav && nav.isOpen(P.x, P.z) && !nav.isOpen(P.x + dx, P.z + dz)) return false;
  P.x += dx;
  P.z += dz;
  return true;
}
function animateChar(c, dt, now) {
  const t = now / 1000;
  let moving = false;
  const held = chairTick(c, dt, now); // pushing back from the desk before getting up (chairs.js)
  perchTick(c, now); // a seat that stays where it is: taken from the floor in front of it (perch.js)
  if (c.path && !held) {
    if (c.w.sit > 0.25) {
      c.tw.sit = 0;
      perchUp(c);
    } else {
      perchOff(c); // on their feet in front of the seat: the walk starts there
      moving = stepAlong(c, dt, now);
    }
  }
  // Follow the top of a rug, easing onto the lip over the last few centimetres of a step.
  if (G.rugs.length) {
    const pos = c.root.position;
    let y = G.floorY;
    for (const { min, max } of G.rugs) {
      const inside = Math.min(pos.x - min[0], max[0] - pos.x, pos.z - min[2], max[2] - pos.z);
      y = Math.max(y, G.floorY + (max[1] - G.floorY + 0.00025) * clamp((inside + 0.19) / 0.11, 0, 1));
    }
    pos.y = y;
  }
  if (!c.path) faceTalker(c); // standing and talking: turned to the other
  if (!moving) c.go = GO0; // the next walk sets off from a slower first step
  c.vx = moving ? Math.sin(c.tyaw) * c.speed * c.go : 0;
  c.vz = moving ? Math.cos(c.tyaw) * c.speed * c.go : 0;
  const atDesk = c.spot === 'desk' && !c.path && !c.turnedTo && (G.standing || c.w.sit > 0.5);
  if (atDesk && now > c.modeUntil) pickMode(c, now);
  c.tw.walk = moving ? 1 : 0;
  c.tw.type = atDesk && (working(c.st) || c.deskWork) && c.mode === 'type' ? 1 : 0;
  c.tw.read = atDesk && c.mode === 'read' ? 1 : 0;
  c.tw.sip = atDesk && c.mode === 'sip' ? 1 : 0;
  c.tw.talk = now < c.talkUntil ? 1 : 0;
  c.tw.cheer = now < c.cheerUntil ? 1 : 0;
  c.tw.down = c.st === 'error' ? 1 : 0;
  c.tw.wave = c.st === 'deliver' && !c.path ? 1 : 0;
  feelTick(c, dt, now); // a stretch, a doze, a temper now and then: may take the hands off the keys (feelings.js)
  const k = 1 - Math.exp(-dt * 8),
    most = SIT_RATE * dt;
  let settling = false;
  for (const key in c.w) {
    const d = c.tw[key] - c.w[key];
    if (Math.abs(d) > 0.004) settling = true;
    c.w[key] += key === 'sit' ? clamp(d * k, -most, most) : d * k;
  }
  // The short stride needs to face the path within the first footfall,
  // including the turn away from a standing desk. Keep idle turns gentle.
  const turn = moving && c.glb?.groundedStride ? 25 : TURN;
  for (let n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n, off; n > 0; n--) {
    off = angLerp(c.yaw, c.tyaw, 1) - c.yaw;
    c.yawV += (turn * turn * off - 2 * turn * c.yawV) * h;
    c.yaw += c.yawV * h;
  }
  c.root.rotation.y = c.yaw;
  chairPlace(c); // on a swivel chair: where it is, turned with it
  perchPlace(c); // getting onto or off a seat that stays where it is: between it and the floor in front of it
  if (c.yaw === c.tyaw) c.yawV = 0; // put there (a chair, a seat): nothing left to turn
  c.proc.position.z = (c.seatOff || 0) * c.w.sit;
  if (Math.abs(angLerp(c.yaw, c.tyaw, 1) - c.yaw) > 0.01) settling = true;
  c.phase += dt * (moving ? c.speed * c.go * 4.6 : 0);
  // squash and stretch: a damped spring, kicked when someone sets off, stops, sits down, stands up or cheers
  const cheering = c.tw.cheer > 0,
    sitting = c.tw.sit > 0.5;
  if (cheering && !c.cheered) {
    c.sqv += 2;
    if (MECH.confetti && !REDUCE) confetti(c);
  }
  if (moving !== c.moved) c.sqv += moving ? -1 : -1.4;
  if (sitting !== c.sat) c.sqv += sitting ? -1.6 : 1.2;
  c.cheered = cheering;
  c.moved = moving;
  c.sat = sitting;
  if (MECH.squash && !REDUCE) {
    for (let n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n; n > 0; n--) {
      c.sqv += (-180 * c.sq - 12 * c.sqv) * h;
      c.sq = clamp(c.sq + c.sqv * h, -0.35, 0.35);
    }
    const q = c.sq * MECH.squash * (c.mixer ? 0.35 : 1); // a lifelike glTF person only gets a hint of it
    c.root.scale.set(1 - q * 0.5, 1 + q, 1 - q * 0.5);
    if (Math.abs(c.sq) > 0.002 || Math.abs(c.sqv) > 0.02) settling = true;
  } else if (c.sq || c.sqv) {
    c.sq = c.sqv = 0;
    c.root.scale.set(1, 1, 1);
  }
  // a small puff of dust at each footfall
  const stepN = Math.floor(c.phase / Math.PI);
  if (moving && stepN !== c.stepN && MECH.dust && !REDUCE) {
    const sd = stepN % 2 ? 0.09 : -0.09,
      fx = Math.sin(c.yaw),
      fz = Math.cos(c.yaw);
    puff(c.root.position.x - fz * sd - fx * 0.06, c.root.position.z + fx * sd - fz * 0.06);
  }
  c.stepN = stepN;
  if (c.mixer) {
    glbPose(c, dt, now);
    return true;
  }
  const s = Math.sin(c.phase),
    walk = c.w.walk,
    sit = c.w.sit,
    typ = c.w.type * (G.standing ? 1 : sit),
    talk = c.w.talk,
    cheer = c.w.cheer,
    wave = c.w.wave;
  const sw = MECH.swing * walk;
  for (let i = 0; i < 2; i++) {
    const sg = i ? -1 : 1,
      L = c.legs[i],
      Ar = c.arms[i];
    L.thigh.rotation.x = lerp(-sg * s * 0.6 * sw, -1.52, sit);
    L.knee.rotation.x = lerp(Math.max(0, sg * s) * 0.75 * sw, 1.52, sit);
    let ax = sg * s * 0.5 * sw;
    ax = lerp(ax, c.bodyR ? -1.0 : -0.32, sit * (1 - c.w.type));
    ax = lerp(ax, -1.08 + Math.sin(t * 19 + i * 2.1) * 0.07, typ);
    ax = lerp(ax, c.bodyR ? -1.15 : -0.75, c.w.read * (G.standing ? 1 : sit) * 0.6);
    if (i === 1) {
      ax = lerp(ax, -2.15, c.w.sip);
      ax = lerp(ax, -0.6 - Math.abs(Math.sin(t * 3.2)) * 0.4, talk * (1 - typ));
      ax = lerp(ax, -2.6 + Math.sin(t * 7) * 0.25, wave);
    }
    ax = lerp(ax, -2.95, cheer);
    Ar.sh.rotation.x = ax;
    Ar.sh.rotation.z = -sg * (0.07 + 0.14 * cheer) + (i === 1 ? 0.35 * wave : 0);
  }
  c.body.position.y =
    lerp(Math.abs(Math.sin(c.phase)) * 0.045 * walk * MECH.bounce, c.sitY != null ? c.sitY : SIT_Y, sit) +
    Math.sin(t * 1.7 + c.seed) * 0.006 +
    Math.max(0, Math.sin(t * 10)) * 0.07 * cheer * (1 - sit) * MECH.jump;
  c.torso.rotation.x = 0.06 * walk + 0.1 * c.w.read * (G.standing ? 1 : sit);
  c.head.rotation.x = Math.sin(t * 8.5) * 0.06 * talk + 0.22 * c.w.read + 0.4 * c.w.down;
  c.lookT = lerp(c.lookT, atDesk ? c.look : 0, 1 - Math.exp(-dt * 3));
  c.head.rotation.y = c.lookT + (1 - walk) * (1 - typ) * Math.sin(t * 0.37 + c.seed) * 0.12;
  if (c.eyes) {
    // a blink every few seconds (0.14 s)
    if (now > c.blinkAt + 140) c.blinkAt = now + 2200 + ((c.seed * 7919 + now) % 3800);
    const b = now > c.blinkAt ? 1 - Math.sin(((now - c.blinkAt) / 140) * Math.PI) * 0.9 : 1;
    for (const e of c.eyes) e.scale.y = b;
  }
  return moving || settling;
}

export { animateChar, separate, walkCurve };
