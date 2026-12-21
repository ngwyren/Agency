/* A glTF character's face, alive, the way game characters' faces are run: layers added on top of the body's clip.
     speech  the jaw opens and closes with the letters of what the person is saying (the speech bubble's text): wide
             on a and o, half on e and i, shut on m, b and p; the tall one rounds its lips on o and u
     blinks  every few seconds, at a pace that follows the mood (rarer when concentrating, quicker under stress,
             slow and heavy when tired), now and then twice; a big turn of the eyes often brings one
     gaze    the eyes, then a little of the head, turn to something worth looking at: whoever they are talking with
             (talk.js; nearly all the time, and the head turns further for them), whoever is speaking nearby, their
             own screen (reading it, line by line), the way ahead, a colleague, or you; with small quick jumps
             between, as eyes do
     mood    the lids and mouth: pleased (lower lids up, a smile), focused (lids lowered), stressed (lids tense and,
             on two eyes, tilted), tired (heavy lids, the odd yawn), surprised (eyes wide, mouth open) when work
             lands on them; angry (a scowl) and sleepy (lids all but shut) while feelings.js shows one
   Which bones these are and how far each may turn comes from the model's extras (blender/export_crewmate.py: face);
   a model without them keeps whatever its clips do. A face with no jaw, eyes or lids (blender/export_crewmate.py: a
   crewmate's visor) still turns its body (face.head, at most face.turn) to look, and shows its moods with shape keys
   (face.moods: sad when tired, stressed or sleepy, angry when cross). Runs right after the body's clip (glbPose), every frame. */
import { REDUCE, clamp } from '../lib/util.js';
import { chars } from './characters.js';
import { clock } from './clock.js';
import { G, T, camera } from './core.js';
import { selId } from './input.js';
import { partnerOf } from './talk.js';
import { working } from '../state.js';

const X = new T.Vector3(1, 0, 0),
  Y = new T.Vector3(0, 1, 0),
  Z = new T.Vector3(0, 0, 1);
const q1 = new T.Quaternion(),
  q2 = new T.Quaternion(),
  v1 = new T.Vector3(),
  v2 = new T.Vector3(),
  box = new T.Box3();

// lids (0 open as modelled, 1 shut, below 0 wide), the lower lids' rise, the smile, the two-eyed lids' tilt (+ sad)
const MOODS = {
  neutral: { lid: 0.1, low: 0.05, smile: 0, tilt: 0, blink: [2600, 5600] },
  happy: { lid: 0.12, low: 0.5, smile: 0.95, tilt: 0, blink: [2400, 5000] },
  focused: { lid: 0.3, low: 0.12, smile: 0, tilt: 0, blink: [3800, 7500] },
  stressed: { lid: 0.2, low: 0.18, smile: 0, tilt: 0.24, blink: [1100, 2800] },
  tired: { lid: 0.5, low: 0.1, smile: 0, tilt: 0.06, blink: [2200, 4200] },
  surprised: { lid: -0.5, low: -0.25, smile: 0, tilt: -0.1, blink: [5000, 8000], jaw: 0.45 },
  angry: { lid: 0.34, low: 0.32, smile: 0, tilt: -0.34, blink: [3200, 6500] }, // a scowl: lids low, inner corners down
  sleepy: { lid: 0.93, low: 0.22, smile: 0, tilt: 0.05, blink: [7000, 9000] }, // dozing off
};
const SURPRISE_MS = 900;

// what the jaw does on each letter: how open, and how round the lips are (Vietnamese letters lose their marks first)
const OPEN = { a: 1, o: 0.8, e: 0.7, i: 0.42, y: 0.42, u: 0.38 },
  ROUND = { o: 0.75, u: 1 },
  SHUT = /[mbp]/,
  PAUSE = /[.,;:!?…\n]/;
const CHARS_PER_S = 15;
function viseme(ch) {
  if (!ch) return [0, 0];
  if (PAUSE.test(ch)) return [0, 0];
  const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (base in OPEN) return [OPEN[base], ROUND[base] || 0];
  if (SHUT.test(base)) return [0, 0];
  if (/\s/.test(base)) return [0.06, 0];
  return [0.2, 0];
}

/* The bones and morph the face uses, found in the character's copy of the model, each with its rest turn and the
   model's own axes seen from its parent: a turn about the character's left-right axis then means the same on every
   bone, whatever way the file oriented it. */
