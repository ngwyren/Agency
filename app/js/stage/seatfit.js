/* Seated on the seat, not in it. A Minion is short and round, and its sitting clips are made for one chair: on any other
   its boots sink into the front of the cushion, its back into the backrest, its sides into the armrests and its belly into
   the desk. So each seat is measured, and the body as it is finally drawn is fitted to it:
     the seat   rays against the furniture's stand-ins give the top of its cushion, the face of its backrest and the inner
                faces of its armrests (a swivel chair: once for all its copies, in the chair's own frame, so it holds
                wherever the chair rolls and turns; any other seat: once, where it stands), and what is ahead of
                where a swivel chair rests or another seat stands (a desk's edge, its drawers, its legs);
     the body   some thousand points of its skin, chosen once per model, put where the pose has them: every other frame
                while sitting down, rolling in or getting up, eight times a second once settled and the pose changes
                (another clip, a feeling), twice a second while it does not;
     the fit    the body is raised (or lowered) until its hips rest on the cushion, each leg lifted at the hip until its
                boot does, moved forward until its back and head clear the backrest, moved across to the middle of
                armrests closer than its hips, raised until its sides are over armrests it is wider than (a round
                body sits on them, as it would), and the chair kept rolled back from a desk its belly or boots would
                be in (keep: chairs.js rolls it; scootCap: how far forward typing may then move it). On a seat that
                cannot roll, the body moves back from a table instead, as far as the backrest lets.
   The body is only ever moved whole, and its legs turned at the hip: it is never drawn narrower, nor a shoulder drawn in.
   Nobody is bent out of shape to fit a chair. And nobody picks a seat they do not fit: `suits` says whether a body goes
   between a seat's arms (places.js offers a break seat only to those it suits). Sitting up on the arms is only what is
   left for a seat someone is put on regardless.
   Each eases to what was measured, and is only undone once there is a band more room than it needs, so a breath or a
   keystroke moves nothing. What a person needed on a seat is kept for the next time they take it. */
import { atRest, chairUnder } from './chairs.js';
import { G, T, world } from './core.js';
import { castRay } from './rays.js';
import { turnWorld } from './reach.js';
import { rc, realMesh } from './seating.js';
import { clamp } from '../lib/util.js';

const ROOM = 0.012, // metres kept between skin and armrest as the rays find them (with this much a crewmate's bean goes
  // between an Embody's arms, and the sit test, which measures against the furniture as drawn, finds no skin through them)
  ACROSS = 0.12, // how far the body may be moved across the seat: to the middle of its armrests, away from a sofa's one
  REST = 0.006, // between skin and cushion (the stand-ins the rays meet are within a centimetre of what is drawn)
  TOE = 0.016, // between a boot and the cushion: its front edge, where boots are, is where a stand-in is furthest off
  CLEAR = 0.01, // between the back and the backrest
  DESK = 0.025, // between the belly and the desk: more than typing keeps (reach.js), which then seldom has to move anyone back
  BAND = 0.012, // a fit is undone only once there is this much more room than it needs: it settles instead of see-sawing
  DEEP = 0.14, // a point further in than this is past the seat (under it, behind it), not in it
  UP = [-0.06, 0.26], // how far the body may be lowered and raised, metres (raised: onto armrests it is wider than)
  FWD = 0.2, // and moved forward on the seat (a sofa's back is further behind a body than its pack is deep)
  RETREAT = 0.05, // or back, on a seat that cannot roll back from a table
  LEG = 0.6, // radians a leg may be lifted at the hip
  KEEP = 0.22, // metres a chair may stay rolled back from its desk
  HOP = 0.03, // between skin and the cushion's edge while the body crosses it, getting on or off
  EVERY = 120, // milliseconds between two looks at someone settled: when the pose changes (another clip, a feeling)
  SLOW = 480; // and once nothing has needed changing for a while
// the measures of a seat, as tables: [first, step, count] along each of their two sides (metres; heights from the cushion's top)
const FLOOR = [-0.2, 0.025, 33, -0.35, 0.05, 15], // the cushion's top: forward of the seat's point, across
  BACK = [0.05, 0.04, 22, -0.45, 0.05, 19], // the backrest's face: height, across (as far across as a wide body's flanks)
  WALL = [0.08, 0.0125, 28, -0.2, 0.05, 13], // an armrest's inner face: height, forward
  AHEAD = [0.04, 0.01, 41, -0.3, 0.1, 7], // the desk: height, across
  SPOTS = [
    [0.1, 0],
    [0.15, 0.08],
    [0.15, -0.08],
    [0.2, 0],
  ],
  FREE = 9; // nothing ahead
const table = ([u0, du, nu, v0, dv, nv], up = 0) => ({ u0: u0 + up, du, nu, v0, dv, nv, a: new Float32Array(nu * nv).fill(NaN) });
/* A table's value at (u, v): of the entries round it (up to four; `more` rows further each way along u as well), the largest
   (sign 1) or the smallest (-1); NaN: none there. */
