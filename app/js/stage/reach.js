/* Hands on the keys, and nothing through the desk. A Minion's arms are short and its body is round: the typing clip alone
   leaves its hands in the air beside its belly. While typing, the body leans in over the desk, as far as its arms need,
   and each arm is bent (two-bone IK) so the wrist rests just before that person's keys (G.keys, from office.js), fingers
   on them, tapping in turn. Blended in by how much the person is typing, so sitting down and getting up stay smooth.

   Nothing may pass through anything: a few hundred points of the body's own skin (probes) are checked every frame against
   the desk top, the desk's front edge, the keyboard and the screen. The belly in the desk's edge moves the person back on
   the seat; the shoulders, arms or face into the desk or the screen lean them in less; a hand in the keys or the desk is
   lifted. A short Minion that cannot reach then types with its hands at the desk's edge instead of through it.

   Everyone types their own way (TYPING in team/life.js): how far apart the hands are, how fast and how hard the keys are
   struck, whether they hunch or bow their head, and whether both hands type in turn, in runs with pauses, one finger
   hunting for each key, or with the right hand on the mouse much of the time. */
import { G, T } from './core.js';
import { clamp } from '../lib/util.js';
import { TYPING } from '../team/life.js';

const LEAN = 0.1, // radians, over the spine bones: the least a typist leans in, and the most
  MAX_LEAN = 0.12, // typing is shown, not acted out: sitting up with a slight lean, never folded over the desk
  SPLIT = [0.1, 0.25, 0.65], // how the lean is shared by the spine bones, from the hips up
  SLAB = 0.03, // the desk top's thickness: below it is free room for the knees
  CLEAR = 0.01, // the gap kept between skin and furniture (the probes are a few centimetres apart)
  BAND = 0.03, // a limit is only relaxed once there is this much room, so it settles instead of see-sawing
  SCOOT = [-0.03, 0.09], // how far back (the room seating.js leaves before the backrest), and forward, one moves on the seat
  PROBES = { lower: 420, upper: 320, hand: 50, arm: 90 },
  EVERY = 3; // the furniture check runs every third frame per person, in turn (the limits it sets stay in between)
const UP = new T.Vector3(0, 1, 0);
const v1 = new T.Vector3(),
  v2 = new T.Vector3(),
  v3 = new T.Vector3(),
  q1 = new T.Quaternion(),
  q2 = new T.Quaternion(),
  qa = new T.Quaternion(),
  qLean = new T.Quaternion();

/* The skin points to check, chosen once per body from its rest pose (where every vertex is, in the model's own space): the
   front of the belly and hips (lower), the chest, shoulders, arms, neck and head (upper), and each hand with its
   fingers, one point per few centimetres of skin so the check costs the same however fine the mesh. Some points are
   marked for the belly check (contact): the trunk's skin below the goggles (whichever bone moves it: on the two-eyed
   body much of the belly goes with the neck and head), and the arm's skin away from the shoulder (its forearm is mostly
   on the upper arm's bone). */
