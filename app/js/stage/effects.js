/* Office effects: load columns, hand-off routes, flying documents, and the tween list. */
import { REDUCE, clamp, ease, lerp } from '../lib/util.js';
import { CG, chars } from './characters.js';
import { G, T, fxg } from './core.js';
import { seatOf } from './errands.js';
import { wake } from './loop.js';
import { WHO } from '../team/team.js';

const fx = [],
  tweens = [];
const colGeo = new T.CylinderGeometry(0.2, 0.2, 1, 32, 1, true).translate(0, 0.5, 0);
const capGeo = new T.RingGeometry(0.17, 0.23, 32).rotateX(-Math.PI / 2);
const cols = {};
function column(id) {
  if (cols[id]) return cols[id];
  const F = T.TSL,
    uC = F.uniform(new T.Color(WHO[id].hue)),
    uO = F.uniform(0);
  const m = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide });
  m.colorNode = uC;
  m.opacityNode = F.float(0.18)
    .add(F.pow(F.float(1).sub(F.uv().y), 1.4).mul(0.62))
    .mul(uO);
  m.uniforms = { color: uC, opacity: uO };
  const mesh = new T.Mesh(colGeo, m),
    capM = new T.MeshBasicMaterial({ color: WHO[id].hue, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide });
  const cap = new T.Mesh(capGeo, capM),
    base = new T.Mesh(capGeo, capM);
  mesh.renderOrder = cap.renderOrder = base.renderOrder = 4;
  fxg.add(mesh, cap, base);
  mesh.visible = cap.visible = base.visible = false;
  return (cols[id] = { mesh, cap, base, h: 0.05, th: 0.05, op: 0, top: 0 });
}
function columnSpot(id) {
  const a = seatOf(id),
    fx0 = Math.sin(a.yaw || 0),
    fz0 = Math.cos(a.yaw || 0);
  return { x: a.x + fx0 * 0.45 + fz0 * 0.98, z: a.z + fz0 * 0.45 - fx0 * 0.98 };
}
function setColumn(id, frac, st) {
  if (!G.office) return;
  const c = column(id),
    p = columnSpot(id);
  c.mesh.position.set(p.x, G.floorY, p.z);
  c.cap.position.set(p.x, G.floorY + c.h, p.z);
  c.base.position.set(p.x, G.floorY + 0.02, p.z);
  if (frac == null) c.top = 0;
  else {
    c.top = 0.85;
    c.th = 0.25 + 2.1 * clamp(frac, 0, 1);
  }
  const hex = st === 'done' ? '#0aac23' : st === 'error' ? '#dc3c3d' : WHO[id].hue;
  c.mesh.material.uniforms.color.value.set(hex);
  c.cap.material.color.set(hex);
  wake();
}
function animateColumns(dt) {
  let busy = false;
  for (const id in cols) {
    const c = cols[id],
      k = 1 - Math.exp(-dt * 4);
    const nh = c.h + (c.th - c.h) * k,
      no = c.op + (c.top - c.op) * k;
    if (Math.abs(nh - c.h) > 0.002 || Math.abs(no - c.op) > 0.004) busy = true;
    c.h = nh;
    c.op = no;
    c.mesh.scale.y = Math.max(0.01, c.h);
    c.mesh.material.uniforms.opacity.value = c.op;
    c.cap.material.opacity = c.op;
    c.cap.position.y = G.floorY + c.h;
    c.mesh.visible = c.cap.visible = c.base.visible = c.op > 0.01;
  }
  return busy;
}
/* A ribbon's material: a dashed line that runs along it. Spent ones are kept and reused, colour and all set afresh: each new
   material is a shader built while the frame waits. */
const ribbonMats = [],
  dotMats = [];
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
  const m = ribbonMats.pop() || ribbonMat();
  m.uniforms.color.value.set(hex);
  m.uniforms.time.value = m.uniforms.opacity.value = 0;
  const mesh = new T.Mesh(g, m);
  mesh.renderOrder = 2;
  fxg.add(mesh);
  const dotGeo = new T.CircleGeometry(0.16, 24).rotateX(-Math.PI / 2),
    dotM = dotMats.pop() || new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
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
      dotGeo.dispose();
      ribbonMats.push(m); // kept for the next one: its shader is built already
      dotMats.push(dotM);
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
/* The parcel's material, one per colour and kept: a new material is a new shader to build, and building one on the GPU
   stalls the frame it first shows in (a hitch each time work changes hands). There are only the team's colours. */
const packets = new Map();
function packetMat(hex, glow = 0.5) {
  const k = hex + ':' + glow;
  if (!packets.has(k))
    packets.set(
      k,
      new T.MeshStandardMaterial({ color: 0xffffff, emissive: new T.Color(hex), emissiveIntensity: glow, roughness: 0.5 }),
    );
  return packets.get(k);
}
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
        p = along(pts, ease(k) * r.len);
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
        e = ease(k);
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

export { animateColumns, cols, flyDoc, fx, handoff, setColumn, tweens };
