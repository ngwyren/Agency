/* Office effects: hand-off routes, flying documents, and the list of the view's moves under way (camera.js). */
import { REDUCE, clamp, glide, lerp } from '../lib/util.js';
import { CG, chars } from './characters.js';
import { G, T, fxg } from './core.js';
import { seatOf } from './errands.js';
import { wake } from './loop.js';
import { mat } from './materials.js';
import { WHO } from '../team/team.js';

const fx = [],
  tweens = [];
/* A ribbon's material: a dashed line that runs along it. Spent ones are kept and reused, colour and all set afresh: each new
   material is a shader built while the frame waits. */
const ribbonMats = []; // [ribbon, end dots] material pairs
const dotGeo = new T.CircleGeometry(0.16, 24).rotateX(-Math.PI / 2); // the dot at each end, one shape for all
function ribbonMat() {
  const F = T.TSL,
    uC = F.uniform(new T.Color()),
    uT = F.uniform(0),
    uO = F.uniform(0),
    u = F.uv();
  const m = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide });
  const dash = F.step(0.45, F.fract(u.x.sub(uT.mul(1.8)).div(0.6))),
    edge = F.smoothstep(0, 0.2, u.y).mul(F.float(1).sub(F.smoothstep(0.8, 1, u.y)));
  m.colorNode = uC;
  m.opacityNode = F.mix(0.35, 1, dash).mul(edge).mul(uO);
  m.uniforms = { color: uC, time: uT, opacity: uO };
  return m;
}
function ribbon(pts, hex) {
  const pos = [],
    uv = [],
    idx = [];
  let acc = 0;
  const w = 0.13;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i],
      q = pts[Math.min(i + 1, pts.length - 1)],
      o = pts[Math.max(i - 1, 0)];
    let dx = q.x - o.x,
      dz = q.z - o.z;
    const L = Math.hypot(dx, dz) || 1;
    dx /= L;
    dz /= L;
    if (i) acc += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    pos.push(p.x - (dz * w) / 2, G.floorY + 0.03, p.z + (dx * w) / 2, p.x + (dz * w) / 2, G.floorY + 0.03, p.z - (dx * w) / 2);
    uv.push(acc, 0, acc, 1);
    if (i) {
      const a = (i - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const [m, dotM] = ribbonMats.pop() || [
    ribbonMat(),
    new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  ];
  m.uniforms.color.value.set(hex);
  m.uniforms.time.value = m.uniforms.opacity.value = 0;
  const mesh = new T.Mesh(g, m);
  mesh.renderOrder = 2;
  fxg.add(mesh);
  dotM.color.set(hex);
  dotM.opacity = 0;
  const dots = [pts[0], pts[pts.length - 1]].map(p => {
    const d = new T.Mesh(dotGeo, dotM);
    d.position.set(p.x, G.floorY + 0.035, p.z);
    d.renderOrder = 2;
    fxg.add(d);
    return d;
  });
  return {
    mesh,
    dots,
    dotM,
    len: acc,
    dispose() {
      fxg.remove(mesh, ...dots);
      g.dispose();
      ribbonMats.push([m, dotM]); // kept for the next one: its shader is built already
    },
  };
}
function along(pts, d) {
  for (let i = 1; i < pts.length; i++) {
    const L = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    if (d <= L || i === pts.length - 1) {
      const t = L ? clamp(d / L, 0, 1) : 1;
      return { x: lerp(pts[i - 1].x, pts[i].x, t), z: lerp(pts[i - 1].z, pts[i].z, t) };
    }
    d -= L;
  }
  return pts[pts.length - 1];
}
/* The parcel's material, one per colour from the shared cache: a new material is a new shader to build, and building one on
   the GPU stalls the frame it first shows in (a hitch each time work changes hands). There are only the team's colours. */
const packetMat = (hex, glow = 0.5) => mat(0xffffff, { emissive: hex, emissiveIntensity: glow, roughness: 0.5 });
function handoff(from, to, hex) {
  if (!G.office || REDUCE || from === to) return Promise.resolve();
  const a = seatOf(from),
    b = seatOf(to);
  const pts = G.nav ? G.nav.path({ x: a.x, z: a.z }, { x: b.x, z: b.z }, true) : [a, b];
  const r = ribbon(pts, hex || WHO[from].hue);
  const pk = new T.Mesh(CG.packet, packetMat(hex || WHO[from].hue));
  pk.castShadow = true;
  fxg.add(pk);
  const t0 = performance.now(),
    travel = clamp(r.len / 7, 1.2, 2.6) * 1000,
    hold = 2600;
  return new Promise(res => {
    let arrived = false;
    fx.push(now => {
      const e = now - t0;
      r.mesh.material.uniforms.time.value = e / 1000;
      const op = e < 300 ? e / 300 : e > travel + hold ? Math.max(0, 1 - (e - travel - hold) / 600) : 1;
      r.mesh.material.uniforms.opacity.value = op * 0.9;
      r.dotM.opacity = op;
      const k = clamp(e / travel, 0, 1),
        p = along(pts, glide(k) * r.len);
      pk.position.set(p.x, G.floorY + 0.32 + Math.sin(k * Math.PI) * 0.25, p.z);
      pk.rotation.y = e / 400;
      pk.visible = k < 1;
      if (k >= 1 && !arrived) {
        arrived = true;
        res();
      }
      if (e > travel + hold + 650) {
        r.dispose();
        fxg.remove(pk);
        return false;
      }
      return true;
    });
    wake();
  });
}
function headPos(id, out) {
  const c = chars[id];
  return out.set(c.root.position.x, c.root.position.y + 1.4 + c.body.position.y, c.root.position.z);
}
function flyDoc(from, to, hex) {
  if (!G.office || REDUCE) return Promise.resolve();
  const a = headPos(from, new T.Vector3()),
    b = headPos(to, new T.Vector3()),
    arc = 1.3 + a.distanceTo(b) * 0.07,
    ms = 1100 + a.distanceTo(b) * 25,
    t0 = performance.now();
  const m = new T.Mesh(CG.packet, packetMat(hex || '#2f5bff', 0.45));
  m.castShadow = true;
  fxg.add(m);
  return new Promise(res => {
    fx.push(now => {
      const k = clamp((now - t0) / ms, 0, 1),
        e = glide(k);
      m.position.lerpVectors(a, b, e);
      m.position.y += Math.sin(Math.PI * e) * arc;
      m.rotation.y = e * 5;
      m.rotation.z = Math.sin(e * Math.PI) * 0.4;
      if (k >= 1) {
        fxg.remove(m);
        res();
        return false;
      }
      return true;
    });
    wake();
  });
}

export { flyDoc, fx, handoff, tweens };