function pickProbes(model) {
  const all = [],
    toModel = new T.Matrix4(),
    p = new T.Vector3();
  model.updateWorldMatrix(true, true);
  const inv = model.matrixWorld.clone().invert();
  model.traverse(o => {
    if (!o.isSkinnedMesh || !o.visible) return;
    const A = o.geometry.attributes.position,
      SI = o.geometry.attributes.skinIndex,
      SW = o.geometry.attributes.skinWeight;
    if (!SI || !SW) return;
    toModel.multiplyMatrices(inv, o.matrixWorld); // at rest a skinned vertex is where the mesh puts it
    for (let j = 0; j < A.count; j++) {
      let bi = 0,
        bw = -1;
      for (let q = 0; q < 4; q++) {
        const w = SW.getComponent(j, q);
        if (w > bw) [bw, bi] = [w, SI.getComponent(j, q)];
      }
      p.fromBufferAttribute(A, j).applyMatrix4(toModel);
      all.push({ o, j, bone: o.skeleton.bones[bi].name, at: p.clone() });
    }
  });
  // which way the body faces at rest: from the middle of the chest to the eyes and mouth
  const mid = (re, v) => {
    const a = all.filter(q => re.test(q.bone));
    return a.reduce((s, q) => s.add(q.at), v).divideScalar(Math.max(1, a.length));
  };
  const chest = mid(/(Spine1|Spine2)$/, new T.Vector3()),
    face = mid(/(eye|jaw|lid|tongue)/, new T.Vector3()),
    fwd = face.sub(chest).setY(0).normalize();
  const ahead = q => q.at.clone().sub(chest).dot(fwd);
  /* the goggles' rim, a little under the eyes; and the arm's skin from the middle of the upper arm on (the upper arm's
     own points' middle to the hand's), near that line: the arm, not the body skin the shoulder bone moves */
  const eyes = all.filter(q => /eye_?[LR]?$/.test(q.bone)).map(q => q.at.y),
    rim = eyes.length ? Math.min(...eyes) - (Math.max(...eyes) - Math.min(...eyes)) * 0.5 : Infinity;
  for (const s of ['Left', 'Right']) {
    const sh = mid(new RegExp(s + 'Arm$'), new T.Vector3()),
      wr = mid(new RegExp(s + 'Hand$'), new T.Vector3()),
      len = sh.distanceTo(wr),
      arm = new RegExp(s + '(Arm|ForeArm)$');
    v1.subVectors(wr, sh);
    for (const q of all) {
      if (!len || !arm.test(q.bone)) continue;
      const t = p.subVectors(q.at, sh).dot(v1) / (len * len);
      q.fore = t > 0 && p.addScaledVector(v1, -t).length() < len * 0.6;
    }
  }
  for (const q of all) q.trunk = /(Hips|Spine\d?|Neck|Head)$/.test(q.bone) && q.at.y < rim;
  const groups = { lower: [], upper: [], hand0: [], hand1: [], arm0: [], arm1: [] };
  for (const q of all) {
    const hand = /(Left|Right)Hand/.exec(q.bone),
      arm = /(Left|Right)(Shoulder|Arm|ForeArm)$/.exec(q.bone);
    if (hand) groups['hand' + (hand[1] === 'Right' ? 1 : 0)].push(q);
    else if (arm)
      groups['arm' + (arm[1] === 'Right' ? 1 : 0)].push(q); // the arms swing: all of them
    else if (/(Spine2|Neck|Head|eye|jaw|lid|tongue)/.test(q.bone)) ahead(q) > -0.05 && groups.upper.push(q);
    else if (/(Hips|Spine1?)$/.test(q.bone)) ahead(q) > 0 && groups.lower.push(q);
  }
  // one point per cell of a grid, the cells grown until there are few enough
  const thin = (a, cell, n) => {
    for (;;) {
      const seen = new Map();
      for (const q of a) {
        const key = Math.floor(q.at.x / cell) + ',' + Math.floor(q.at.y / cell) + ',' + Math.floor(q.at.z / cell);
        if (!seen.has(key)) seen.set(key, { o: q.o, j: q.j, trunk: q.trunk, fore: q.fore });
      }
      if (seen.size <= n) return [...seen.values()];
      cell *= 1.25;
    }
  };
  return {
    lower: thin(groups.lower, 0.02, PROBES.lower),
    upper: thin(groups.upper, 0.02, PROBES.upper),
    hand: [thin(groups.hand0, 0.012, PROBES.hand), thin(groups.hand1, 0.012, PROBES.hand)],
    arm: [thin(groups.arm0, 0.02, PROBES.arm), thin(groups.arm1, 0.02, PROBES.arm)],
  };
}

function rigReach(model) {
  const by = {};
  model.traverse(o => {
    if (!o.isBone) return;
    const m = /(Spine\d?|Neck|Head|(Left|Right)(Arm|ForeArm|Hand|HandMiddle1))$/.exec(o.name);
    if (m && !by[m[1]]) by[m[1]] = o;
  });
  const side = s =>
    by[s + 'Arm'] &&
    by[s + 'ForeArm'] &&
    by[s + 'Hand'] && [by[s + 'Arm'], by[s + 'ForeArm'], by[s + 'Hand'], by[s + 'HandMiddle1']];
  const L = side('Left'),
    R = side('Right');
  if (!L || !R) return null;
  const spine = ['Spine', 'Spine1', 'Spine2'].map(n => by[n]).filter(Boolean);
  const neck = ['Neck', 'Head'].map(n => by[n]).filter(Boolean); // turned by feelings.js (a nod, a slump)
  const touched = [...spine, ...neck, L[0], L[1], L[2], R[0], R[1], R[2]];
  if (!spine.length) return null;
  return {
    spine,
    neck,
    L,
    R,
    touched,
    saved: touched.map(() => new T.Quaternion()),
    held: false,
    len: null,
    probes: pickProbes(model),
    tick: 0,
  };
}
/* The mixer writes a bone only when the clip's value for it changes, so a turn made here would stay and pile up frame
   after frame: the bones go back to the clip's pose before the mixer runs again. */