function near(t, u, v, sign, more = 0) {
  const i0 = Math.floor((u - t.u0) / t.du),
    j0 = Math.floor((v - t.v0) / t.dv);
  let best = NaN;
  for (let i = Math.max(0, i0 - more); i <= i0 + 1 + more && i < t.nu; i++)
    for (let j = Math.max(0, j0); j <= j0 + 1 && j < t.nv; j++) {
      const x = t.a[i * t.nv + j];
      if (x === x && !(best * sign >= x * sign)) best = x;
    }
  return best;
}
/* How far up a point beside the seat has to go to be over the armrest on its side (t: that side's faces; the point y up,
   f forward, `out` from the seat's middle line): above the highest that armrest comes nearer the middle than the point is.
   Negative: it is that far over it already. -Infinity: no armrest there is nearer the middle than it. */
function over(t, y, f, out) {
  const j0 = Math.floor((f - t.v0) / t.dv);
  let top = -1;
  for (let j = Math.max(0, j0); j <= j0 + 1 && j < t.nv; j++)
    for (let i = t.nu - 1; i > top; i--) {
      const x = t.a[i * t.nv + j];
      if (x === x && x < out) top = i;
    }
  return top < 0 ? -Infinity : t.u0 + (top + 1) * t.du - y; // (its top is between the last ray that met it and the next)
}
/* What is ahead at height u, v across: between two heights the further of the two (skin level with a desk top's upper or
   lower face is not in its edge), across the nearer column. A leg's, the nearer: a shin under a desk is level with its
   underside, and a centimetre up into it is the desk's front rail through the shin. */
function ahead(t, u, v, near) {
  const i = Math.floor((u - t.u0) / t.du),
    j = Math.round((v - t.v0) / t.dv);
  if (i < 0 || i + 1 >= t.nu || j < 0 || j >= t.nv) return FREE;
  const a = t.a[i * t.nv + j],
    b = t.a[(i + 1) * t.nv + j];
  return near ? Math.min(a, b) : Math.max(a, b);
}

/* A seat's shape about the point (x, z), facing yaw: `own` (a swivel chair's model and copy) alone, or everything there.
   null when no cushion is found (its stand-in has not arrived). */
function measure(x, z, yaw, own, top0) {
  world.updateMatrixWorld(true);
  const fx = Math.sin(yaw),
    fz = Math.cos(yaw),
    rx = fz,
    rz = -fx,
    y0 = G.floorY,
    keep = own ? o => realMesh(o) && o.userData.shadowOf === own.id : realMesh,
    skip = own ? (o, i) => i !== own.i : null;
  // how far from (f forward, s across, y up) a ray along (df, ds, dy) meets the seat; NaN: it does not
  const ray = (f, s, y, df, ds, dy, far) => {
    const h = castRay(
      world,
      rc.layers,
      x + fx * f + rx * s,
      y0 + y,
      z + fz * f + rz * s,
      fx * df + rx * ds,
      dy,
      fz * df + rz * ds,
      0,
      far,
      keep,
      skip,
    );
    return h ? h.distance : NaN;
  };
  let top = top0 > 0 ? top0 : NaN;
  if (!(top > 0))
    for (const [f, s] of SPOTS) {
      const t = 1 - ray(f, s, 1, 0, 0, -1, 0.8);
      if (t > 0.2 && t < 0.75 && !(t >= top)) top = t;
    }
  if (!(top > 0)) return null;
  // the cushion: its top from above, and its own height the middle one of where the hips go (a seam reads low, a bolster high)
  const floor = table(FLOOR),
    mid = [];
  for (let i = 0; i < floor.nu; i++)
    for (let j = 0; j < floor.nv; j++) {
      const f = floor.u0 + i * floor.du,
        s = floor.v0 + j * floor.dv,
        v = top + 0.12 - ray(f, s, top + 0.12, 0, 0, -1, 0.3);
      floor.a[i * floor.nv + j] = v;
      if (f > -0.01 && f < 0.26 && Math.abs(s) < 0.16 && Math.abs(v - top) < 0.08) mid.push(v);
    }
  if (mid.length) top = mid.sort((a, b) => a - b)[mid.length >> 1];
  // what is much higher or lower is not cushion (the foot of the backrest, an armrest's post, the frame)
  for (let k = 0; k < floor.a.length; k++) if (!(floor.a[k] >= top - 0.06 && floor.a[k] <= top + 0.05)) floor.a[k] = NaN;
  // the backrest, from the front: what a ray meets before the seat's point is not it (an armrest's end; a table: then from
  // the seat's point on)
  const back = table(BACK, top);
  for (let i = 0; i < back.nu; i++)
    for (let j = 0; j < back.nv; j++) {
      const y = back.u0 + i * back.du,
        s = back.v0 + j * back.dv;
      let v = 0.6 - ray(0.6, s, y, -1, 0, 0, 1.2);
      if (v > 0.05 && !own) v = 0.05 - ray(0.05, s, y, -1, 0, 0, 0.65);
      back.a[i * back.nv + j] = v <= 0.05 ? v : NaN;
    }
  // the armrests, from the middle outward each way: nearer than a body's half-width is the backrest's own inside
  const wall = [table(WALL, top), table(WALL, top)];
  for (let k = 0; k < 2; k++)
    for (let i = 0; i < wall[k].nu; i++)
      for (let j = 0; j < wall[k].nv; j++) {
        const d = ray(wall[k].v0 + j * wall[k].dv, 0, wall[k].u0 + i * wall[k].du, 0, k ? 1 : -1, 0, 0.6);
        wall[k].a[i * wall[k].nv + j] = d >= 0.15 ? d : NaN;
      }
  // what a seat that stays where it is rests on: it is not ahead of itself (lookAhead)
  const h = own ? null : castRay(world, rc.layers, x + fx * 0.12, y0 + top + 0.3, z + fz * 0.12, 0, -1, 0, 0, 0.5, keep, skip);
  // where the cushion ends in front, and the most it rises to in its last hand's breadth: what getting on or off crosses
  let edge = -Infinity,
    rim = top;
  for (let i = 0; i < floor.nu; i++)
    for (let j = 0; j < floor.nv; j++)
      if (floor.a[i * floor.nv + j] === floor.a[i * floor.nv + j] && Math.abs(floor.v0 + j * floor.dv) < 0.2)
        edge = Math.max(edge, floor.u0 + i * floor.du);
  for (let i = 0; i < floor.nu; i++)
    if (floor.u0 + i * floor.du > edge - 0.1)
      for (let j = 0; j < floor.nv; j++) rim = Math.max(rim, floor.a[i * floor.nv + j] || 0);
  return { top, floor, back, wall, edge, rim, under: h ? { o: h.object, i: h.instanceId } : null };
}
/* What is ahead of the point (x0, z0), facing ys: by height and across, how far the first obstacle is (the seat itself,
   which `skip` names, left out). Over a desk's top nothing counts: leaning over it is typing's business (reach.js). */
