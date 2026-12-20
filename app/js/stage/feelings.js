/* Feelings that show in the whole body, now and then, on top of the face (face.js). How often: the rule MECH.feel (0: never).
   - tired (low energy), hands off the keys: a slump; now and then a stretch, arms up, with a yawn;
   - worn out (very low energy) at the desk: dozing off. The head sinks, a "z z", then a start awake that jolts the chair;
     the nap gives a little energy back;
   - a failed step, or stress near the top, at the desk: fists on the desk twice. What stands on it hops, the chair is shoved
     back, steam rises off the head. Standing: a stamp of the feet;
   - stressed, hands off the keys: a sigh and a shake of the head;
   - a step handed in at the desk: a spin on the swivel chair, if nobody and nothing is in the way;
   - nothing to do at the desk: a fidget on the swivel chair.
   Each has its own wait before it comes again, and experience (team/growth.js) makes the bad days rarer: the experienced
   tire and lose their temper less. feelTick runs once the person's targets are set (movement.js); feelPose once the body is
   posed (gltf-characters.js). A chair is moved through c.chairWant, which chairs.js follows. */
import { REDUCE, clamp } from '../lib/util.js';
import { roomToSpin } from './chairs.js';
import { clock } from './clock.js';
import { G, T, api } from './core.js';
import { MECH } from './mechanics.js';
import { puff } from './particles.js';
import { handTo, holdPose, turnWorld } from './reach.js';
import { S, working } from '../state.js';
import { skillOf } from '../team/growth.js';
import { FEEL_LINES } from '../team/life.js';

const TAU = Math.PI * 2;
const pick = a => a[Math.floor(Math.random() * a.length)];
const between = (a, b) => a + Math.random() * (b - a);
const ease = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
// 0 → 1 over [a, b], 1 → 0 over [c, d]
const env = (t, a, b, c, d) => Math.min(ease((t - a) / (b - a)), 1 - ease((t - c) / (d - c)));
// a sharp hit at t0 that dies away (a shove, a jolt)
const kick = (t, t0, len = 0.45) => (t < t0 ? 0 : (1 - Math.exp(-(t - t0) / 0.05)) * Math.exp(-(t - t0) / len));

/* What each feeling needs and how rare it is. chance: per check (a check a second while it could happen), before the rule
   and experience; wait: seconds before it may come again (divided by the rule). */
const KINDS = {
  stretch: { chance: 0.02, wait: [140, 240], secs: 3.4 },
  doze: { chance: 0.03, wait: [300, 520], secs: 0, bad: true }, // its length: the nods it takes
  angry: { chance: 0.55, wait: [200, 320], secs: 2.6, bad: true }, // chance: on a failed step; near the top of stress, a 50th of it
  stomp: { chance: 0.55, wait: [200, 320], secs: 1.9, bad: true },
  sigh: { chance: 0.03, wait: [80, 150], secs: 2.4, bad: true },
  spin: { chance: 0.4, wait: [150, 260], secs: 1.9 },
  fidget: { chance: 0.02, wait: [70, 140], secs: 3.6 },
};

const skill = c => skillOf(S.growth && S.growth[c.id]);
function feelOf(c) {
  if (!c.feel) c.feel = { act: null, wait: {}, checkAt: 0, st: c.st, slump: 0, mood: null, moodUntil: 0 };
  return c.feel;
}
const seatedAtDesk = c => c.spot === 'desk' && !c.path && c.w.sit > 0.9 && c.tw.sit > 0.5;
const onSwivel = c => !!(c.ch && c.ch.phase === 'sat');
const handsFree = c => c.w.type < 0.15 && c.tw.type < 0.5;
const quiet = (c, fnow) => fnow >= c.talkUntil && c.w.cheer < 0.05 && !c.talkTo; // on the speech clock (api.say)
function may(c, f, name, now, chance) {
  if ((f.wait[name] || 0) > now) return false;
  const K = KINDS[name],
    rule = MECH.feel ?? 1,
    calm = K.bad ? 1 - 0.6 * skill(c) : 1; // experience: fewer bad moments
  return Math.random() < (chance ?? K.chance) * rule * calm;
}
function begin(c, f, name, now, data = {}) {
  const K = KINDS[name],
    rule = Math.max(0.25, MECH.feel ?? 1);
  f.act = { name, t0: now, secs: K.secs, ...data };
  f.wait[name] = now + (between(...K.wait) * 1000) / rule;
  // a little wait before any other big moment too, so feelings do not pile up
  for (const k in KINDS) f.wait[k] = Math.max(f.wait[k] || 0, now + 25000 / rule);
  return f.act;
}
function end(c, f) {
  f.act = null;
  c.chairWant = null;
}