function releaseKeys(c) {
  const rig = c.reach;
  if (!rig || !rig.held) return;
  rig.touched.forEach((b, i) => b.quaternion.copy(rig.saved[i]));
  rig.held = false;
}

// turns bone b by the world-space rotation q, about its own origin, mixed in by w
function turnWorld(b, q, w) {
  b.parent.getWorldQuaternion(q2);
  qa.copy(q2).invert().multiply(q).multiply(q2); // the same turn, in the parent's space
  if (w < 1) qa.slerp(q2.identity(), 1 - w);
  b.quaternion.premultiply(qa);
  b.updateWorldMatrix(false, true);
}
// turns bone b about its origin so the direction from it to the point `from` points at `to` instead
function aim(b, from, to, w) {
  const o = b.getWorldPosition(v3);
  const a = v1.subVectors(from, o).normalize(),
    t = v2.subVectors(to, o).normalize();
  turnWorld(b, q1.setFromUnitVectors(a, t), w);
}

const elbow = new T.Vector3(),
  target = new T.Vector3(),
  sh = new T.Vector3(),
  el = new T.Vector3(),
  ha = new T.Vector3(),
  dir = new T.Vector3(),
  pole = new T.Vector3();
// two-bone IK: shoulder (upper arm bone), elbow (forearm), wrist (hand) toward target, the elbow bending out and down
function reachArm([arm, fore, hand], tgt, out, w, wing = 0, tuck = 0, back = out) {
  arm.getWorldPosition(sh);
  fore.getWorldPosition(el);
  hand.getWorldPosition(ha);
  const a = sh.distanceTo(el),
    b = el.distanceTo(ha);
  dir.subVectors(tgt, sh);
  const d = Math.min(Math.max(dir.length(), Math.abs(a - b) + 1e-3), a + b - 1e-3);
  dir.normalize();
  target.copy(sh).addScaledVector(dir, d); // as near the keys as the arm goes
  const cosA = (a * a + d * d - b * b) / (2 * a * d),
    sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  // elbows out to the side and down; winged out round a belly the arm would go through, and back when they would hang
  // under the desk top past its edge
  pole
    .copy(out)
    .multiplyScalar(0.8 + wing * 1.6)
    .addScaledVector(UP, -1 + wing * 0.6)
    .addScaledVector(back, tuck * 0.8);
  pole.addScaledVector(dir, -pole.dot(dir)).normalize();
  elbow
    .copy(sh)
    .addScaledVector(dir, a * cosA)
    .addScaledVector(pole, a * sinA);
  aim(arm, el, elbow, w);
  fore.getWorldPosition(el);
  hand.getWorldPosition(ha);
  aim(fore, ha, target, w);
}

const front = new T.Vector3(),
  out = new T.Vector3(),
  back = new T.Vector3(),
  pivot = new T.Vector3(),
  arm0 = new T.Vector3(),
  sp = [new T.Vector3(), new T.Vector3()],
  aims = [new T.Vector3(), new T.Vector3()],
  p = new T.Vector3(),
  rel = new T.Vector3(),
  tip = new T.Vector3();