function lookAhead(x0, z0, ys, top, skip) {
  world.updateMatrixWorld(true);
  const t = table(AHEAD, top),
    fx = Math.sin(ys),
    fz = Math.cos(ys);
  for (let j = 0; j < t.nv; j++) {
    const s = t.v0 + j * t.dv,
      x = x0 + fz * s,
      z = z0 - fx * s;
    let edge = FREE;
    for (let i = 0; i < t.nu; i++) {
      const h = castRay(world, rc.layers, x, G.floorY + t.u0 + i * t.du, z, fx, 0, fz, 0, 1, realMesh, skip),
        d = h ? h.distance : FREE;
      t.a[i * t.nv + j] = d;
      if (d < edge) edge = d;
    }
    // the desk's top: the highest its edge reaches, and 2 cm more (the top as drawn can be that much above its stand-in's);
    // above it the room is free
    let hi = -1;
    for (let i = 0; i < t.nu; i++) if (t.a[i * t.nv + j] <= edge + 0.15) hi = i;
    for (let i = hi + 1; i < t.nu; i++) t.a[i * t.nv + j] = hi >= 0 && i <= hi + 2 ? t.a[hi * t.nv + j] : FREE;
  }
  return t;
}
const pockets = new Map(); // a swivel chair model, or a seat: its shape ({ none: when to look again } while there is none)
let pocketsFor = null;
function pocketOf(c, ch, now) {
  if (pocketsFor !== G.stream) {
    pockets.clear(); // a new office
    pocketsFor = G.stream;
  }
  const key = ch ? ch.id + ':' + ch.h.toFixed(3) : c.seat.key;
  let p = pockets.get(key);
  if (!p || now > p.none) {
    p = ch
      ? measure(ch.p0.x - Math.sin(ch.ys) * ch.back, ch.p0.z - Math.cos(ch.ys) * ch.back, ch.ys + ch.turn, ch)
      : atRest(() => measure(c.seat.x, c.seat.z, c.seat.yaw, null, c.seatTop)); // with every chair in its place
    pockets.set(key, (p = p || { none: now + 1000 }));
  }
  return p.none ? null : p;
}

/* The skin points to check, chosen once per body from its rest pose, one per few centimetres of skin and of each kind
   (closer on the boots, which are small, and the front, which meets a table's thin edge): the hips and thighs (they rest on the cushion), each leg and boot, the back of
   the trunk and head (the backrest), the trunk's sides where the arms grow out (the armrests), and the whole front of the
   trunk and head with the legs (the desk: a crewmate's visor is as far forward as its belly). Of the skin in each few centimetres the point kept is the one furthest out the way that kind is
   met (the lowest of the underside, the widest of a side): any other reads the body up to a centimetre smaller than it
   is. Each point is kept as its bones move it (a bone, its share, the point in that bone's own space), so where the pose
   has it is a few multiplications: the mesh's own way (getVertexPosition) multiplies two matrices per bone per point,
   and reads the mesh's place as it was when last drawn. */
const SEAT = 1,
  LEG0 = 2,
  LEG1 = 4,
  REAR = 8,
  SIDE = 16,
  FRONT = 32,
  LOWER = /(Left|Right)(Leg|Foot|ToeBase)$/, // the bones of a leg below the knee
  ARM = /(Left|Right)(Arm|ForeArm|Hand)/; // of an arm past the shoulder, and its hand