/* After movement.js set what the body should do: start a feeling now and then, run the one under way, and keep the hands
   off the keys while it needs them. */
function feelTick(c, dt, now) {
  const f = feelOf(c),
    fnow = Math.max(now, clock()), // the clock the face and speech run on
    n = c.needs,
    rule = MECH.feel ?? 1;
  const was = f.st;
  f.st = c.st;
  if (f.act && (c.path || !rule || REDUCE)) end(c, f); // called away (or the rule switched off): it stops at once
  if (f.mood && fnow > f.moodUntil) f.mood = null;
  c.feelMood = f.act && f.act.mood ? f.act.mood : f.mood;
  // the slump of someone tired: a posture, not a moment, so always
  const tired = n && seatedAtDesk(c) && handsFree(c) ? clamp((0.32 - n.energy) / 0.2, 0, 1) : 0;
  f.slump += (tired - f.slump) * (1 - Math.exp(-dt * 1.5));
  if (!rule || REDUCE || !n) return;

  if (!f.act) {
    const desk = seatedAtDesk(c),
      free = desk && handsFree(c) && quiet(c, fnow),
      swivel = desk && onSwivel(c);
    // what just happened: a failed step, a step handed in
    if (was !== c.st && c.st === 'error' && !c.path && quiet(c, fnow)) {
      if (desk && may(c, f, 'angry', now)) startAngry(c, f, now);
      else if (!desk && c.w.sit < 0.1 && may(c, f, 'stomp', now)) startStomp(c, f, now);
    } else if (was !== c.st && c.st === 'done' && swivel && quiet(c, fnow) && may(c, f, 'spin', now)) {
      const back = roomToSpin(c);
      if (back) begin(c, f, 'spin', now, { back, dir: Math.random() < 0.5 ? -1 : 1, mood: 'happy' });
    } else if (now >= f.checkAt) {
      f.checkAt = now + 1000;
      if (desk && n.energy < 0.14 && quiet(c, fnow) && may(c, f, 'doze', now)) startDoze(c, f, now);
      else if (desk && n.stress > 0.9 && working(c.st) && quiet(c, fnow) && may(c, f, 'angry', now, KINDS.angry.chance / 50))
        startAngry(c, f, now);
      else if (free && n.energy < 0.45 && may(c, f, 'stretch', now)) {
        begin(c, f, 'stretch', now, { mood: 'tired' });
        c.face && (c.face.yawn = fnow + 500);
      } else if (free && n.stress > 0.6 && may(c, f, 'sigh', now)) {
        begin(c, f, 'sigh', now, { mood: 'stressed' });
        api.say(c.id, pick(FEEL_LINES.sigh), 'say', 1500);
      } else if (free && swivel && !working(c.st) && !c.deskWork && may(c, f, 'fidget', now))
        begin(c, f, 'fidget', now, { dir: Math.random() < 0.5 ? -1 : 1 });
    }
  }
  const a = f.act;
  if (!a) return;
  const t = (now - a.t0) / 1000;
  if (a.name === 'doze') return dozeTick(c, f, a, t, now, fnow);
  if (t >= a.secs) {
    if (a.after) [f.mood, f.moodUntil] = [a.after, fnow + 3500];
    return end(c, f);
  }
  const ch = c.ch && c.ch.ch;
  if (a.name === 'angry') {
    c.tw.type = c.tw.read = c.tw.sip = 0;
    for (const at of [0.55, 1.05])
      if (!a.hit[at] && t >= at) {
        a.hit[at] = true;
        slam(c);
      }
    if (ch && onSwivel(c)) c.chairWant = { turn: 0, back: (ch.back0 || 0) + 0.1 * Math.max(kick(t, 0.55), kick(t, 1.05)) };
  } else if (a.name === 'stomp') {
    for (const at of [0.45, 0.95])
      if (!a.hit[at] && t >= at) {
        a.hit[at] = true;
        c.sqv -= 2.2;
        const P = c.root.position;
        for (let k = 0; k < 4; k++) puff(P.x + between(-0.15, 0.15), P.z + between(-0.15, 0.15));
        steam(c, 2);
      }
  } else if (a.name === 'stretch') {
    c.tw.type = c.tw.read = c.tw.sip = 0;
    if (ch && onSwivel(c)) c.chairWant = { turn: 0, back: 0.05 * env(t, 0.3, 1.2, 2.4, 3.3) };
  } else if (a.name === 'spin' && ch) {
    c.tw.type = c.tw.read = c.tw.sip = 0;
    const roll = env(t, 0, 0.35, 1.5, 1.9),
      turn = a.dir * TAU * ease((t - 0.3) / 1.2);
    c.chairWant = { turn: t >= 1.5 ? 0 : turn, back: a.back * roll }; // a whole turn round is where it started
  } else if (a.name === 'fidget' && ch) {
    const k = env(t, 0, 0.6, 2.8, 3.6);
    c.chairWant = { turn: a.dir * 0.3 * Math.sin((t / 1.5) * TAU) * k, back: 0.03 * k };
  }
}

