/* The people: each one's rig (moved by movement.js, worn by the glTF model: gltf-characters.js), name tag, selection rings,
   idle modes at the desk. There is no built-in body any more: what is seen is the crew model from scene/scene.json. */
import { h } from '../lib/dom.js';
import { T, api, fxg, people, pinsEl } from './core.js';
import { C, shared } from './materials.js';
import { working } from '../state.js';
import { TEAM, YOU } from '../team/team.js';

const CG = {
  hit: new T.CylinderGeometry(0.42, 0.42, 1.8, 10).translate(0, 0.9, 0),
  ring: new T.RingGeometry(0.46, 0.56, 48).rotateX(-Math.PI / 2),
  sheet: new T.BoxGeometry(0.21, 0.006, 0.29),
  packet: new T.BoxGeometry(0.24, 0.05, 0.3),
};
const chars = {},
  pins = [];
const SIT_Y = -0.17;
/* a soft contact shadow under each person: grounds them at every level, also with shadows off or under a desk's shadow.
   A plain fade on a floor quad, no sampling, so no noise; it stays out of depth and normals (transparent). The darker part
   right under each boot is a second fade that goes with the boot (tread). */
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
        .mul(0.33);
      shared.add(m);
    }
    const o = new T.Mesh(g, m);
    o.position.y = 0.014;
    o.renderOrder = 1;
    o.userData.noNav = true;
    return o;
  };
})();
/* Under each boot: dark and tight while it stands, wide and faint as it lifts. One instanced draw for all the boots. */
const TREADS = 24,
  LIFT = 0.075, // metres off the floor at which a boot's own shadow is gone
  treadM = new T.Matrix4(),
  treadP = new T.Vector3();
let treads = null,
  worn = 0;
function tread(c) {
  if (!c.feet || !c.feet[0] || !c.feet[1]) return;
  if (!treads) {
    const F = T.TSL,
      g = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      m = new T.MeshBasicNodeMaterial({ color: 0x1b3470, transparent: true, depthWrite: false });
    g.setAttribute('press', new T.InstancedBufferAttribute(new Float32Array(TREADS), 1).setUsage(T.DynamicDrawUsage));
    m.opacityNode = F.float(1)
      .sub(F.smoothstep(0.12, 0.5, F.uv().sub(0.5).length()))
      .mul(F.attribute('press', 'float'));
    treads = new T.InstancedMesh(g, m, TREADS);
    treads.frustumCulled = false;
    treads.renderOrder = 1;
    treads.userData.noNav = true;
    treads.count = 0;
    people.add(treads);
  }
  if (c.tread === undefined) {
    if (worn + 2 > TREADS) return;
    c.tread = worn;
    c.treadLow = [Infinity, Infinity];
    treads.count = worn += 2;
  }
  const press = treads.geometry.attributes.press;
  for (let i = 0; i < 2; i++) {
    c.feet[i].updateWorldMatrix(true, false);
    treadP.set(0, 0.03, 0).applyMatrix4(c.feet[i].matrixWorld); // the middle of the boot: half way from the ankle to the toes
    const y = treadP.y - c.root.position.y;
    c.treadLow[i] = Math.min(c.treadLow[i], y);
    const up = Math.min(1, Math.max(0, (y - c.treadLow[i]) / LIFT)),
      s = 0.33 + up * 0.14;
    press.array[c.tread + i] = 0.4 * (1 - up) * (1 - up);
    treads.setMatrixAt(c.tread + i, treadM.makeScale(s, 1, s).setPosition(treadP.x, c.root.position.y + 0.016, treadP.z));
  }
  press.needsUpdate = treads.instanceMatrix.needsUpdate = true;
}
function makeChar(t, k) {
  const root = new T.Group(),
    proc = new T.Group(),
    body = new T.Group();
  root.add(proc);
  proc.add(body);
  people.add(root);
  root.add(footBlob());
  // the rig alone: hips, legs, arms and head groups that movement.js turns; the crew model is posed from its clips
  const hips = new T.Group();
  hips.position.y = 0.3;
  body.add(hips);
  const legs = [-1, 1].map(sx => {
    const thigh = new T.Group();
    thigh.position.set(sx * 0.1, 0, 0);
    hips.add(thigh);
    const knee = new T.Group();
    knee.position.y = -0.1;
    thigh.add(knee);
    return { thigh, knee };
  });
  const torso = new T.Group();
  torso.position.y = 0.36;
  hips.add(torso);
  const arms = [-1, 1].map(sx => {
    const sh = new T.Group();
    sh.position.set(sx * 0.245, 0.4, 0);
    hips.add(sh);
    return { sh };
  });
  const head = new T.Group();
  head.position.y = 0.56;
  hips.add(head);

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
    deskWork: false, // going over their last work with no new task: typing and reading as at work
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
    s = h('span', { class: 's' }),
    tx = h('span', { class: 'tx' }), // what they are saying: the tag grows into a speech bubble (api.js, say)
    pc = h('span', { class: 'pc' }); // per cent of their part of the task, on the glass tag (the progress HUD's twin)
  const tag = h(
    'button',
    { class: 'tag', type: 'button', tabindex: '-1', onclick: () => api.onPick && api.onPick(t.id) },
    h('b', { class: 'nm', text: t.id === 'You' ? 'Bạn' : t.id }),
    h('b', { class: 'ab', text: t.id === 'You' ? 'Bạn' : t.ab }),
    s,
    pc,
    tx,
    h('i', { class: 'pg' }, h('i')),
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
    pc,
    tx,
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

export { CG, SIT_Y, angLerp, chars, hoverRing, pickMode, pins, ring, tread };