function rigFit(c) {
  const model = c.model,
    all = [],
    upLeg = [null, null],
    toModel = new T.Matrix4(),
    p = new T.Vector3();
  model.updateWorldMatrix(true, true);
  const inv = model.matrixWorld.clone().invert();
  model.traverse(o => {
    if (o.isBone) {
      const m = /(Left|Right)UpLeg$/.exec(o.name),
        k = m && m[1] === 'Right' ? 1 : 0; // the right one second
      if (m && !upLeg[k]) upLeg[k] = o;
    }
    if (!o.isSkinnedMesh || !o.visible) return;
    const A = o.geometry.attributes.position,
      SI = o.geometry.attributes.skinIndex,
      SW = o.geometry.attributes.skinWeight;
    if (!SI || !SW) return;
    toModel.multiplyMatrices(inv, o.matrixWorld); // at rest a skinned vertex is where the mesh puts it
    for (let j = 0; j < A.count; j++) {
      let bi = 0,
        bw = -1,
        sum = 0,
        low = 0; // how much of it the lower leg and boot move
      for (let q = 0; q < 4; q++) {
        const w = SW.getComponent(j, q),
          b = SI.getComponent(j, q);
        sum += w;
        if (LOWER.test(o.skeleton.bones[b].name)) low += w;
        if (w > bw) [bw, bi] = [w, b];
      }
      const at = p.fromBufferAttribute(A, j).applyMatrix4(toModel).clone();
      all.push({ o, j, bone: o.skeleton.bones[bi].name, at, low: low / (sum || 1) });
    }
  });
  // which way the body faces at rest: from the middle of the chest to the eyes and mouth
  const mid = re => {
    const a = all.filter(q => re.test(q.bone));
    return a.length ? a.reduce((s, q) => s.add(q.at), new T.Vector3()).divideScalar(a.length) : null;
  };
  const chest = mid(/(Spine1|Spine2)$/) || new T.Vector3(),
    face = mid(/(eye|jaw|lid|tongue)/),
    fwd = face ? face.sub(chest).setY(0).normalize() : new T.Vector3(0, 0, 1);
  /* The trunk is all the skin but the arms and the legs below the knee, whichever bone moves it most: on the two-eyed
     body much of the belly goes with the neck and head, and its flanks with the shoulders and thighs. Skin under the
     hips that a leg bone moves most, but only in part, is the body's underside too: lifting the leg does not lift it. */
  const seen = new Map(),
    across = new T.Vector3(0, 1, 0).cross(fwd),
    legOf = q => {
      const m = LOWER.exec(q.bone);
      return m && q.low >= 0.6 ? m : null;
    },
    trunk = all.filter(q => !ARM.test(q.bone) && !legOf(q)),
    base = trunk.reduce((y, q) => Math.min(y, q.at.y), Infinity); // the trunk's underside
  for (const q of trunk) {
    q.a = p.subVectors(q.at, chest).dot(fwd);
    q.s = Math.abs(p.dot(across));
    q.h = q.at.y - base; // (heights in the model's own measure: a Minion is about one tall)
  }
  const half = trunk.reduce((w, q) => (q.h < 0.32 ? Math.max(w, q.s) : w), 0), // half its width where a seat's arms are
    keep = (q, cell, kind, out) => {
      const key = Math.floor(q.at.x / cell) + ',' + Math.floor(q.at.y / cell) + ',' + Math.floor(q.at.z / cell) + ',' + kind,
        had = seen.get(key);
      if (!had || out > had.out) seen.set(key, { q, out });
    };
  for (const q of all) {
    const leg = !ARM.test(q.bone) && legOf(q);
    if (!leg) continue;
    q.g = (leg[1] === 'Right' ? LEG1 : LEG0) | FRONT;
    keep(q, 0.012, q.g, 0);
  }
  for (const q of trunk) {
    q.g = 0;
    if (q.h < 0.12) q.g |= SEAT;
    if (q.a < 0.02) q.g |= REAR;
    if (q.a > -0.02) q.g |= FRONT;
    if (q.h < 0.32 && q.s > 0.6 * half) q.g |= SIDE; // only its outer parts can come near an armrest
    if (q.g & SEAT) keep(q, 0.025, SEAT, -q.h);
    if (q.g & REAR) keep(q, 0.04, REAR, -q.a);
    if (q.g & FRONT) keep(q, 0.02, FRONT, q.a); // (closer: a table's top is 3 cm thick, a visor's rim meets its edge)
    if (q.g & SIDE) keep(q, 0.025, SIDE, q.s);
  }
  // each point by its bones: up to four (bone, share, the point as that bone carries it)
  const pts = [...new Set([...seen.values()].map(x => x.q))], // (one point may be the furthest out of several kinds)
    n = pts.length,
    kind = new Uint8Array(n),
    bones = new Array(n * 4).fill(null),
    share = new Float32Array(n * 4),
    spot = new Float32Array(n * 12),
    M = new T.Matrix4();
  pts.forEach(({ o, j, g }, i) => {
    const SI = o.geometry.attributes.skinIndex,
      SW = o.geometry.attributes.skinWeight;
    kind[i] = g;
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += SW.getComponent(j, k);
    for (let k = 0; k < 4; k++) {
      const w = SW.getComponent(j, k) / (sum || 1),
        b = SI.getComponent(j, k);
      if (!(w > 0)) continue;
      bones[i * 4 + k] = o.skeleton.bones[b];
      share[i * 4 + k] = w;
      p.fromBufferAttribute(o.geometry.attributes.position, j).applyMatrix4(
        M.multiplyMatrices(o.skeleton.boneInverses[b], o.bindMatrix),
      );
      spot.set([p.x, p.y, p.z], (i * 4 + k) * 3);
    }
  });
  return {
    model,
    n,
    kind,
    bones,
    share,
    spot,
    upLeg,
    held: [new T.Quaternion(), new T.Quaternion()], // each thigh bone as the clip left it this frame
    on: [false, false],
    sides: new Float32Array(n * 4), // the points of its sides, as last looked at (fitSeat)
    half, // half the trunk's width where a seat's arms are, in the model's own measure (suits)
    tick: Math.floor((c.seed || 0) * 97), // people are looked at in turn, not all in one frame
    jit: ((c.seed || 0) * 7.3) % 1,
    every: EVERY, // milliseconds to the next look: longer while nothing changes
    last: 0,
    brisk: 0,
    act: null,
    feel: null,
  };
}
// where the pose has point i of a rig, in the world
function place(r, i, out) {
  let x = 0,
    y = 0,
    z = 0;
  for (let k = i * 4, end = k + 4; k < end; k++) {
    const b = r.bones[k];
    if (!b) continue;
    const e = b.matrixWorld.elements,
      w = r.share[k],
      qx = r.spot[k * 3],
      qy = r.spot[k * 3 + 1],
      qz = r.spot[k * 3 + 2];
    x += w * (e[0] * qx + e[4] * qy + e[8] * qz + e[12]);
    y += w * (e[1] * qx + e[5] * qy + e[9] * qz + e[13]);
    z += w * (e[2] * qx + e[6] * qy + e[10] * qz + e[14]);
  }
  return out.set(x, y, z);
}