function startAngry(c, f, now) {
  const ch = c.ch && onSwivel(c) ? c.ch.ch : null;
  begin(c, f, 'angry', now, { hit: {}, mood: 'angry', after: 'angry' });
  if (ch) ch.back0 = ch.back;
  api.say(c.id, pick(FEEL_LINES.angry), 'say', 1500);
  steam(c, 3);
}
function startStomp(c, f, now) {
  begin(c, f, 'stomp', now, { hit: {}, mood: 'angry', after: 'angry' });
  api.say(c.id, pick(FEEL_LINES.angry), 'say', 1500);
}
function startDoze(c, f, now) {
  begin(c, f, 'doze', now, { nods: 1 + (Math.random() < 0.45 ? 1 : 0), nod: 0, phase: 'sink', at: now, mood: 'sleepy' });
  api.say(c.id, 'z z z…', 'zzz', 6500);
}
/* dozing: the head sinks (sink), rests (deep), then a start awake (jerk) and a blink or two (awake); once more, maybe */
function dozeTick(c, f, a, t, now, fnow) {
  c.tw.type = c.tw.read = c.tw.sip = 0;
  const s = (now - a.at) / 1000,
    ch = c.ch && onSwivel(c) ? c.ch.ch : null;
  a.mood = a.phase === 'jerk' || a.phase === 'awake' ? 'tired' : 'sleepy';
  if (a.phase === 'sink' && s > 2.6) [a.phase, a.at, a.hold] = ['deep', now, between(2, 4)];
  else if (a.phase === 'deep' && s > a.hold) {
    [a.phase, a.at] = ['jerk', now];
    api.say(c.id, '!', 'say', 700);
    if (c.face) c.face.surprised = fnow;
    c.sqv += 1.8;
    if (ch) ch.back0 = ch.back;
  } else if (a.phase === 'jerk' && s > 0.6) [a.phase, a.at] = ['awake', now];
  else if (a.phase === 'awake' && s > 1.4) {
    if (++a.nod < a.nods) {
      [a.phase, a.at] = ['sink', now];
      api.say(c.id, 'z z z…', 'zzz', 6500);
    } else {
      if (c.needs) c.needs.energy = clamp(c.needs.energy + 0.14, 0, 1); // the nap did some good
      [f.mood, f.moodUntil] = ['tired', fnow + 2000];
      return end(c, f);
    }
  }
  if (ch) c.chairWant = a.phase === 'jerk' ? { turn: 0.06 * kick(s, 0, 0.3), back: (ch.back0 || 0) + 0.05 * kick(s, 0) } : null;
}

// fists on the desk: the things on it jump, the chair is shoved, steam
function slam(c) {
  c.sqv -= 1.6;
  steam(c, 2);
  hop(c);
}
function steam(c, n) {
  const P = c.root.position,
    y = P.y + (c.top || 1.1) + 0.05;
  for (let k = 0; k < n; k++) puff(P.x + between(-0.07, 0.07), P.z + between(-0.07, 0.07), y, 0.35);
}

/* Small things on someone's desk (keyboard, mouse, phone, a cup...) jump at a fist on the desk and land where they were.
   Only things that stand on the desk's top and are small: never a screen or a laptop (a picture is drawn on those,
   screens.js), though a computer's keyboard is fair game. */
const hops = [];
const wb = new T.Box3(),
  lb = new T.Box3(),
  hm = new T.Matrix4(),
  m1 = new T.Matrix4(),
  m2 = new T.Matrix4(),
  hq = new T.Quaternion(),
  hv = new T.Vector3(),
  hs = new T.Vector3(),
  hax = new T.Vector3();
