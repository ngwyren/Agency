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
                armrests closer than its hips and drawn a little narrower between them (a token, never under SQUEEZE:
                past that an armrest still touches a wide body), and the chair kept rolled back from a desk its belly
                or boots would be in (keep: chairs.js rolls it; scootCap: how far forward typing may then move it).
                On a seat that cannot roll, the body moves back from a table instead, as far as the backrest lets.
   Each eases to what was measured, and is only undone once there is a band more room than it needs, so a breath or a
   keystroke moves nothing. What a person needed on a seat is kept for the next time they take it. */
import { atRest, chairUnder } from './chairs.js';
import { G, T, world } from './core.js';
import { castRay } from './rays.js';
import { turnWorld } from './reach.js';
import { rc, realMesh } from './seating.js';
import { clamp } from '../lib/util.js';

const SQUEEZE = 0.85, // the narrowest a body is drawn, as a share of its width: a token, never a visible pinch
  ROOM = 0.02, // metres kept between skin and armrest as the rays find it (a stand-in's reads up to 2 cm wider than is drawn)
  ACROSS = 0.04, // how far the body may be moved across the seat, to the middle of its armrests
  REST = 0.006, // between skin and cushion (the stand-ins the rays meet are within a centimetre of what is drawn)
  CLEAR = 0.01, // between the back and the backrest
  DESK = 0.025, // between the belly and the desk: more than typing keeps (reach.js), which then seldom has to move anyone back
  BAND = 0.012, // a fit is undone only once there is this much more room than it needs: it settles instead of see-sawing
  DEEP = 0.14, // a point further in than this is past the seat (under it, behind it), not in it
  UP = [-0.06, 0.12], // how far the body may be lowered and raised, metres
  FWD = 0.16, // and moved forward on the seat
  RETREAT = 0.05, // or back, on a seat that cannot roll back from a table
  LEG = 0.6, // radians a leg may be lifted at the hip
  TUCK = 0.065, // metres a shoulder may be drawn in toward the body, where an armrest is closer than the squeeze allows for
  KEEP = 0.22, // metres a chair may stay rolled back from its desk
  EVERY = 120, // milliseconds between two looks at someone settled: when the pose changes (another clip, a feeling)
  SLOW = 480; // and once nothing has needed changing for a while
// the measures of a seat, as tables: [first, step, count] along each of their two sides (metres; heights from the cushion's top)
const FLOOR = [-0.2, 0.025, 33, -0.35, 0.05, 15], // the cushion's top: forward of the seat's point, across
  BACK = [0.05, 0.04, 22, -0.3, 0.05, 13], // the backrest's face: height, across
  WALL = [0.08, 0.025, 14, -0.2, 0.05, 13], // an armrest's inner face: height, forward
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
/* What is ahead at height u, v across: between two heights the further of the two (skin level with a desk top's upper or
   lower face is not in its edge), across the nearer column. */