// where hand i (0 left, 1 right) goes: the wrist on the keyboard's front lip, the fingers on the keys; `spread`: each hand's
// distance from the keys' middle, as a share of their width (a Minion's arms are at its sides)
function wristSpot(k, i, v, spread = 0.42) {
  return v
    .copy(k.front)
    .addScaledVector(k.r, (i ? 1 : -1) * k.w * spread)
    .addScaledVector(k.f, -0.01)
    .addScaledVector(UP, 0.025);
}
// a number from 0 to 1 that stays the same for the same n (which key a pecking finger goes to next)
const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/* This frame's spot for hand i in person c's way of typing (TYPING), and how steeply its fingers point down. */
function typeSpot(c, k, st, i, t, v) {
  const ph = t * st.rate * Math.PI * 2 + c.seed * 5 + i * Math.PI;
  if (st.way === 'mouse' && i === 1 && c.mouseW > 0.01) {
    // on the mouse: the wrist just behind it, moving it a little now and then
    v.copy(k.mouse)
      .addScaledVector(k.f, -0.045 + 0.008 * Math.sin(t * 1.3 + c.seed))
      .addScaledVector(k.r, 0.012 * Math.sin(t * 0.9 + c.seed * 2))
      .addScaledVector(UP, 0.03);
    wristSpot(k, i, tip, st.spread).addScaledVector(UP, Math.max(0, Math.sin(ph)) * st.lift); // where it types
    v.lerp(tip, 1 - c.mouseW);
    return 0.34;
  }
  if (st.way === 'peck' && (i === 1 || st.hands === 2)) {
    // one finger: lifted while it moves to the next key, down on it at the end of each stroke
    const n = Math.floor(ph / (Math.PI * 2)),
      fr = ph / (Math.PI * 2) - n,
      key = j => [(hash(j * 2 + i + c.seed) - 0.5) * 0.7, 0.02 + hash(j * 3 + 7 + i) * 0.07],
      [x0, z0] = key(n - 1),
      [x1, z1] = key(n),
      m = Math.min(1, fr / 0.6),
      e = m * m * (3 - 2 * m);
    v.copy(k.front)
      .addScaledVector(k.r, (x0 + (x1 - x0) * e) * k.w + (i ? 1 : -1) * k.w * 0.08)
      .addScaledVector(k.f, z0 + (z1 - z0) * e - 0.03)
      .addScaledVector(UP, 0.03 + Math.sin(Math.PI * Math.min(1, fr / 0.85)) * st.lift);
    return 0.6;
  }
  if (st.way === 'peck') {
    // the hand not typing rests on the desk beside the keys
    wristSpot(k, i, v, st.spread * 1.35).addScaledVector(k.f, -0.02);
    return 0.2;
  }
  let up = Math.max(0, Math.sin(ph));
  if (st.way === 'heavy') up = Math.sqrt(up); // up high and long, down fast
  if (st.way === 'burst') up *= Math.min(1, Math.max(0, Math.sin(t * 2.1 + c.seed * 3) * 2 + 1.5)); // runs, then a pause
  if (st.way === 'mouse' && c.mouseW > 0.5) up *= 0.5; // the other hand alone, slower
  wristSpot(k, i, v, st.spread).addScaledVector(UP, up * st.lift);
  return 0.34;
}
/* The least lean that brings both wrists within reach (a short-armed Minion leans more), from the pose before leaning:
   the shoulders swing forward about the chest, where most of the bend is. */
function leanNeeded(rig, k, most) {
  rig.spine[rig.spine.length - 1].getWorldPosition(pivot);
  let need = most;
  for (let th = Math.min(LEAN, most); th <= most; th += 0.02) {
    let ok = true;
    for (let i = 0; i < 2 && ok; i++) {
      const s = arm0.subVectors(sp[i], pivot).applyAxisAngle(k.r, -th).add(pivot);
      ok = s.distanceTo(aims[i]) <= rig.len[i] * 0.97;
    }
    if (ok) {
      need = th;
      break;
    }
  }
  return need;
}

/* How the pose just made meets the furniture, in metres (negative: that much room left, positive: that much through):
   the belly against the desk's front edge, the upper body against the desk top and the screen, each hand against the
   desk top or the keys under it (an arm on the desk counts with its hand), and against the person's own belly: in each
   3 cm cell across and up, the trunk's front skin (the probes are on its front half) spans from its furthest point
   ahead back to its nearest (and the cells above and below, so a sparse probe still covers its patch of skin), and a
   forearm or hand within that span is in the belly; one beside the body is in the next cell across, not in it. */
const bodyFront = new Map(),
  bodyBack = new Map(),
  NEAR = [-1, 0, 1],
  cell = (side, y) => Math.round(side / 0.03) * 1000 + Math.round(y / 0.03);