function rigFace(model, meta) {
  if (!meta || typeof meta !== 'object') return null;
  const moods = meta.moods && typeof meta.moods === 'object' ? meta.moods : null;
  if ((!meta.jaw || typeof meta.jaw !== 'object') && !moods) return null;
  model.updateMatrixWorld(true);
  const mq = model.getWorldQuaternion(new T.Quaternion()).invert();
  const joint = name => {
    const b = typeof name === 'string' ? model.getObjectByName(T.PropertyBinding.sanitizeNodeName(name)) : null;
    if (!b || !b.isBone) return null;
    const pq = b.parent ? b.parent.getWorldQuaternion(new T.Quaternion()) : new T.Quaternion();
    const inv = mq.clone().multiply(pq).invert();
    const at = model.worldToLocal(b.getWorldPosition(new T.Vector3()));
    return {
      b,
      rest: b.quaternion.clone(),
      ax: X.clone().applyQuaternion(inv),
      ay: Y.clone().applyQuaternion(inv),
      az: Z.clone().applyQuaternion(inv),
      side: Math.sign(at.x) || 1,
    };
  };
  const ang = (v, d) => (Number.isFinite(+v) && Math.abs(+v) < 1.6 ? +v : d);
  const J = meta.jaw && typeof meta.jaw === 'object' ? meta.jaw : {};
  const jaw = J.bone ? joint(J.bone) : null;
  if (!jaw && !moods) return null;
  const f = {
    jaw,
    shut: ang(J.shut, 0),
    open: ang(J.open, 0.2),
    follow: (Array.isArray(J.follow) ? J.follow : [])
      .map(p => Array.isArray(p) && [joint(p[0]), clamp(+p[1] || 0, 0, 1)])
      .filter(p => p && p[0]),
    eyes: (Array.isArray(meta.eyes) ? meta.eyes : []).map(joint).filter(Boolean),
    lids: (Array.isArray(meta.lids) ? meta.lids : [])
      .map(
        l =>
          l && { up: joint(l.upper), lo: joint(l.lower), shut: Array.isArray(l.shut) ? l.shut.map(a => ang(a, 0)) : [0.8, -0.2] },
      )
      .filter(l => l && l.up && l.lo),
    head: joint(typeof meta.head === 'string' ? meta.head : 'mixamorig:Head'),
    turn: ang(meta.turn, 0.35), // the most the head (or the body, for a crewmate) turns to look
    morph: null,
    moods: [], // [mesh, morph index, which mood] (face.moods)
    sad: 0,
    angry: 0,
    round: meta.morph === 'Pucker',
    eyeH: Number.isFinite(+meta.eyeHeight) ? +meta.eyeHeight : 0.8,
    // live state
    jawV: 0,
    roundV: 0,
    smile: 0.2,
    lid: 0.1,
    low: 0.05,
    tilt: 0,
    blinkAt: 0,
    blinkT0: -1e9,
    blinkMs: 150,
    yawn: -1e9,
    yawnAt: 0,
    gaze: { yaw: 0, pitch: 0 },
    aim: { yaw: 0, pitch: 0 },
    headAim: { yaw: 0, pitch: 0 },
    look: null,
    lookUntil: 0,
    jitAt: 0,
    jit: { yaw: 0, pitch: 0 },
    st: 'idle',
    surprised: -1e9,
    readT0: 0,
  };
  model.traverse(o => {
    if (
      !f.morph &&
      o.isMesh &&
      o.morphTargetDictionary &&
      typeof meta.morph === 'string' &&
      meta.morph in o.morphTargetDictionary
    )
      f.morph = { mesh: o, i: o.morphTargetDictionary[meta.morph] };
    if (moods && o.isMesh && o.morphTargetDictionary)
      for (const k of ['sad', 'angry'])
        if (typeof moods[k] === 'string' && moods[k] in o.morphTargetDictionary)
          f.moods.push([o, o.morphTargetDictionary[moods[k]], k]);
  });
  return f;
}

function moodOf(c, f, now) {
  if (now < c.cheerUntil || c.st === 'done') return 'happy';
  if (now - f.surprised < SURPRISE_MS) return 'surprised';
  if (c.feelMood) return c.feelMood; // a feeling under way, or just past (feelings.js)
  if (c.st === 'error') return 'stressed';
  const n = c.needs;
  if (n && n.energy < 0.25) return 'tired';
  if (n && n.stress > 0.65) return 'stressed';
  if ((working(c.st) || c.deskWork) && !c.path) return 'focused';
  return 'neutral';
}

// where the eyes sit now (last frame's pose), and where someone's face is
const eyesOf = (c, f, out) =>
  f.eyes.length ? f.eyes[0].b.getWorldPosition(out) : out.copy(c.root.position).setY(c.root.position.y + f.eyeH);