function ahead(t, u, v) {
  const i = Math.floor((u - t.u0) / t.du),
    j = Math.round((v - t.v0) / t.dv);
  if (i < 0 || i + 1 >= t.nu || j < 0 || j >= t.nv) return FREE;
  return Math.max(t.a[i * t.nv + j], t.a[(i + 1) * t.nv + j]);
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
  return { top, floor, back, wall, under: h ? { o: h.object, i: h.instanceId } : null };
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
   (closer on the boots, which are small): the hips and thighs (they rest on the cushion), each leg and boot, the back of
   the trunk and head (the backrest), the trunk's sides where the arms grow out (the armrests), and the trunk's front with
   the legs (the desk). Of the skin in each few centimetres the point kept is the one furthest out the way that kind is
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
    arm = [null, null], // the bones the arms grow from, and the skin of the sides round them: the right side's, the left's
    toModel = new T.Matrix4(),
    p = new T.Vector3();
  model.updateWorldMatrix(true, true);
  const inv = model.matrixWorld.clone().invert();
  model.traverse(o => {
    if (o.isBone) {
      const m = /(Left|Right)(UpLeg|Shoulder)$/.exec(o.name),
        leg = m && m[2] === 'UpLeg',
        of = m && (leg ? upLeg : arm),
        k = m && (m[1] === 'Right') === leg ? 1 : 0; // legs: the right one second; arms by side, as armrests are (the left: 1)
      if (of && !of[k]) of[k] = o;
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
    if (q.a > -0.02 && q.h < 0.4) q.g |= FRONT;
    if (q.h < 0.32 && q.s > 0.6 * half) q.g |= SIDE; // only its outer parts can come near an armrest
    if (q.g & SEAT) keep(q, 0.025, SEAT, -q.h);
    if (q.g & REAR) keep(q, 0.04, REAR, -q.a);
    if (q.g & FRONT) keep(q, 0.04, FRONT, q.a);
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
    base: model.scale.x,
    s: 1, // how narrow it is drawn now, and should be
    sWant: 1,
    n,
    kind,
    bones,
    share,
    spot,
    upLeg,
    held: [new T.Quaternion(), new T.Quaternion()], // each thigh bone as the clip left it this frame
    on: [false, false],
    arm,
    armHeld: [new T.Vector3(), new T.Vector3()], // each shoulder bone's place as the clip left it
    armOn: [false, false],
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
  if (!f)
    m.set(
      key,
      (f = {
        key,
        up: 0,
        upWant: 0,
        fwd: 0,
        fwdWant: 0,
        side: 0,
        sideWant: 0,
        leg: [0, 0],
        legWant: [0, 0],
        tuck: [0, 0],
        tuckWant: [0, 0],
        env: [-Infinity, -Infinity], // how far past its armrest each side has been lately
        ask: -Infinity, // the most the desk ahead has asked their chair to keep back by lately
        keep: 0,
      }),
    );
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
  const r = c.fitRig;
  if (r) {
    if (!f || !(c.w.sit > 0.15)) r.sWant = 1;
    if (r.s !== r.sWant) {
      r.s += (r.sWant - r.s) * (1 - Math.exp(-dt * (r.sWant < r.s ? 12 : 5)));
      if (Math.abs(r.sWant - r.s) < 1e-3) r.s = r.sWant;
    }
  }
  if (!f) return NONE;
  const kin = 1 - Math.exp(-dt * 10),
    kout = 1 - Math.exp(-dt * 4);
  f.up = toward(f.up, f.upWant, kin, kout);
  f.fwd = toward(f.fwd, f.fwdWant, kin, kout);
  f.side = toward(f.side, f.sideWant, kin, kin);
  for (let i = 0; i < 2; i++) {
    f.leg[i] = toward(f.leg[i], f.legWant[i], kin, kout);
    f.tuck[i] = toward(f.tuck[i], f.tuckWant[i], kin, kout);
  }
  return f;
}
// the thigh bones go back to the clip's pose before the mixer runs again (it writes a bone only when the clip's value changes)
function unFit(c) {
  const r = c.fitRig;
  if (!r) return;
  for (let i = 0; i < 2; i++) {
    if (r.on[i]) {
      r.upLeg[i].quaternion.copy(r.held[i]);
      r.on[i] = false;
    }
    if (r.armOn[i]) {
      r.arm[i].position.copy(r.armHeld[i]);
      r.armOn[i] = false;
    }
  }
}
const axis = new T.Vector3(),
  lift = new T.Quaternion(),
  toBone = new T.Matrix3(),
  wm = new T.Matrix4();
/* After the clip posed the body: drawn as narrow as the armrests ask, each leg lifted at the hip as far as its boot needs,
   each shoulder drawn in toward the body as far as the armrest on its side still needs. */
function fitPose(c) {
  const f = c.fit;
  if (c.fitRig === undefined && f) c.fitRig = rigFit(c);
  const r = c.fitRig;
  if (!r) return;
  r.model.scale.x = r.base * r.s;
  if (!f) return;
  const yaw = c.root.rotation.y;
  for (let i = 0; i < 2; i++) {
    const a = f.leg[i] * c.w.sit,
      b = r.upLeg[i];
    if (!b || !(a > 1e-3)) continue;
    r.held[i].copy(b.quaternion);
    r.on[i] = true;
    turnWorld(b, lift.setFromAxisAngle(axis.set(Math.cos(yaw), 0, -Math.sin(yaw)), -a), 1); // about the line across them: the boot rises
  }
  for (let i = 0; i < 2; i++) {
    const t = f.tuck[i] * c.w.sit,
      b = r.arm[i];
    if (!b || !(t > 1e-4)) continue;
    r.armHeld[i].copy(b.position);
    r.armOn[i] = true;
    b.parent.updateWorldMatrix(true, false);
    toBone.setFromMatrix4(wm.copy(b.parent.matrixWorld).invert()); // metres across the room, as the bone's parent has them
    b.position.add(
      axis
        .set(Math.cos(yaw), 0, -Math.sin(yaw))
        .multiplyScalar(i ? -t : t)
        .applyMatrix3(toBone),
    );
  }
}

const step = (need, band) => (need > 0 ? need : need < -band ? need + band : 0),
  v = new T.Vector3();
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
  const feel = (c.feel && c.feel.act) || null;
  if (c.current !== r.act || feel !== r.feel) {
    [r.act, r.feel] = [c.current, feel]; // another clip, a feeling: the pose is changing
    r.brisk = now + 1500;
  }
  if (now < r.brisk) r.every = EVERY;
  if (settled && !rolling ? now < r.last + r.every * (0.85 + 0.3 * r.jit) : r.tick++ % 2) return;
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
  const mine = settled && ch && u && u.ch === ch,
    fixed = settled && !ch;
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
    mx = (me[12] - ox) * rx + (me[14] - oz) * rz, // the body's middle, across: it is drawn narrower about it
    hip = [0, 0],
    legAt = [0, 0],
    legIn = [-Infinity, -Infinity];
  for (let i = 0; i < 2; i++) if (r.upLeg[i]) hip[i] = (r.upLeg[i].getWorldPosition(v).x - ox) * fx + (v.z - oz) * fz;
  // each side's tightest point: the share of its width the body may keep there, the room from its middle, its reach
  const tight = [Infinity, Infinity],
    room = [0, 0],
    wide = [0, 0],
    past = [-Infinity, -Infinity]; // and how far past its armrest each side is, at its full width
  let seatIn = -Infinity,
    backIn = -Infinity,
    deskIn = -Infinity;
  for (let i = 0; i < r.n; i++) {
    const g = r.kind[i];
    if (!settled && !(g & SIDE)) continue; // sitting down or getting up: only the squeeze follows
    place(r, i, v);
    const y = v.y - G.floorY,
      dx = v.x - ox,
      dz = v.z - oz,
      fw = dx * fx + dz * fz,
      sd = dx * rx + dz * rz;
    if (g & SIDE) {
      const off = (sd - mx) / r.s, // as wide as it is, not as it is drawn
        k = off > 0 ? 1 : 0,
        o = Math.abs(off),
        w = o > 1e-3 ? near(pk.wall[k], y, fw, -1, 1) : NaN; // (an armrest's pad is thinner than a coarse skin's triangles are tall)
      if (w === w) {
        const a = w - ROOM - (k ? mx : -mx);
        if (a / o < tight[k]) [tight[k], room[k], wide[k]] = [a / o, a, o];
        if (o - a > past[k]) past[k] = o - a;
      }
    }
    if (!settled) continue;
    if (g & (SEAT | LEG0 | LEG1)) {
      const d = near(pk.floor, fw, sd, 1) - y;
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
        d = ahead(desk.t, y, ax * gz - az * gx);
      if (d < FREE) deskIn = Math.max(deskIn, ax * gx + az * gz - d);
    }
  }
  const sum = () =>
      r.sWant + f.upWant + f.fwdWant + f.sideWant + f.legWant[0] + f.legWant[1] + f.tuckWant[0] + f.tuckWant[1] + f.keep,
    was = sum();
  /* Across: away from an armrest its side is past, as far as that side needs and the other has room for; between two it is
     past, to their middle. What counts is how far each side has been past its armrest lately, were the body at its full
     width where the clip has it: a side sways a centimetre as they type, and the body does not follow that to and fro. */
  let x = 0,
    fade = 0; // what a remembered worst has faded by since the last look: 5 mm a second
  if (settled) {
    fade = clamp((now - (f.envAt || now)) / 1000, 0, 1) * 0.005;
    const at = f.side * c.w.sit;
    f.envAt = now;
    for (let k = 0; k < 2; k++) {
      const e = past[k] - (k ? at : -at);
      f.env[k] = Math.max(e, Math.min(f.env[k] - fade, e + 0.015)); // (never far above what it is now: a pose on its way in)
    }
    const [e0, e1] = f.env, // the right side's, the left's
      mid = (e0 - e1) / 2,
      to = clamp(e0 > 0 || e1 > 0 ? (e1 <= 0 ? Math.min(e0, mid) : e0 <= 0 ? Math.max(-e1, mid) : mid) : 0, -ACROSS, ACROSS);
    if (Math.abs(to - f.sideWant) > 0.004 || (!to && f.sideWant)) f.sideWant = to;
    x = f.sideWant - f.side;
  }
  r.sWant = clamp(Math.min(1, wide[1] ? (room[1] - x) / wide[1] : 1, wide[0] ? (room[0] + x) / wide[0] : 1), SQUEEZE, 1);
  if (!settled) return;
  // what that still leaves a side short of (a body wider than the seat, past the squeeze): its shoulder is drawn in
  for (let k = 0; k < 2; k++)
    f.tuckWant[k] = wide[k] ? clamp(f.tuck[k] + step(wide[k] * r.sWant - (k ? room[1] - x : room[0] + x), BAND), 0, TUCK) : 0;
  let rise = 0,
    on = 0;
  if (seatIn > -Infinity) {
    f.upWant = clamp(f.up + step(seatIn + REST, BAND), UP[0], UP[1]);
    rise = f.upWant - f.up;
  }
  for (let i = 0; i < 2; i++)
    if (legIn[i] > -Infinity)
      f.legWant[i] = clamp(f.leg[i] + step(legIn[i] - rise + REST, BAND) / Math.max(0.1, legAt[i] - hip[i]), 0, LEG);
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
      calm =
        square &&
        Math.abs(sum() - was) < 2e-4 &&
        Math.abs(f.up - f.upWant) + Math.abs(f.fwd - f.fwdWant) + Math.abs(r.s - r.sWant) < 0.002,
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
  f.seen = { seat: seatIn, leg: legIn, back: backIn, desk: deskIn, s: Math.min(tight[0], tight[1]), past }; // for the tests
}

export { fitEase, fitPose, fitSeat, unFit };