function contact(rig, k) {
  let lower = -1,
    upper = -1;
  const hand = [-1, -1],
    elbow = [-1, -1],
    belly = [-1, -1],
    sc = k.glass;
  bodyFront.clear();
  bodyBack.clear();
  const body = trunk => {
    if (!trunk) return; // the belly and chest, not the face bowed over the keys
    const key = cell(rel.dot(k.r), p.y - k.top),
      a = rel.dot(k.f);
    for (const d of NEAR) {
      if (!(bodyFront.get(key + d) >= a)) bodyFront.set(key + d, a);
      if (!(bodyBack.get(key + d) <= a)) bodyBack.set(key + d, a);
    }
  };
  for (const { o, j, trunk } of rig.probes.lower) {
    o.getVertexPosition(j, p).applyMatrix4(o.matrixWorld);
    rel.subVectors(p, k.edge);
    body(trunk);
    if (p.y > k.top + CLEAR || p.y < k.top - SLAB) continue; // above the desk or under its top
    rel.subVectors(p, k.edge);
    if (Math.abs(rel.dot(k.r)) < 0.8) lower = Math.max(lower, rel.dot(k.f) + CLEAR); // past the edge
  }
  for (const { o, j, trunk } of rig.probes.upper) {
    o.getVertexPosition(j, p).applyMatrix4(o.matrixWorld);
    rel.subVectors(p, k.edge);
    body(trunk);
    const ahead = rel.dot(k.f),
      down = k.top + CLEAR - p.y;
    if (ahead > -CLEAR && Math.abs(rel.dot(k.r)) < 0.8 && p.y > k.top - SLAB) {
      // over the desk, or in its top: a round belly that meets the edge from the front is moved back (lower), a chest
      // or face coming down onto the top leans in less (upper); under the top is room, as for the belly below
      if (ahead + CLEAR < down) lower = Math.max(lower, ahead + CLEAR);
      else upper = Math.max(upper, down);
    }
    if (sc) {
      rel.subVectors(p, sc.o);
      const a = rel.dot(sc.ux),
        b = rel.dot(sc.uy);
      if (a > -0.03 && a < sc.lx + 0.03 && b > -0.03 && b < sc.ly + 0.03) upper = Math.max(upper, 0.03 - rel.dot(sc.n)); // 3 cm off the glass
    }
  }
  // an arm on the desk is lifted with its hand: the elbow and forearm stay over the top, not through the edge
  const inBelly = i => {
    const key = cell(rel.dot(k.r), p.y - k.top),
      a = rel.dot(k.f);
    if (bodyBack.get(key) < a) belly[i] = Math.max(belly[i], bodyFront.get(key) + CLEAR - a);
  };
  for (let i = 0; i < 2; i++)
    for (const { o, j, fore } of rig.probes.arm[i]) {
      // the arm itself; where it grows out of the body's side is the body's (lower, upper), and never in the belly
      if (!fore) continue;
      o.getVertexPosition(j, p).applyMatrix4(o.matrixWorld);
      rel.subVectors(p, k.edge);
      const ahead = rel.dot(k.f);
      if (Math.abs(rel.dot(k.r)) < 0.8 && p.y < k.top - SLAB)
        elbow[i] = Math.max(elbow[i], ahead + CLEAR); // under the top
      else if (ahead > -CLEAR && Math.abs(rel.dot(k.r)) < 0.8) hand[i] = Math.max(hand[i], k.top + CLEAR - p.y);
      inBelly(i);
    }
  for (let i = 0; i < 2; i++)
    for (const { o, j } of rig.probes.hand[i]) {
      o.getVertexPosition(j, p).applyMatrix4(o.matrixWorld);
      rel.subVectors(p, k.edge);
      inBelly(i);
      const ahead = rel.dot(k.f),
        side = rel.dot(k.r);
      if (ahead < -CLEAR || Math.abs(side) > 0.8) continue; // in front of the desk
      // over the keyboard the surface is its keys, 1 cm up; elsewhere the desk top
      const onKeys = ahead > 0.01 && ahead < 0.01 + k.set[1] && Math.abs(side) < k.set[0] / 2;
      hand[i] = Math.max(hand[i], k.top + (onKeys ? 0.011 : 0) + CLEAR - p.y);
    }
  return { lower, upper, hand, elbow, belly };
}