// what someone needs on one seat (a swivel chair, or a seat's place): as it is now, and as last measured
function fitOn(c, key) {
  const m = c.fits || (c.fits = new Map());
  let f = m.get(key);
  if (!f) {
    // another chair of a kind they have sat on: what they needed on that one, to start from (the last such one sat on)
    let like = null;
    if (key.id) for (const o of m.values()) if (o.key.id === key.id && o.key.h === key.h && o.seen) like = o;
    m.set(
      key,
      (f = {
        key,
        up: like ? like.upWant : 0,
        upWant: like ? like.upWant : 0,
        fwd: like ? like.fwdWant : 0,
        fwdWant: like ? like.fwdWant : 0,
        side: 0,
        sideWant: 0,
        leg: like ? [...like.legWant] : [0, 0],
        legWant: like ? [...like.legWant] : [0, 0],
        env: [-Infinity, -Infinity], // how far past its armrest each side has been lately
        ask: -Infinity, // the most the desk ahead has asked their chair to keep back by lately
        keep: 0,
      }),
    );
  }
  return f;
}
const NONE = { up: 0, fwd: 0, side: 0 },
  toward = (v, to, kin, kout) => (Math.abs(to - v) < 2e-4 ? to : v + (to - v) * (to > v ? kin : kout));
/* Each frame, before the body is placed: which seat's fit applies, eased toward what was last measured (into a fit quickly,
   out of it slowly). Gives how far up, forward and across (to its left) of the clip's place the body goes ({ up, fwd,
   side }, metres, for a body fully seated). */
function fitEase(c, dt) {
  if (!c.model) return NONE;
  const ch = chairUnder(c);
  let f = c.fit || null;
  if (ch) f = fitOn(c, ch);
  else if (!c.ch) f = c.seat && (c.w.sit > 0.01 || c.tw.sit > 0.5) ? fitOn(c, c.seat.key) : null; // (else: between chairs, as it was)
  c.fit = f;
  c.keep = f && ch ? f.keep : 0;
  c.scootCap = f && ch ? f.cap : undefined;
  if (!f) return NONE;
  const kin = 1 - Math.exp(-dt * 10),
    kout = 1 - Math.exp(-dt * 4);
  f.up = toward(f.up, f.upWant, kin, kout);
  f.fwd = toward(f.fwd, f.fwdWant, kin, kout);
  f.side = toward(f.side, f.sideWant, kin, kin);
  for (let i = 0; i < 2; i++) f.leg[i] = toward(f.leg[i], f.legWant[i], kin, kout);
  return f;
}
// the thigh bones go back to the clip's pose before the mixer runs again (it writes a bone only when the clip's value changes)
function unFit(c) {
  const r = c.fitRig;
  if (!r) return;
  for (let i = 0; i < 2; i++)
    if (r.on[i]) {
      r.upLeg[i].quaternion.copy(r.held[i]);
      r.on[i] = false;
    }
}
const axis = new T.Vector3(),
  lift = new T.Quaternion();
// After the clip posed the body: each leg lifted at the hip as far as its boot needs.
function fitPose(c) {
  const f = c.fit;
  if (c.fitRig === undefined && f) c.fitRig = rigFit(c);
  const r = c.fitRig;
  if (!r || !f) return;
  const yaw = c.root.rotation.y;
  for (let i = 0; i < 2; i++) {
    const a = f.leg[i] * c.w.sit,
      b = r.upLeg[i];
    if (!b || !(a > 1e-3)) continue;
    r.held[i].copy(b.quaternion);
    r.on[i] = true;
    turnWorld(b, lift.setFromAxisAngle(axis.set(Math.cos(yaw), 0, -Math.sin(yaw)), -a), 1); // about the line across them: the boot rises
  }
}

const step = (need, band) => (need > 0 ? need : need < -band ? need + band : 0),
  v = new T.Vector3();
