/* Dust at each footfall, confetti when work is done, and the papers in your tray. */
import { clamp } from '../lib/util.js';
import { CG } from './characters.js';
import { G, T, api, fxg, seeded } from './core.js';
import { wake } from './loop.js';
import { mat } from './materials.js';
import { zoneTags } from './pins.js';
import { WHO } from '../team/team.js';

/* small effects (switched in MECH): dust at each footfall, confetti when work is done:
   Two instanced meshes, so a whole team cheering is still two draw calls. Confetti flutters down with drag and a capped fall
   speed, lands flat on the floor or on the desk it falls onto (the walking grid's surface heights), rests, then shrinks away. */
const fxRand = seeded(7),
  fxM = new T.Matrix4(),
  fxQ = new T.Quaternion(),
  fxE = new T.Euler(),
  fxP = new T.Vector3(),
  fxS = new T.Vector3();
const PUFF_N = 48,
  puffs = [];
const puffIM = new T.InstancedMesh(
  new T.IcosahedronGeometry(1, 1),
  new T.MeshBasicNodeMaterial({ color: 0xd6d0c6, transparent: true, depthWrite: false }),
  PUFF_N,
);
puffIM.material.opacityNode = T.TSL.normalView.z.clamp(0, 1).pow(2).mul(0.42); // thins out towards its edge, no hard outline
const CONF_N = 320,
  conf = [],
  CONF_HUES = ['#2f5bff', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#257de0', '#ffffff', '#5a3fd6'].map(x => new T.Color(x));
const confIM = new T.InstancedMesh(new T.PlaneGeometry(0.08, 0.045), new T.MeshBasicMaterial({ side: T.DoubleSide }), CONF_N);
for (let i = 0; i < CONF_N; i++) confIM.setColorAt(i, CONF_HUES[i % CONF_HUES.length]); // colours exist before the first draw
for (const im of [puffIM, confIM]) {
  im.frustumCulled = false;
  im.count = 0;
  im.castShadow = im.receiveShadow = false;
  fxg.add(im);
}
puffIM.renderOrder = 2;
// a puff of dust on the floor at x, z; or, given a height y, of steam that rises by `rise` metres (an angry head)
function puff(x, z, y = null, rise = 0) {
  if (puffs.length >= PUFF_N) puffs.shift();
  if (G.cobalt) puffIM.material.color.set(0xb4caf6); // on the white floor brown dust looks like a stain
  puffs.push({
    x,
    z,
    y,
    rise,
    t: 0,
    life: 0.5 + fxRand() * 0.2,
    s: 0.045 + fxRand() * 0.03,
    dx: (fxRand() - 0.5) * 0.22,
    dz: (fxRand() - 0.5) * 0.22,
  });
}
function confetti(c) {
  const P = c.root.position,
    y = P.y + (c.top || 1.25) + 0.2,
    hues = [new T.Color(WHO[c.id].hue), ...CONF_HUES];
  for (let i = 0; i < 34; i++) {
    if (conf.length >= CONF_N) conf.shift();
    const a = fxRand() * Math.PI * 2,
      r = 0.5 + fxRand() * 1.1;
    conf.push({
      x: P.x,
      y,
      z: P.z,
      vx: Math.cos(a) * r,
      vy: 2.2 + fxRand() * 1.8,
      vz: Math.sin(a) * r,
      rx: fxRand() * 6,
      ry: fxRand() * 6,
      rz: fxRand() * 6,
      sx: (fxRand() - 0.5) * 16,
      sy: (fxRand() - 0.5) * 10,
      sz: (fxRand() - 0.5) * 16,
      ph: fxRand() * 6,
      t: 0,
      landed: 0,
      col: hues[i % hues.length],
    });
  }
  wake(5000);
}
function sprinkle(dt) {
  if (!puffs.length && !conf.length) {
    puffIM.count = confIM.count = 0;
    return false;
  }
  for (let i = puffs.length - 1; i >= 0; i--) if ((puffs[i].t += dt) >= puffs[i].life) puffs.splice(i, 1);
  let n = 0;
  for (const p of puffs) {
    const k = p.t / p.life,
      s = p.s * (1 + k * 1.6) * (1 - k * k); // swells, then thins away
    fxP.set(p.x + p.dx * k, p.y == null ? G.floorY + 0.03 + k * 0.07 : p.y + k * p.rise, p.z + p.dz * k);
    fxS.set(s, s * 0.6, s);
    puffIM.setMatrixAt(n++, fxM.compose(fxP, fxQ.identity(), fxS));
  }
  puffIM.count = n;
  if (n) puffIM.instanceMatrix.needsUpdate = true;
  const floor = G.floorY + 0.004,
    nav = G.nav,
    B = G.bounds;
  n = 0;
  for (let i = conf.length - 1; i >= 0; i--) {
    const p = conf[i];
    p.t += dt;
    if (p.t > 9 || (p.landed && p.t > p.landed + 2.8)) conf.splice(i, 1);
  }
  for (const p of conf) {
    if (!p.landed) {
      const drag = Math.exp(-dt * 1.8),
        py = p.y;
      p.vx *= drag;
      p.vz *= drag;
      p.vy = Math.max(p.vy - 7 * dt, -1.1); // paper: slows quickly and drifts down
      p.x = clamp(p.x + (p.vx + Math.sin(p.t * 5 + p.ph) * 0.25) * dt, B.min.x + 0.1, B.max.x - 0.1);
      p.z = clamp(p.z + (p.vz + Math.cos(p.t * 4 + p.ph) * 0.25) * dt, B.min.z + 0.1, B.max.z - 0.1);
      p.y += p.vy * dt;
      p.rx += p.sx * dt;
      p.ry += p.sy * dt;
      p.rz += p.sz * dt;
      const top = nav ? nav.surface(p.x, p.z) + 0.004 : floor;
      if (p.vy < 0 && (p.y <= floor || (top > floor + 0.05 && py >= top && p.y <= top))) {
        p.y = p.y <= floor ? floor : top;
        p.landed = p.t;
        p.rx = -Math.PI / 2;
        p.ry = 0;
      }
    }
    const s = p.landed ? clamp(1 - (p.t - p.landed - 2.2) / 0.6, 0, 1) : 1;
    fxP.set(p.x, p.y, p.z);
    fxS.set(s, s, s);
    fxQ.setFromEuler(fxE.set(p.rx, p.ry, p.rz));
    confIM.setMatrixAt(n, fxM.compose(fxP, fxQ, fxS));
    confIM.setColorAt(n, p.col);
    n++;
  }
  confIM.count = n;
  if (n) {
    confIM.instanceMatrix.needsUpdate = true;
    confIM.instanceColor.needsUpdate = true;
  }
  return true;
}
const SHEET_M = [mat(0xffffff, { roughness: 0.9 }), mat(0xeef2ff, { roughness: 0.9 })];
function inbox(n) {
  api.lastInbox = n;
  G.sheets.forEach(s => fxg.remove(s));
  G.sheets = [];
  if (G.trayPos)
    for (let i = 0; i < Math.min(n, 6); i++) {
      const s = new T.Mesh(CG.sheet, SHEET_M[i % 2]);
      s.position.set(G.trayPos.x, G.trayPos.y + 0.012 + i * 0.008, G.trayPos.z);
      s.rotation.y = ((i % 3) - 1) * 0.08;
      s.castShadow = true;
      fxg.add(s);
      G.sheets.push(s);
    }
  const z = zoneTags.find(p => p.key === 'you');
  if (z) {
    z.live.textContent = n ? `${n} chờ duyệt` : '';
    z.live.className = 'live warn';
  }
  wake();
}

export { conf, confetti, inbox, puff, puffs, sprinkle };