function reachKeys(c, now) {
  const k = G.keys[c.id],
    w = c.w.type * c.w.sit * (c.seatDeep ? 0 : 1);
  if (!k || w < 0.01) {
    c.lean = c.leanMax = undefined;
    c.scoot = 0;
    c.scootMax = SCOOT[1];
    c.lift = c.wing = c.tuck = null;
    return;
  }
  if (c.reach === undefined) {
    c.reach = rigReach(c.model);
    if (c.reach) c.reach.tick = Math.floor((c.seed || 0) * 97); // people check in turn, not all in one frame
  }
  const rig = c.reach;
  if (!rig) return;
  rig.touched.forEach((b, i) => rig.saved[i].copy(b.quaternion));
  rig.held = true;
  c.model.updateWorldMatrix(true, true);
  if (c.leanMax === undefined) c.leanMax = MAX_LEAN;
  if (c.scootMax === undefined) c.scootMax = SCOOT[1];
  if (!c.lift) c.lift = [0, 0];
  if (!c.wing) c.wing = [0, 0];
  if (!c.tuck) c.tuck = [0, 0];
  const st = TYPING[c.id] || TYPING.You,
    t = now / 1000;
  [rig.L, rig.R].forEach(([arm, fore, hand], i) => {
    arm.getWorldPosition(sp[i]);
    if (!rig.len) rig.len = [0, 0];
    if (!rig.len[i]) rig.len[i] = sp[i].distanceTo(fore.getWorldPosition(v1)) + v1.distanceTo(hand.getWorldPosition(v2));
    wristSpot(k, i, aims[i], st.spread);
  });

  // lean in over the desk, about the person's right, as far as the arms need and the desk and screen allow; eased
  const need = Math.min(c.leanMax, leanNeeded(rig, k, c.leanMax) + st.hunch), // and a hunch of their own
    dt = c.leanAt ? clamp((now - c.leanAt) / 1000, 0, 0.1) : 0; // never back in time: a negative step would blow the easing up
  c.leanAt = now;
  const ease = 1 - Math.exp(-dt * 3);
  c.lean = c.lean === undefined ? need : Math.min(c.leanMax, c.lean + (need - c.lean) * ease);
  // the mouse, for those who reach for it: a spell on it, a spell on the keys
  const onMouse = st.way === 'mouse' && k.mouse && Math.sin(t * 0.42 + c.seed * 4) > 0.15 ? 1 : 0;
  c.mouseW = (c.mouseW || 0) + (onMouse - (c.mouseW || 0)) * ease;
  // still short at that lean (a small Minion): it moves forward on its seat, as far as its belly allows (gltf-characters.js)
  let short = 0;
  for (let i = 0; i < 2; i++) {
    const s = arm0.subVectors(sp[i], pivot).applyAxisAngle(k.r, -need).add(pivot);
    short = Math.max(short, s.distanceTo(aims[i]) - rig.len[i] * 0.97);
  }
  const s0 = c.scoot || 0;
  c.scoot = Math.min(c.scootMax, s0 + (Math.min(SCOOT[1], Math.max(0, s0 + short)) - s0) * ease);
  // bent mostly at the chest, so the belly (level with the desk top) stays back from the edge while the shoulders come in
  rig.spine.forEach((s, i) => turnWorld(s, qLean.setFromAxisAngle(k.r, -c.lean * SPLIT[SPLIT.length - rig.spine.length + i]), w));
  if (st.head) rig.neck.forEach(b => turnWorld(b, qLean.setFromAxisAngle(k.r, -st.head / rig.neck.length), w)); // eyes on the keys
  for (const [i, arm] of [rig.L, rig.R].entries()) {
    const down = typeSpot(c, k, st, i, t, front);
    front.addScaledVector(UP, c.lift[i]);
    // a belly in the way of a short arm: the hand goes out to the keys straight ahead of its shoulder, not round to the
    // middle of the keyboard through the body
    arm[0].getWorldPosition(sh);
    const wide = rel.subVectors(sh, front).dot(k.r) * c.wing[i];
    if (i ? wide > 0 : wide < 0) front.addScaledVector(k.r, wide);
    // out of reach: the hand stops short at the same height (on the desk's edge or just before it), not lower
    arm[0].getWorldPosition(sh);
    const R = rig.len[i] * 0.97,
      dy = front.y - sh.y;
    if (front.distanceTo(sh) > R && Math.abs(dy) < R) {
      dir
        .subVectors(front, sh)
        .setY(0)
        .setLength(Math.sqrt(R * R - dy * dy));
      front.set(sh.x + dir.x, front.y, sh.z + dir.z);
    }
    reachArm(arm, front, out.copy(k.r).multiplyScalar(i ? 1 : -1), w, c.wing[i], c.tuck[i], back.copy(k.f).negate());
    // the hand flat over the keys, the fingers forward and a little down, not straight down into the desk
    if (arm[3]) {
      arm[2].getWorldPosition(ha);
      arm[3].getWorldPosition(el);
      aim(arm[2], el, tip.copy(ha).addScaledVector(k.f, 0.94).addScaledVector(UP, -down), w);
    }
  }
  /* what this pose runs into sets the limits for the next frame, at once when something goes through and slowly back
     once there is room: the seat's limit for the belly, the lean's for the shoulders and face, the lift for each hand */
  if (rig.tick++ % EVERY) return;
  const hit = contact(rig, k),
    W = Math.max(w, 0.05),
    since = c.checkAt ? clamp((now - c.checkAt) / 1000, 0, 0.3) : 0;
  c.checkAt = now;
  if (hit.lower > 0) {
    // back on the seat as far as the backrest lets, then lean in less (the belly swings forward with the spine)
    const s = c.scoot - hit.lower / W;
    c.scootMax = Math.max(SCOOT[0], s);
    if (s < SCOOT[0]) c.leanMax = Math.max(0, Math.min(c.leanMax, c.lean - Math.min(0.1, (SCOOT[0] - s) / 0.12) - 0.01));
    c.scoot = Math.min(c.scoot, c.scootMax);
  } else if (hit.lower < -BAND) c.scootMax = Math.min(SCOOT[1], c.scootMax + 0.03 * since);
  // about 0.3 m from the pivot to the shoulders; a step at most 0.1 rad a frame, so a deep hit is not overdone
  if (hit.upper > 0) c.leanMax = Math.max(0, Math.min(c.leanMax, c.lean - Math.min(0.1, hit.upper / 0.3) - 0.01));
  else if (hit.upper < -BAND && hit.lower < -0.005) c.leanMax = Math.min(MAX_LEAN, c.leanMax + 0.1 * since);
  for (let i = 0; i < 2; i++) {
    if (hit.hand[i] > 0) c.lift[i] = Math.min(0.12, c.lift[i] + hit.hand[i] / W);
    else if (hit.hand[i] < -0.015) c.lift[i] = Math.max(0, c.lift[i] - 0.02 * since);
    // a forearm through the belly takes the elbow out round it; an elbow hanging under the top past the edge (the
    // forearm would cross the desk to the keys) swings back
    if (hit.belly[i] > 0) c.wing[i] = Math.min(1, c.wing[i] + Math.min(0.25, hit.belly[i] / 0.06));
    else if (hit.belly[i] < -BAND) c.wing[i] = Math.max(0, c.wing[i] - 0.3 * since);
    if (hit.elbow[i] > 0) c.tuck[i] = Math.min(1, c.tuck[i] + Math.min(0.25, hit.elbow[i] / 0.08));
    else if (hit.elbow[i] < -BAND) c.tuck[i] = Math.max(0, c.tuck[i] - 0.3 * since);
  }
  c.contact = hit; // for the tests
}