function onDesk(c) {
  const k = G.keys && G.keys[c.id];
  if (!k || !G.stream || !G.stream.copies) return [];
  if (c.deskThings && c.deskThings.for === G.stream) return c.deskThings.list;
  const cx = k.front.x + k.f.x * 0.25,
    cz = k.front.z + k.f.z * 0.25,
    top = k.front.y;
  const list = G.stream
    .copies(
      key =>
        !/desk|table|chair|lamp|plant|wall|floor/i.test(key) &&
        (/::(keyboard|mouse)/i.test(key) || !/screen|monitor|imac|macbook|laptop|display|tv\b/i.test(key)),
    )
    .filter(cp => {
      lb.min.fromArray(cp.box[0]);
      lb.max.fromArray(cp.box[1]);
      wb.copy(lb).applyMatrix4(cp.M);
      const size = wb.getSize(hs);
      if (size.y > 0.3 || Math.max(size.x, size.z) > 0.7) return false;
      if (Math.abs(wb.min.y - top) > 0.09) return false;
      const ctr = wb.getCenter(hv);
      return Math.hypot(ctr.x - cx, ctr.z - cz) < 0.7;
    })
    .slice(0, 12);
  c.deskThings = { for: G.stream, list };
  return list;
}
function hop(c) {
  for (const cp of onDesk(c)) {
    if (hops.some(h => h.cp === cp)) continue;
    lb.min.fromArray(cp.box[0]);
    lb.max.fromArray(cp.box[1]);
    wb.copy(lb).applyMatrix4(cp.M);
    const small = wb.getSize(hs).y < 0.12;
    hops.push({
      cp,
      t: 0,
      v: (small ? 0.55 : 0.3) * between(0.8, 1.2), // m/s up
      spin: small ? between(-0.25, 0.25) : 0,
      ax: hax.set(between(-1, 1), 0, between(-1, 1)).normalize().clone(),
      pivot: wb.getCenter(new T.Vector3()).setY(wb.min.y),
    });
  }
}
// each frame: things in the air fall back (gravity) and land exactly where they stood
function feelFrame(dt) {
  for (let i = hops.length - 1; i >= 0; i--) {
    const h = hops[i];
    h.t += dt;
    const y = h.v * h.t - 4.9 * h.t * h.t;
    if (y <= 0 && h.t > 0.02) {
      G.stream.move(h.cp.id, h.cp.i, h.cp.M);
      hops.splice(i, 1);
      continue;
    }
    // a tilt about the foot while in the air, up and back
    hq.setFromAxisAngle(h.ax, h.spin * Math.sin((Math.PI * h.t * 4.9) / h.v));
    hm.makeTranslation(-h.pivot.x, -h.pivot.y, -h.pivot.z)
      .premultiply(m1.makeRotationFromQuaternion(hq))
      .premultiply(m2.makeTranslation(h.pivot.x, h.pivot.y + Math.max(0, y), h.pivot.z))
      .multiply(h.cp.M);
    G.stream.move(h.cp.id, h.cp.i, hm);
  }
  return hops.length > 0;
}

/* After the body is posed: bend the spine and head, put the hands where the feeling puts them. Like typing, it lasts one
   frame (reach.js: the bones go back to the clip's pose before the next). */
const q = new T.Quaternion(),
  R = new T.Vector3(),
  F = new T.Vector3(),
  UP = new T.Vector3(0, 1, 0),
  head = new T.Vector3(),
  aim = new T.Vector3();