function faceOf(o, out) {
  if (o.face) return eyesOf(o, o.face, out);
  return out.copy(o.root.position).setY(o.root.position.y + (o.top || 1.2) * 0.72);
}
function screenOf(id, out) {
  const m = G.screens[id];
  if (!m || !m.geometry) return null;
  if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
  return m.localToWorld(box.copy(m.geometry.boundingBox).getCenter(out));
}

/* What to look at next, and for how long: the one speaking nearby wins, then the screen when working at it, you when
   picked out or waiting on you, the way ahead when walking, otherwise a colleague, you, or somewhere about. */
function pickLook(c, f, now) {
  const P = c.root.position;
  if (selId === c.id || c.st === 'wait' || c.st === 'deliver') return { kind: 'you', until: now + 1500 + Math.random() * 2000 };
  // in a conversation (talk.js): the other one, nearly all the time; a short glance away now and then
  const mate = partnerOf(c);
  if (mate && Math.random() < 0.9) return { kind: 'who', who: mate, mate: true, until: now + 1400 + Math.random() * 1800 };
  let speaker = null,
    best = 6;
  for (const id in chars) {
    const o = chars[id];
    if (o === c || now >= o.talkUntil) continue;
    const d = Math.hypot(o.root.position.x - P.x, o.root.position.z - P.z);
    if (d < best) {
      best = d;
      speaker = o;
    }
  }
  if (speaker && Math.random() < 0.85) return { kind: 'who', who: speaker, until: now + 900 + Math.random() * 1600 };
  if (c.path && c.w.sit < 0.5) {
    const r = Math.random();
    if (r < 0.25) {
      const near = nearest(c, 3.5);
      if (near) return { kind: 'who', who: near, until: now + 600 + Math.random() * 900 };
    }
    return { kind: 'ahead', until: now + 1200 + Math.random() * 1800 };
  }
  if (c.spot === 'desk' && (G.standing || c.w.sit > 0.5) && G.screens[c.id] && (working(c.st) || Math.random() < 0.5)) {
    if (!f.look || f.look.kind !== 'screen') f.readT0 = now;
    return { kind: 'screen', until: now + 2500 + Math.random() * 4000 };
  }
  const r = Math.random();
  if (r < 0.18 && !REDUCE) return { kind: 'you', until: now + 900 + Math.random() * 1400 };
  if (r < 0.6) {
    const near = nearest(c, 5);
    if (near) return { kind: 'who', who: near, until: now + 1000 + Math.random() * 2000 };
  }
  return {
    kind: 'about',
    yaw: (Math.random() - 0.5) * 1.3,
    pitch: (Math.random() - 0.4) * 0.35,
    until: now + 1200 + Math.random() * 2400,
  };
}
function nearest(c, within) {
  let best = within,
    who = null;
  for (const id in chars) {
    const o = chars[id];
    if (o === c) continue;
    const d = Math.hypot(o.root.position.x - c.root.position.x, o.root.position.z - c.root.position.z);
    if (d < best) {
      best = d;
      who = o;
    }
  }
  return who;
}

// the look's point in the world -> yaw (to the character's left) and pitch (down) from their eyes, in their own frame
function aimAt(c, f, look, now, out) {
  if (look.kind === 'about') {
    out.yaw = look.yaw;
    out.pitch = look.pitch;
    return true;
  }
  const at = v1;
  if (look.kind === 'you') at.copy(camera.position);
  else if (look.kind === 'who') faceOf(look.who, at);
  else if (look.kind === 'ahead')
    at.set(c.root.position.x + Math.sin(c.yaw) * 3, c.root.position.y + f.eyeH * 0.8, c.root.position.z + Math.cos(c.yaw) * 3);
  else if (look.kind === 'screen') {
    if (!screenOf(c.id, at)) return false;
    // reading: four stops along a line, left to right, then back to the start of the next line down
    const k = Math.floor((now - f.readT0) / 330),
      stop = k % 5,
      line = Math.floor(k / 5) % 7;
    const across = stop === 4 ? -0.15 : -0.15 + stop * 0.1,
      lx = Math.cos(c.yaw),
      lz = -Math.sin(c.yaw);
    at.x -= lx * across;
    at.z -= lz * across;
    at.y += 0.07 - line * 0.022;
  }
  const eye = eyesOf(c, f, v2);
  const dx = at.x - eye.x,
    dy = at.y - eye.y,
    dz = at.z - eye.z;
  const s = Math.sin(-c.yaw),
    co = Math.cos(-c.yaw);
  const lx = dx * co + dz * s,
    lz = -dx * s + dz * co;
  out.yaw = Math.atan2(lx, lz);
  out.pitch = Math.atan2(-dy, Math.hypot(lx, lz));
  return Math.abs(out.yaw) < 1.9; // behind them: not worth turning for
}

