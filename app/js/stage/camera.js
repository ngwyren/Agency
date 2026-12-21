/* Framing and camera moves: fit the office in the free part of the screen, reset, rotate, zoom, focus on a person. */
import { REDUCE, clamp, ease, lerp } from '../lib/util.js';
import { chars } from './characters.js';
import { G, T, api, camera, canvas, controls, v3, v3b } from './core.js';
import { tweens } from './effects.js';
import { wake } from './loop.js';

function freeRect() {
  return api.freeRect ? api.freeRect() : { x: 0, y: 0, w: canvas.clientWidth, h: canvas.clientHeight };
}
function measureExtent() {
  camera.updateMatrixWorld();
  const inv = camera.matrixWorldInverse,
    tg = v3b.copy(controls.target).applyMatrix4(inv);
  const b = G.bounds;
  let ex = 1,
    ey = 1;
  for (const x of [b.min.x, b.max.x])
    for (const y of [G.floorY, Math.min(b.max.y, G.floorY + 3.2)])
      for (const z of [b.min.z, b.max.z]) {
        v3.set(x, y, z).applyMatrix4(inv);
        ex = Math.max(ex, Math.abs(v3.x - tg.x) * 2);
        ey = Math.max(ey, Math.abs(v3.y - tg.y) * 2);
      }
  G.ext = { x: ex, y: ey };
}
function layoutCamera() {
  const W = Math.max(1, canvas.clientWidth),
    H = Math.max(1, canvas.clientHeight),
    f = freeRect();
  if (!G.fc) G.fc = { x: f.x + f.w / 2, y: f.y + f.h / 2, w: f.w, h: f.h };
  const fx0 = G.fc.x,
    fy0 = G.fc.y;
  G.unit = Math.max(G.ext.x / Math.max(160, G.fc.w), G.ext.y / Math.max(140, G.fc.h)) * 1.06;
  const fullW = 2 * Math.max(fx0, W - fx0),
    fullH = 2 * Math.max(fy0, H - fy0);
  camera.left = (-fullW / 2) * G.unit;
  camera.right = (fullW / 2) * G.unit;
  camera.top = (fullH / 2) * G.unit;
  camera.bottom = (-fullH / 2) * G.unit;
  camera.setViewOffset(fullW, fullH, fullW / 2 - fx0, fullH / 2 - fy0, W, H);
  camera.updateProjectionMatrix();
  controls.panSpeed = W / fullW;
}
let fcTarget = null; // where the framing (G.fc) is easing to, when the panels around the office move
function layoutView(instant) {
  const f = freeRect(),
    t = { x: f.x + f.w / 2, y: f.y + f.h / 2, w: f.w, h: f.h };
  if (!G.fc || instant || REDUCE) {
    G.fc = t;
    fcTarget = null;
    layoutCamera();
    wake();
    return;
  }
  fcTarget = t;
  wake();
}
// one frame of easing the framing towards fcTarget; true while it moves
function stepFraming(dt) {
  if (!fcTarget) return false;
  const k = 1 - Math.exp(-dt * 10);
  for (const key of ['x', 'y', 'w', 'h']) G.fc[key] = lerp(G.fc[key], fcTarget[key], k);
  if (
    Math.abs(G.fc.x - fcTarget.x) < 0.5 &&
    Math.abs(G.fc.y - fcTarget.y) < 0.5 &&
    Math.abs(G.fc.w - fcTarget.w) < 1 &&
    Math.abs(G.fc.h - fcTarget.h) < 1
  ) {
    G.fc = fcTarget;
    fcTarget = null;
  }
  layoutCamera();
  return true;
}
function tween(ms, fn, done, curve) {
  tweens.push({ t0: performance.now(), ms: REDUCE ? 1 : ms, fn, done, curve: curve || ease });
  wake();
}
function resetView(animate, opening = false) {
  const tgt = G.center.clone();
  tgt.y = G.floorY + (G.cobalt ? 1.15 : 0.5);
  // The first view frames the team. Home, 0 and a double right click always show the entire plan.
  const off = new T.Vector3().setFromSphericalCoords(60, G.cobalt ? 1.07 : 0.99, Math.PI / 4);
  const apply = () => {
    controls.target.copy(tgt);
    camera.position.copy(tgt).add(off);
    camera.zoom = 1;
    camera.lookAt(tgt);
    measureExtent();
    if (opening) {
      const staff = G.zoneCenter.staff || G.center;
      controls.target.set(staff.x - 1.49, G.floorY + 1, staff.z - 1.34);
      camera.position.setFromSphericalCoords(60, 1.15, 0.775).add(controls.target);
      camera.lookAt(controls.target);
      camera.zoom = 2.14;
    }
    layoutCamera();
    controls.update();
  };
  G.follow = null;
  if (!animate) {
    apply();
    wake();
    return;
  }
  const t0 = controls.target.clone(),
    p0 = camera.position.clone(),
    z0 = camera.zoom,
    p1 = tgt.clone().add(off);
  tween(
    650,
    k => {
      controls.target.lerpVectors(t0, tgt, k);
      camera.position.lerpVectors(p0, p1, k);
      camera.zoom = lerp(z0, 1, k);
      camera.updateProjectionMatrix();
      camera.lookAt(controls.target);
    },
    apply,
  );
}
function rotateView(dir) {
  if (!G.office) return;
  const off = camera.position.clone().sub(controls.target),
    sph = new T.Spherical().setFromVector3(off),
    from = sph.theta,
    to = from + (dir * Math.PI) / 4;
  tween(450, k => {
    sph.theta = lerp(from, to, k);
    off.setFromSpherical(sph);
    camera.position.copy(controls.target).add(off);
    camera.lookAt(controls.target);
  });
}
function zoomBy(f) {
  if (!G.office) return;
  const z0 = camera.zoom,
    z1 = clamp(z0 * f, controls.minZoom, controls.maxZoom);
  tween(260, k => {
    camera.zoom = lerp(z0, z1, k);
    camera.updateProjectionMatrix();
  });
}
function focusOn(id) {
  const c = chars[id];
  if (!c || !G.office) return;
  const t0 = controls.target.clone(),
    off = camera.position.clone().sub(controls.target),
    z0 = camera.zoom,
    z1 = Math.max(z0, 2.2);
  tween(
    950,
    k => {
      controls.target.set(lerp(t0.x, c.root.position.x, k), lerp(t0.y, G.floorY + 0.8, k), lerp(t0.z, c.root.position.z, k));
      camera.position.copy(controls.target).add(off);
      camera.zoom = lerp(z0, z1, k);
      camera.updateProjectionMatrix();
    },
    () => {
      G.follow = id;
    },
    k => 1 - (1 - k) ** 3,
  );
}
controls.addEventListener('start', () => {
  G.follow = null;
  tweens.length = 0;
  wake(4000);
});
controls.addEventListener('change', () => {
  if (!G.office) return;
  const b = G.bounds,
    t = controls.target;
  const cx = clamp(t.x, b.min.x - 1, b.max.x + 1),
    cz = clamp(t.z, b.min.z - 1, b.max.z + 1);
  if (cx !== t.x || cz !== t.z) {
    camera.position.x += cx - t.x;
    camera.position.z += cz - t.z;
    t.x = cx;
    t.z = cz;
  }
  wake();
});

export { focusOn, layoutView, resetView, rotateView, stepFraming, zoomBy };