/* Getting onto a seat or off it, each frame on the pose as it is about to be drawn: the body is lifted over the cushion
   its underside and boots are over, over the cushion's edge while they have yet to cross it (c.short: how far in front
   of their place on the seat they still are; chairs.js and perch.js move them), and over armrests its sides are wider
   than. Nothing is eased or kept: the lift is what this frame's pose needs, so it is a hop while the body moves and
   nothing once the fit below has it where it rests. */
function fitHop(c, now) {
  const f = c.fit,
    r = c.fitRig,
    p = c.w.sit;
  if (!r) return;
  const was = r.hop || 0;
  r.hop = 0;
  if (!f || !(p > 0.02)) return;
  const short = c.short || 0;
  // seated and nothing lifted last frame: from here on the fit below alone moves them, eased (a lift taken up again once
  // settled would be a jump: it is what one frame's pose needs, all at once)
  if (p > 0.999 && !short && !(was > 1e-4)) return;
  const u = c.ch,
    ch = chairUnder(c);
  if (ch ? f.key !== ch : u || !c.seat || f.key !== c.seat.key) return; // between chairs
  const pk = pocketOf(c, ch, now);
  if (!pk) return;
  const yaw = ch ? ch.ys + ch.turn : c.seat.yaw,
    ox = ch ? ch.p0.x - Math.sin(ch.ys) * ch.back : c.seat.x,
    oz = ch ? ch.p0.z - Math.cos(ch.ys) * ch.back : c.seat.z,
    fx = Math.sin(yaw),
    fz = Math.cos(yaw),
    deep = p < 0.9 ? 0.5 : DEEP, // (on the way down a point can be far under the cushion's top and still be in it)
    last = Math.min(1, short / 0.06); // the edge counts for less over the last of the way: there, only what is under them does
  c.model.updateWorldMatrix(true, true);
  const me = c.model.matrixWorld.elements,
    mx = (me[12] - ox) * fz - (me[14] - oz) * fx, // the body's middle, across
    most = UP[1] - f.up * p; // (an armrest too high to sit on is not climbed: fitSeat)
  let need = 0;
  for (let i = 0; i < r.n; i++) {
    const g = r.kind[i];
    if (!(g & (SEAT | LEG0 | LEG1 | SIDE))) continue;
    place(r, i, v);
    const y = v.y - G.floorY,
      dx = v.x - ox,
      dz = v.z - oz,
      fw = dx * fx + dz * fz,
      sd = dx * fz - dz * fx;
    if (g & SIDE) {
      // an armrest this side of the body is wider than, met where they will sit: over it before they are between the two
      const off = sd - mx,
        up = over(pk.wall[off > 0 ? 1 : 0], y, fw - short, Math.abs(off) + ROOM);
      if (up > need && up <= most) need = up;
    }
    if (!(g & (SEAT | LEG0 | LEG1))) continue;
    const here = near(pk.floor, fw, sd, 1) - y;
    if (here > need && here < deep) need = here;
    if (short > 0 && Math.abs(sd) < 0.3) {
      // the edge they have yet to cross, as high as the cushion rises there; a point that ends up in front of the edge
      // never crosses it (the less it counts the nearer the edge it ends up: no leg is lifted over an edge it only hangs by)
      const home = fw - short,
        over = (pk.rim - 6 * Math.max(0, home - pk.edge + 0.04) + HOP - y) * last;
      if (over > need) need = over;
    }
  }
  // up from standing over the first of the way down (and down to standing over the last of the way up)
  const t = clamp((p - 0.02) / 0.28, 0, 1);
  r.hop = Math.min(0.7, need) * t * t * (3 - 2 * t);
  c.model.position.y += r.hop;
  c.body.position.y += r.hop;
}
/* Last, on the pose as it is drawn: how it meets the seat, and what it needs so as not to. Each need is worked out from
   where the body is now, so it is the same whichever frame it is measured in: nothing overshoots. */