let give = 1; // the share of each bend this body takes (gltf-characters.js: bend; a crewmate's bean folds past a little)
function bend(bones, axis, angle) {
  if (!bones.length || Math.abs(angle * give) < 1e-4) return;
  q.setFromAxisAngle(axis, (angle * give) / bones.length);
  for (const b of bones) turnWorld(b, q, 1);
}
function feelPose(c, now) {
  const f = c.feel;
  if (!f || (!f.act && f.slump < 0.01)) return;
  const rig = holdPose(c);
  if (!rig) return;
  give = c.glb ? c.glb.bend : 1;
  const yaw = c.root.rotation.y;
  R.set(-Math.cos(yaw), 0, Math.sin(yaw)); // the right hand's side; a turn about it by a negative angle leans forward
  F.set(Math.sin(yaw), 0, Math.cos(yaw));
  bend(rig.spine, R, -0.1 * f.slump);
  bend(rig.neck, R, -0.16 * f.slump);
  const a = f.act;
  if (!a) return;
  const t = (now - a.t0) / 1000,
    hb = rig.neck[rig.neck.length - 1] || rig.spine[rig.spine.length - 1];
  hb.getWorldPosition(head);
  if (a.name === 'stretch') {
    const w = env(t, 0.1, 1.0, 2.4, 3.3);
    bend(rig.spine, R, 0.16 * w); // leaning back
    bend(rig.neck, R, 0.22 * w);
    for (const i of [0, 1])
      handTo(
        c,
        i,
        aim
          .copy(head)
          .addScaledVector(UP, 0.32)
          .addScaledVector(R, (i ? 1 : -1) * 0.1),
        0.9 * w,
      );
  } else if (a.name === 'doze') {
    const s = (now - a.at) / 1000,
      down =
        a.phase === 'sink'
          ? ease(s / 2.6) * (1 - 0.25 * Math.max(0, Math.sin(s * 5)) * (s < 2 ? 1 : 0)) // drifting off, catching it once
          : a.phase === 'deep'
            ? 1 + 0.04 * Math.sin(s * 2.2) // breathing
            : a.phase === 'jerk'
              ? 1 - ease(s / 0.12) * 1.25 + 0.25 * ease((s - 0.15) / 0.4)
              : 0;
    // a nod: a Minion has no neck (its head is its body), so most of it is the spine bowing and only a little the neck,
    // which folded the top of the body into creases when it took the whole nod
    bend(rig.neck, R, -0.24 * down);
    bend(rig.spine, R, -0.22 * Math.max(0, down));
  } else if (a.name === 'angry') {
    const k = G.keys && G.keys[c.id];
    // fists up, down on the desk, up, down, rest there, then off
    const lift =
        t < 0.45
          ? ease(t / 0.45)
          : t < 0.55
            ? 1 - ease((t - 0.45) / 0.1)
            : t < 0.95
              ? ease((t - 0.55) / 0.3)
              : t < 1.05
                ? 1 - ease((t - 0.95) / 0.1)
                : 0,
      w = env(t, 0, 0.25, 1.9, 2.6);
    bend(rig.spine, R, -0.12 * w);
    bend(rig.neck, R, -0.1 * w);
    for (const i of [0, 1]) {
      if (k)
        aim
          .copy(k.front)
          .addScaledVector(k.r, (i ? 1 : -1) * 0.16)
          .addScaledVector(k.f, 0.05)
          .addScaledVector(UP, 0.03 + 0.22 * lift);
      else
        aim
          .copy(head)
          .addScaledVector(F, 0.3)
          .addScaledVector(R, (i ? 1 : -1) * 0.14)
          .addScaledVector(UP, -0.25 + 0.2 * lift);
      handTo(c, i, aim, w);
    }
  } else if (a.name === 'stomp') {
    const w = env(t, 0, 0.25, 1.4, 1.9);
    for (const i of [0, 1])
      handTo(
        c,
        i,
        aim
          .copy(head)
          .addScaledVector(F, 0.16)
          .addScaledVector(R, (i ? 1 : -1) * 0.2)
          .addScaledVector(UP, -0.12 + 0.06 * Math.sin(t * 18)),
        w,
      );
  } else if (a.name === 'sigh') {
    const w = env(t, 0, 0.5, 1.6, 2.4);
    bend(rig.spine, R, -0.1 * w);
    q.setFromAxisAngle(UP, 0.24 * Math.sin(t * TAU * 1.6) * env(t, 0.4, 0.7, 1.7, 2.2));
    turnWorld(hb, q, 1);
  } else if (a.name === 'spin') {
    const w = env(t, 0.2, 0.5, 1.3, 1.8);
    for (const i of [0, 1])
      handTo(
        c,
        i,
        aim
          .copy(head)
          .addScaledVector(UP, 0.12)
          .addScaledVector(R, (i ? 1 : -1) * 0.34),
        0.8 * w,
      );
  }
}

// for the tests: start one feeling now, whatever its chance and wait (debug.js)
function feelNow(c, name) {
  const f = feelOf(c),
    now = performance.now();
  if (f.act) end(c, f);
  if (name === 'angry') startAngry(c, f, now);
  else if (name === 'stomp') startStomp(c, f, now);
  else if (name === 'doze') startDoze(c, f, now);
  else if (name === 'spin') {
    const back = roomToSpin(c);
    if (!back) return false;
    begin(c, f, 'spin', now, { back, dir: 1, mood: 'happy' });
  } else if (KINDS[name])
    begin(c, f, name, now, { dir: 1, mood: name === 'stretch' ? 'tired' : name === 'sigh' ? 'stressed' : null });
  else return false;
  if (name === 'stretch' && c.face) c.face.yawn = Math.max(now, clock()) + 500;
  return true;
}

export { feelFrame, feelNow, feelPose, feelTick };