/* The bones this file and feelings.js turn, kept as the clip left them this frame so they go back before the next
   (releaseKeys); null for a model without them. */
function holdPose(c) {
  if (!c.model) return null;
  if (c.reach === undefined) {
    c.reach = rigReach(c.model);
    if (c.reach) c.reach.tick = Math.floor((c.seed || 0) * 97);
  }
  const rig = c.reach;
  if (rig && !rig.held) {
    rig.touched.forEach((b, k) => rig.saved[k].copy(b.quaternion));
    rig.held = true;
    c.model.updateWorldMatrix(true, true);
  }
  return rig;
}
/* A hand on something (a chair's armrest or back, chairs.js): arm i (0 left, 1 right) bent to put the wrist at `at`,
   reaching toward it when it is further than the arm, mixed in by w. Like typing, it lasts one frame: the bones go back
   to the clip's pose before the next. Called after reachKeys. */
function handTo(c, i, at, w) {
  if (!(w > 0.01)) return;
  const rig = holdPose(c);
  if (!rig) return;
  const yaw = c.root.rotation.y;
  out.set(-Math.cos(yaw), 0, Math.sin(yaw)).multiplyScalar(i ? 1 : -1); // that hand's side
  reachArm(i ? rig.R : rig.L, at, out, Math.min(1, w));
}

export { handTo, holdPose, reachKeys, releaseKeys, turnWorld };