function fitSeat(c, now) {
  const f = c.fit,
    r = c.fitRig;
  if (!f || !r || !(c.w.sit > 0.15)) return;
  const u = c.ch,
    ch = chairUnder(c);
  if (ch ? f.key !== ch : u || !c.seat || f.key !== c.seat.key) return; // between chairs
  const rolling = !!u && u.phase === 'tuck',
    settled = c.w.sit > 0.9 && c.tw.sit > 0.5 && (!u || u.phase === 'sat' || rolling);
  const feel = (c.feel && c.feel.act) || null,
    hop = r.hop || 0, // lifted this frame (fitHop): the fit is for the body as it is without that
    short = c.short || 0; // and still this far in front of its place: the armrests are met there
  if (c.current !== r.act || feel !== r.feel) {
    [r.act, r.feel] = [c.current, feel]; // another clip, a feeling: the pose is changing
    r.brisk = now + 1500;
  }
  if (now < r.brisk) r.every = EVERY;
  if (!settled) return; // sitting down or getting up: fitHop alone
  if (!rolling ? now < r.last + r.every * (0.85 + 0.3 * r.jit) : r.tick++ % 2) return;
  r.last = now;
  const pk = pocketOf(c, ch, now);
  if (!pk) return;
  // the seat's frame: a swivel chair's as it stands now, any other seat's own
  const yaw = ch ? ch.ys + ch.turn : c.seat.yaw,
    ox = ch ? ch.p0.x - Math.sin(ch.ys) * ch.back : c.seat.x,
    oz = ch ? ch.p0.z - Math.cos(ch.ys) * ch.back : c.seat.z,
    fx = Math.sin(yaw),
    fz = Math.cos(yaw),
    rx = fz,
    rz = -fx;
  /* What is ahead: of where their own chair rests (it rolls back from a desk), or of a seat that stays where it is (they
     sit further back on it, as far as its backrest lets). Looked at once; a few times more while nothing is there (its
     stand-in may still be on its way). */
  const mine = ch && u && u.ch === ch,
    fixed = !ch;
  let desk = null,
    gx = 0,
    gz = 0;
  if (mine || fixed) {
    const at = mine ? ch : pk,
      ys = mine ? ch.ys : c.seat.yaw;
    if (!at.ahead || at.ahead.ys !== ys || now > at.ahead.blind) {
      const tries = at.ahead && at.ahead.ys === ys ? at.ahead.tries + 1 : 0,
        x0 = mine ? ch.p0.x : c.seat.x,
        z0 = mine ? ch.p0.z : c.seat.z,
        own = pk.under,
        skip = mine ? (o, i) => o.userData.shadowOf === ch.id && i === ch.i : own ? (o, i) => o === own.o && i === own.i : null,
        t = atRest(() => lookAhead(x0, z0, ys, pk.top, skip));
      at.ahead = { ys, t, x0, z0, tries, blind: tries >= 5 || t.a.some(x => x < FREE) ? Infinity : now + 2000 };
    }
    desk = at.ahead;
    gx = Math.sin(ys);
    gz = Math.cos(ys);
  }
  c.model.updateWorldMatrix(true, true);
  const me = c.model.matrixWorld.elements,
    mx = (me[12] - ox) * rx + (me[14] - oz) * rz, // the body's middle, across
    hip = [0, 0],
    legAt = [0, 0],
    legIn = [-Infinity, -Infinity];
  for (let i = 0; i < 2; i++) if (r.upLeg[i]) hip[i] = (r.upLeg[i].getWorldPosition(v).x - ox) * fx + (v.z - oz) * fz;
  const past = [-Infinity, -Infinity], // how far past its armrest each side is
    sides = r.sides;
  let seatIn = -Infinity,
    backIn = -Infinity,
    deskIn = -Infinity,
    armIn = -Infinity,
    ns = 0;
  for (let i = 0; i < r.n; i++) {
    const g = r.kind[i];
    place(r, i, v);
    const y = v.y - G.floorY,
      dx = v.x - ox,
      dz = v.z - oz,
      fw = dx * fx + dz * fz,
      sd = dx * rx + dz * rz;
    if (g & SIDE) {
      const off = sd - mx,
        k = off > 0 ? 1 : 0,
        o = Math.abs(off),
        w = o > 1e-3 ? near(pk.wall[k], y - hop, fw - short, -1, 2) : NaN; // (an armrest's pad is thinner than a coarse skin's triangles are tall)
      if (w === w) {
        const a = w - ROOM - (k ? mx : -mx);
        if (o - a > past[k]) past[k] = o - a;
      }
      if (o > 1e-3) {
        sides[ns++] = k; // (looked at again below, once it is known how far across the body is going)
        sides[ns++] = y - hop;
        sides[ns++] = fw - short;
        sides[ns++] = o + (k ? mx : -mx) + ROOM;
      }
    }
    if (g & (SEAT | LEG0 | LEG1)) {
      const d = near(pk.floor, fw, sd, 1) - y + hop;
      if (d < DEEP) {
        if (g & SEAT) seatIn = Math.max(seatIn, d);
        else {
          const k = g & LEG1 ? 1 : 0;
          if (d > legIn[k]) [legIn[k], legAt[k]] = [d, fw];
        }
      }
    }
    if (g & REAR) {
      const d = near(pk.back, y, sd, 1) - fw;
      if (d < DEEP + 0.1) backIn = Math.max(backIn, d);
    }
    if (desk && g & FRONT) {
      const ax = v.x - desk.x0,
        az = v.z - desk.z0,
        d = ahead(desk.t, y, ax * gz - az * gx, g & (LEG0 | LEG1));
      if (d < FREE) deskIn = Math.max(deskIn, ax * gx + az * gz - d);
    }
  }
  const sum = () => f.upWant + f.fwdWant + f.sideWant + f.legWant[0] + f.legWant[1] + f.keep,
    was = sum();
  /* Across: away from an armrest its side is past, as far as that side needs and the other has room for; between two it is
     past, to their middle. What counts is how far each side has been past its armrest lately, were the body at its full
     width where the clip has it: a side sways a centimetre as they type, and the body does not follow that to and fro. */
  const fade = clamp((now - (f.envAt || now)) / 1000, 0, 1) * 0.005, // what a remembered worst has faded by since the last look: 5 mm a second
    at = f.side * c.w.sit;
  f.envAt = now;
  for (let k = 0; k < 2; k++) {
    const e = past[k] - (k ? at : -at);
    f.env[k] = Math.max(e, Math.min(f.env[k] - fade, e + 0.015)); // (never far above what it is now: a pose on its way in)
  }
  const [e0, e1] = f.env, // the right side's, the left's
    mid = (e0 - e1) / 2,
    to = clamp(e0 > 0 || e1 > 0 ? (e1 <= 0 ? Math.min(e0, mid) : e0 <= 0 ? Math.max(-e1, mid) : mid) : 0, -ACROSS, ACROSS);
  // (a move back toward the middle waits for 4 mm of room, so a swaying side is not followed to and fro; a move further out,
  // away from an armrest, is made at once: a millimetre too few would leave the body to sit up on that armrest)
  if (Math.abs(to - f.sideWant) > 0.004 || (!to && f.sideWant) || (to * f.sideWant >= 0 && Math.abs(to) > Math.abs(f.sideWant)))
    f.sideWant = to;
  const x = f.sideWant - f.side;
  /* Up: onto the cushion, and where a side is still past its armrest once the body is as far across as it is going, over
     that armrest: a body wider than the seat is not drawn narrower to fit between its arms, it sits on them. An armrest
     too high for that (a sofa's end, the wings of a backrest) is left to the moves across and forward. */
  for (let q = 0; q < ns; q += 4) {
    const k = sides[q],
      up = over(pk.wall[k], sides[q + 1], sides[q + 2], sides[q + 3] + (k ? x : -x));
    if (up > armIn && f.up * c.w.sit + up <= UP[1]) armIn = up;
  }
  let rise = 0,
    on = 0;
  if (seatIn > -Infinity || armIn > -Infinity) {
    f.upWant = clamp(f.up + step(Math.max(seatIn + REST, armIn), BAND), UP[0], UP[1]);
    rise = f.upWant - f.up;
  }
  for (let i = 0; i < 2; i++)
    if (legIn[i] > -Infinity)
      f.legWant[i] = clamp(f.leg[i] + step(legIn[i] - rise + TOE, BAND) / Math.max(0.1, legAt[i] - hip[i]), 0, LEG);
  /* Along the seat: forward out of the backrest, and on a seat that cannot roll back, back out of a table ahead; where
     the two are closer together than the body is deep, in the middle of them. Back to the clip's place once there is a
     band of room to spare. */
  const b = backIn > -Infinity ? backIn + CLEAR : -1,
    t = fixed && desk && deskIn > -Infinity ? deskIn + DESK : -1;
  if (b > -1 || t > -1) {
    let m = b + t > 0 ? (b - t) / 2 : b > 0 ? b : t > 0 ? -t : 0;
    if (b + t > 0 && Math.abs(m) < 0.004) m = 0;
    if (b <= 0 && t <= 0) m = f.fwd > 0 ? Math.max(Math.min(0, b + BAND), -f.fwd) : Math.min(Math.max(0, -t - BAND), -f.fwd);
    f.fwdWant = clamp(f.fwd + m, fixed ? -RETREAT : 0, FWD);
    on = f.fwdWant - f.fwd;
  }
  if (mine && deskIn > -Infinity) {
    /* What the desk asks of the chair at rest, with nobody moved along the seat by typing (reach.js): the same wherever
       the chair has rolled to and however far they have moved. Once the fit is at rest and the chair square, it is the
       most it has asked lately that counts: a pose that sways brings skin level with a thin table top and away again,
       and the chair does not follow that to and fro. The chair is kept that far back; in again only square to the desk,
       and with room to spare. What room is left at the desk is how far forward typing may move them. */
    const raw = deskIn + on + DESK + ch.back - (c.scoot || 0) * c.w.type * c.w.sit,
      square = Math.abs(ch.turn) < 0.06 && !c.chairWant,
      calm = square && Math.abs(sum() - was) < 2e-4 && Math.abs(f.up - f.upWant) + Math.abs(f.fwd - f.fwdWant) < 0.002,
      need = (f.ask = calm ? Math.max(raw, f.ask - fade) : raw);
    if (need > f.keep) f.keep = Math.min(KEEP, need);
    else if (need < f.keep - 2 * BAND && square) f.keep = Math.max(0, need + 2 * BAND);
    const left = Math.max(0, f.keep - need);
    if (!(left >= f.cap)) f.cap = left;
    else if (left > f.cap + BAND) f.cap = left - BAND;
  }
  // nothing to change: the next look can wait longer
  const same = Math.abs(sum() - was) < 2e-4;
  r.every = same ? Math.min(SLOW, r.every * 2) : EVERY;
  f.seen = { seat: seatIn, leg: legIn, back: backIn, desk: deskIn, arm: armIn, past }; // for the tests
}

/* Does a body fit a seat? A seat may say how wide a body it takes between its arms (s.fits: half that, metres; the scene
   gives it per kind of furniture in stream.json, found by sitting each body on it: the widest that still sits on its
   cushion). A trunk wider than that would sit up on its arms like a ball on a cup, so that seat is not for them. */
function suits(c, s) {
  if (!(s.fits > 0) || !c.model) return true;
  if (c.fitRig === undefined) c.fitRig = rigFit(c);
  const r = c.fitRig;
  if (!r) return true;
  c.model.updateWorldMatrix(true, false);
  return r.half * Math.cbrt(Math.abs(c.model.matrixWorld.determinant())) <= s.fits; // (its half width, in metres)
}

export { fitEase, fitHop, fitPose, fitSeat, suits, unFit };
