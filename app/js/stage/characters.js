/* The mascots: shared geometry, building each one, their name tags, the selection rings, idle modes at the desk. */
import { h } from '../lib/dom.js';
import { T, api, fxg, people, pinsEl } from './core.js';
import { C, mat, shared, toy } from './materials.js';
import { working } from '../state.js';
import { TEAM, YOU } from '../team/team.js';

const CG = {
  thigh: new T.CapsuleGeometry(0.075, 0.2, 4, 10).translate(0, -0.16, 0),
  shin: new T.CapsuleGeometry(0.068, 0.2, 4, 10).translate(0, -0.15, 0),
  shoe: new T.BoxGeometry(0.13, 0.07, 0.22).translate(0, -0.32, 0.035),
  torso: new T.CapsuleGeometry(0.175, 0.24, 6, 14),
  arm: new T.CapsuleGeometry(0.058, 0.26, 4, 10).translate(0, -0.19, 0),
  hand: new T.SphereGeometry(0.058, 12, 8).translate(0, -0.39, 0),
  head: new T.SphereGeometry(0.185, 24, 18),
  hair: new T.SphereGeometry(0.197, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
  bun: new T.CapsuleGeometry(0.12, 0.13, 4, 10),
  eye: new T.SphereGeometry(0.024, 8, 6),
  tie: new T.BoxGeometry(0.06, 0.22, 0.02),
  hit: new T.CylinderGeometry(0.42, 0.42, 1.8, 10).translate(0, 0.9, 0),
  ring: new T.RingGeometry(0.46, 0.56, 48).rotateX(-Math.PI / 2),
  sheet: new T.BoxGeometry(0.21, 0.006, 0.29),
  packet: new T.BoxGeometry(0.24, 0.05, 0.3),
  // DMC "bean" mascots: a round capsule body in the person's team colour, big chrome-rimmed eyes, a work bib
  bThigh: new T.CapsuleGeometry(0.07, 0.03, 4, 10).translate(0, -0.05, 0),
  bShin: new T.CapsuleGeometry(0.066, 0.03, 4, 10).translate(0, -0.04, 0),
  bShoe: new T.SphereGeometry(0.085, 14, 10).scale(1, 0.62, 1.35).translate(0, -0.11, 0.03),
  bBody: new T.CapsuleGeometry(0.235, 0.32, 16, 40),
  bBelly: new T.CylinderGeometry(0.24, 0.238, 0.22, 40, 1, false),
  bBib: new T.BoxGeometry(0.2, 0.16, 0.03),
  bStrap: new T.BoxGeometry(0.035, 0.26, 0.02),
  bPocket: new T.BoxGeometry(0.09, 0.06, 0.012),
  bArm: new T.CapsuleGeometry(0.048, 0.17, 4, 10).translate(0, -0.13, 0),
  bHand: new T.SphereGeometry(0.058, 12, 10).translate(0, -0.26, 0),
  bRim: new T.TorusGeometry(0.071, 0.017, 10, 32),
  bWhite: new T.SphereGeometry(0.064, 18, 14).scale(1, 1, 0.45),
  bPupil: new T.SphereGeometry(0.028, 12, 10),
  bBand: new T.CylinderGeometry(0.243, 0.243, 0.05, 32, 1, true),
  bMouth: new T.TorusGeometry(0.05, 0.012, 8, 20, Math.PI),
  // the face's finer touches: a glint in each eye, brows, rosy cheeks
  bGlint: new T.SphereGeometry(0.013, 8, 6),
  bBrow: new T.CapsuleGeometry(0.01, 0.045, 4, 8).rotateZ(Math.PI / 2),
  bCheek: new T.SphereGeometry(0.034, 14, 10).scale(1, 0.62, 0.3),
};
const chars = {},
  pins = [];
const EYE = mat(0x1b2130, { roughness: 0.3 });
const SIT_Y = -0.17;
/* a soft contact shadow under each mascot: grounds them at every level, also with shadows off or under a desk's shadow.
   A plain fade on a floor quad, no sampling, so no noise; it stays out of depth and normals (transparent). */
const footBlob = (() => {
  let g = null,
    m = null;
  return () => {
    if (!m) {
      const F = T.TSL;
      g = new T.PlaneGeometry(0.92, 0.84).rotateX(-Math.PI / 2);
      m = new T.MeshBasicNodeMaterial({ color: 0x243d74, transparent: true, depthWrite: false });
      const d = F.uv().sub(0.5).length();
      m.opacityNode = F.float(1)
        .sub(F.smoothstep(0.06, 0.5, d))
        .mul(0.35)
        .add(
          F.float(1)
            .sub(F.smoothstep(0, 0.26, d))
            .mul(0.18),
        );
      shared.add(m);
    }
    const o = new T.Mesh(g, m);
    o.position.y = 0.014;
    o.renderOrder = 1;
    o.userData.noNav = true;
    return o;
  };
})();
// The head is the top of the body capsule (radius .235, its dome centred .04 below the head group's origin): a point at
// (x, y) on the face, pushed out along the normal by `lift`, facing outwards.
const HEAD_R = 0.235,
  HEAD_DOME_Y = -0.04,
  Z_AXIS = new T.Vector3(0, 0, 1);
function onHead(o, x, y, lift = 0) {
  const dy = Math.max(0, y - HEAD_DOME_Y),
    z = Math.sqrt(Math.max(0, HEAD_R * HEAD_R - x * x - dy * dy));
  const n = new T.Vector3(x, dy, z).normalize();
  o.position.set(x, y, z).addScaledVector(n, lift);
  o.quaternion.setFromUnitVectors(Z_AXIS, n);
  return o;
}
function makeChar(t, k) {
  const root = new T.Group(),
    proc = new T.Group(),
    body = new T.Group();
  root.add(proc);
  proc.add(body);
  people.add(root);
  root.add(footBlob());
  const shirt = toy(t.hue, { roughness: 0.45, clearcoat: 0.55, clearcoatRoughness: 0.2 }); // a soft-gloss vinyl toy, not cloth
  const part = (geo, m, parent, x = 0, y = 0, z = 0) => {
    const o = new T.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const hips = new T.Group();
  hips.position.y = 0.3;
  body.add(hips); // short stubby legs
  const navy = toy(0x26324f, { roughness: 0.82 }),
    dark = mat(0x1d2230, { roughness: 0.55 });
  const legs = [-1, 1].map(sx => {
    const thigh = new T.Group();
    thigh.position.set(sx * 0.1, 0, 0);
    hips.add(thigh);
    part(CG.bThigh, navy, thigh);
    const knee = new T.Group();
    knee.position.y = -0.1;
    thigh.add(knee);
    part(CG.bShin, navy, knee);
    part(CG.bShoe, dark, knee);
    return { thigh, knee };
  });
  const torso = part(CG.bBody, shirt, hips, 0, 0.36, 0); // one round body; the face lives on it
  part(CG.bBelly, navy, hips, 0, 0.1, 0); // work trousers
  part(CG.bBib, navy, hips, 0, 0.26, 0.216);
  part(CG.bPocket, mat(0x34426a, { roughness: 0.8 }), hips, 0, 0.26, 0.233);
  for (const sx of [-1, 1]) {
    const st = part(CG.bStrap, navy, hips, sx * 0.1, 0.36, 0.2);
    st.rotation.x = -0.18;
  }
  if (t.id === 'Michael') part(CG.tie, mat(0x2f5bff), hips, 0, 0.4, 0.232);
  const arms = [-1, 1].map(sx => {
    const sh = new T.Group();
    sh.position.set(sx * 0.245, 0.4, 0);
    hips.add(sh);
    part(CG.bArm, shirt, sh);
    part(CG.bHand, dark, sh);
    return { sh };
  });
  const head = new T.Group();
  head.position.y = 0.56;
  hips.add(head);
  part(CG.bBand, dark, head, 0, 0, 0); // the goggle strap, level with the goggles
  const RIM = mat(0xc9ced8, { roughness: 0.25, metalness: 0.85 }),
    WHITE = mat(0xffffff, { roughness: 0.35 });
  const GLINT = mat(0xffffff, { roughness: 0.2, emissive: 0xffffff, emissiveIntensity: 0.9 }),
    CHEEK = mat(0xff8fa3, { roughness: 0.6 });
  // Face parts sit ON the round head: each is placed on the body's surface at (x, y) in head space and turned to face
  // along the surface normal. (They used to stand on a flat plane in front of the face: from behind and above, the
  // goggle rims and brows poked up over the crown, and in profile the goggles stuck out of the face.)
  const eyes = [];
  for (const sx of [-1, 1]) {
    const g = onHead(new T.Group(), sx * 0.085, 0, 0.004);
    head.add(g);
    part(CG.bRim, RIM, g);
    const w = part(CG.bWhite, WHITE, g);
    const pu = part(CG.bPupil, EYE, g, sx * -0.007, 0, 0.027);
    part(CG.bGlint, GLINT, pu, 0.011, 0.012, 0.02).castShadow = false;
    const br = onHead(part(CG.bBrow, EYE, head), sx * 0.086, 0.1, -0.003);
    br.rotateZ(sx * -0.18); // resting on the goggle rim, half set into the head: never over the crown
    onHead(part(CG.bCheek, CHEEK, head), sx * 0.15, -0.075, 0.002);
    eyes.push(w, pu);
  }
  onHead(part(CG.bMouth, EYE, head), 0, -0.1, 0.002).rotateZ(Math.PI);

  const hit = new T.Mesh(CG.hit, C.hit);
  hit.userData = { agent: t.id };
  root.add(hit);
  const c = {
    id: t.id,
    root,
    proc,
    body,
    hips,
    torso,
    head,
    legs,
    arms,
    hit,
    eyes,
    blinkAt: 0,
    seed: k * 1.7,
    sitY: 0.17,
    top: 1.25,
    bodyR: 0.24, // how wide the body is (a glTF model's own is measured: gltf-characters.js), for keeping people apart
    w: { sit: 0, type: 0, talk: 0, walk: 0, cheer: 0, down: 0, read: 0, sip: 0, wave: 0 },
    tw: { sit: 0, type: 0, talk: 0, walk: 0, cheer: 0, down: 0, read: 0, sip: 0, wave: 0 },
    yaw: 0,
    tyaw: 0,
    yawV: 0, // how fast it is turning (movement.js)
    path: null,
    pi: 0,
    speed: 2,
    go: 0.3, // the share of that speed it has got up to: setting off and slowing to a stop (movement.js)
    onArrive: null,
    dest: null,
    spot: 'desk',
    phase: 0,
    cheerUntil: 0,
    talkUntil: 0,
    sayText: '', // the last thing said, and when: the face mouths it (face.js)
    sayAt: 0,
    face: null, // a glTF character's face rig (face.js)
    life: null, // needs and what they are doing between tasks (life.js); needs: energy, stress, social
    needs: null,
    deskWork: false, // reading up at the desk with no task: typing and reading as at work
    mode: 'rest',
    modeUntil: 0,
    look: 0,
    lookT: 0,
    st: 'idle',
    mixer: null,
    actions: null,
    current: null,
    model: null,
    glb: null,
    // walking among others (see stepAlong, steer, separate) and the squash-and-stretch spring
    vx: 0,
    vz: 0,
    hurry: false,
    prog: null,
    ghostUntil: 0,
    repathAt: 0,
    dodge: {},
    sq: 0,
    sqv: 0,
    moved: false,
    sat: false,
    cheered: false,
    stepN: 0,
    popT: 0,
  };
  const bub = h('div', { class: 'bub' }),
    s = h('span', { class: 's' });
  const tag = h(
    'button',
    { class: 'tag', type: 'button', tabindex: '-1', onclick: () => api.onPick && api.onPick(t.id) },
    h('b', { class: 'nm', text: t.id === 'You' ? 'Bạn' : t.id }),
    h('b', { class: 'ab', text: t.id === 'You' ? 'Bạn' : t.ab }),
    s,
  );
  const quest = h('div', { class: 'quest', text: '!', hidden: true });
  const el = h(
    'div',
    { class: 'pin agent', 'data-st': 'idle', style: `--c:${t.hue}` },
    h('div', { class: 'in' }, quest, bub, tag),
  );
  pinsEl.append(el);
  c.pin = {
    el,
    bub,
    s,
    quest,
    z0: 500,
    x: 0,
    y: 0,
    depth: 0,
    timer: 0,
    pos: out => out.set(c.root.position.x, c.root.position.y + (c.top || 1.84) + c.body.position.y, c.root.position.z),
  };
  pins.push(c.pin);
  chars[t.id] = c;
  return c;
}
[...TEAM, YOU].forEach((t, k) => makeChar(t, k));
const ring = new T.Mesh(
  CG.ring,
  new T.MeshBasicMaterial({ color: 0x2f5bff, transparent: true, opacity: 0.95, depthWrite: false }),
);
const hoverRing = new T.Mesh(
  CG.ring,
  new T.MeshBasicMaterial({ color: 0x2f5bff, transparent: true, opacity: 0.4, depthWrite: false }),
);
ring.visible = hoverRing.visible = false;
ring.renderOrder = hoverRing.renderOrder = 3;
fxg.add(ring, hoverRing);

const angLerp = (a, b, t) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};
const DESK_MODES = {
  work: [
    ['type', 58],
    ['read', 22],
    ['glance', 10],
    ['sip', 10],
  ],
  idle: [
    ['rest', 50],
    ['read', 20],
    ['glance', 18],
    ['sip', 12],
  ],
};
function pickMode(c, now) {
  const table = working(c.st) || c.deskWork ? DESK_MODES.work : DESK_MODES.idle;
  let r = Math.random() * 100;
  for (const [m, w] of table) {
    r -= w;
    if (r <= 0) {
      c.mode = m;
      break;
    }
  }
  c.modeUntil = now + 1400 + Math.random() * 6000;
  c.look = c.mode === 'glance' ? (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.4) : 0;
}

export { CG, SIT_Y, angLerp, chars, hoverRing, pickMode, pins, ring };