function updateFace(c, dt, frameNow) {
  const f = c.face;
  if (!f) return;
  const now = Math.max(frameNow, clock()); // the clock speech and cheers are timed on (see api.say)
  // work landing on someone who was free takes them by surprise for a moment
  if (c.st !== f.st) {
    if ((f.st === 'idle' || f.st === 'done') && (c.st === 'plan' || c.st === 'meet' || c.st === 'work')) f.surprised = now;
    f.st = c.st;
  }
  const mood = moodOf(c, f, now),
    M = MOODS[mood];
  const k = 1 - Math.exp(-dt * 6);
  f.lid += (M.lid - f.lid) * k;
  f.low += (M.low - f.low) * k;
  f.smile += (M.smile - f.smile) * k;
  f.tilt += (M.tilt - f.tilt) * k;

  // speech: the letter being said now sets how open the jaw is and how round the lips; springs smooth it out
  let open = 0,
    round = 0;
  const talking = now < c.talkUntil && c.sayText;
  if (talking) {
    const txt = c.sayText,
      i = Math.floor((Math.max(0, now - (c.sayAt || now)) / 1000) * CHARS_PER_S) % txt.length;
    [open, round] = viseme(txt[i]);
    open *= 0.8 + 0.2 * Math.sin(i * 1.7 + c.seed); // no two syllables quite alike
  } else if (mood === 'tired' && now > f.yawnAt) {
    f.yawn = now; // a yawn now and then, when not talking
    f.yawnAt = now + 14000 + Math.random() * 20000;
  }
  const yawnK = (now - f.yawn) / 2200,
    yawn = yawnK >= 0 && yawnK <= 1 ? Math.sin(Math.PI * yawnK) ** 2 : 0;
  open = Math.max(open, M.jaw ? M.jaw * Math.max(0, 1 - (now - f.surprised) / SURPRISE_MS) : 0, yawn * 1.1);
  f.jawV += (open - f.jawV) * (1 - Math.exp(-dt * (open > f.jawV ? 32 : 20)));
  f.roundV += (round - f.roundV) * (1 - Math.exp(-dt * 18));

  // blinks: when one is due (sooner after a big turn of the eyes), close fast and open a little slower
  if (!f.blinkAt) f.blinkAt = now + Math.random() * 3000;
  if (now >= f.blinkAt) {
    f.blinkT0 = now;
    f.blinkMs = mood === 'tired' ? 280 : 150;
    const [lo, hi] = M.blink;
    f.blinkAt = now + (Math.random() < 0.14 ? f.blinkMs + 90 : lo + Math.random() * (hi - lo));
  }
  const bk = (now - f.blinkT0) / f.blinkMs;
  const blink =
    bk < 0 || bk > 1 ? 0 : bk < 0.4 ? Math.sin((bk / 0.4) * Math.PI * 0.5) : Math.cos(((bk - 0.4) / 0.6) * Math.PI * 0.5);

  // gaze: a new thing to look at when the last has had its time (or the speaker changes), small jumps in between
  if (!f.look || now > f.look.until || (f.look.kind === 'who' && f.look.who.talkUntil < now && speakerNear(c, now))) {
    const prev = f.look;
    f.look = pickLook(c, f, now);
    // (not over a blink already under way: starting another would snap the lids open)
    if (prev && !blink && Math.random() < 0.4 && (prev.kind !== f.look.kind || prev.who !== f.look.who))
      f.blinkAt = Math.min(f.blinkAt, now + 40);
  }
  if (!aimAt(c, f, f.look, now, f.aim)) {
    f.aim.yaw = 0;
    f.aim.pitch = 0.05;
  }
  if (now > f.jitAt) {
    f.jit.yaw = (Math.random() - 0.5) * 0.05;
    f.jit.pitch = (Math.random() - 0.5) * 0.035;
    f.jitAt = now + 300 + Math.random() * 900;
  }
  // the head takes a share of a far look (not while walking: the walk clip has the head); the eyes do the rest
  const free = !REDUCE && !(c.path && c.w.sit < 0.5);
  const most = Math.min(f.turn, f.look.mate ? 0.35 : 0.2), // further for someone they talk with
    hy = free ? clamp(f.aim.yaw * (f.look.mate ? 0.5 : 0.35), -most, most) : 0,
    hp = free ? clamp(f.aim.pitch * 0.3, -0.08, 0.12) : 0;
  const kh = 1 - Math.exp(-dt * 3.5);
  f.headAim.yaw += (hy - f.headAim.yaw) * kh;
  f.headAim.pitch += (hp - f.headAim.pitch) * kh;
  const ey = clamp(f.aim.yaw - f.headAim.yaw + f.jit.yaw, -0.42, 0.42),
    ep = clamp(f.aim.pitch - f.headAim.pitch + f.jit.pitch, -0.25, 0.35);
  const ke = 1 - Math.exp(-dt * 28); // saccades: fast
  f.gaze.yaw += (ey - f.gaze.yaw) * ke;
  f.gaze.pitch += (ep - f.gaze.pitch) * ke;

  // ---- pose the bones (the clip has just set the body; the face's bones it leaves at rest)
  if (f.jaw) {
    const jawA = f.shut + (f.open - f.shut) * clamp(f.jawV, 0, 1.15);
    f.jaw.b.quaternion.setFromAxisAngle(f.jaw.ax, jawA).multiply(f.jaw.rest);
    for (const [j, kf] of f.follow) j.b.quaternion.setFromAxisAngle(j.ax, jawA * kf).multiply(j.rest); // the tongue rides along
  }
  for (const e of f.eyes) {
    q1.setFromAxisAngle(e.ay, f.gaze.yaw);
    q2.setFromAxisAngle(e.ax, f.gaze.pitch);
    e.b.quaternion.copy(q1).multiply(q2).multiply(e.rest);
  }
  // the lids follow the eyes down (and a little up), then mood, then the blink over all
  const follow = f.gaze.pitch > 0 ? f.gaze.pitch * 0.8 : f.gaze.pitch * 0.4;
  const lidUp = Math.max(clamp(f.lid + follow + yawn * 0.5, -0.6, 0.95), blink),
    lidLo = Math.max(f.low, blink);
  for (const l of f.lids) {
    const tilt = f.lids.length > 1 ? -l.up.side * f.tilt : 0; // inner corners up when sad, down when cross
    q1.setFromAxisAngle(l.up.az, tilt);
    q2.setFromAxisAngle(l.up.ax, l.shut[0] * lidUp);
    l.up.b.quaternion.copy(q1).multiply(q2).multiply(l.up.rest);
    l.lo.b.quaternion.setFromAxisAngle(l.lo.ax, l.shut[1] * lidLo).multiply(l.lo.rest);
  }
  if (f.head && (f.headAim.yaw || f.headAim.pitch)) {
    q1.setFromAxisAngle(f.head.ay, f.headAim.yaw);
    q2.setFromAxisAngle(f.head.ax, f.headAim.pitch);
    f.headWas = (f.headWas || new T.Quaternion()).copy(f.head.b.quaternion); // to go back before the next frame
    f.headOn = true;
    f.head.b.quaternion.premultiply(q2).premultiply(q1);
  }
  if (f.moods.length) {
    // moods as shape keys, eased (a crewmate's visor: sad droops it, angry narrows it)
    const km = 1 - Math.exp(-dt * 4);
    f.sad += ((mood === 'tired' || mood === 'stressed' || mood === 'sleepy' ? 0.8 : 0) - f.sad) * km;
    f.angry += ((mood === 'angry' ? 1 : 0) - f.angry) * km;
    for (const [mesh, i, k] of f.moods) mesh.morphTargetInfluences[i] = clamp(f[k], 0, 1);
  }
  if (f.morph) {
    // the tall one's shape rounds the lips (o, u); the small one's is a grin, held back while the jaw talks
    f.morph.mesh.morphTargetInfluences[f.morph.i] = f.round
      ? clamp(f.roundV * 0.9, 0, 1)
      : clamp(f.smile * (1 - 0.5 * f.jawV), 0, 1);
  }
}
const speakerNear = (c, now) => {
  for (const id in chars) {
    const o = chars[id];
    if (
      o !== c &&
      now < o.talkUntil &&
      Math.hypot(o.root.position.x - c.root.position.x, o.root.position.z - c.root.position.z) < 6
    )
      return true;
  }
  return false;
};

/* The head's turn lasts one frame: it goes back to the clip's pose before the mixer runs again, which writes a bone only
   when the clip's value changes, so a turn left on would pile up (gltf-characters.js calls this first). */
function unturnHead(c) {
  const f = c.face;
  if (!f || !f.headOn) return;
  f.head.b.quaternion.copy(f.headWas);
  f.headOn = false;
}

export { rigFace, unturnHead, updateFace };
