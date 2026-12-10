/* Seats: rays against the office mesh so people sit clear of the backrest; what is under a point; fitting a spot. */
import { G, T, world } from './core.js';

/* seating collision: find the chair's backrest with rays against the real office mesh, and sit far enough forward
   that the round body clears it (and never so far that it reaches the desk edge). Cached per seat. */
const seatCache = new Map(),
  rc = new T.Raycaster(),
  rcO = new T.Vector3(),
  rcD = new T.Vector3();
// Rays test the streamed furniture through its stand-ins (layer 2, SHADOW_LAYER below): they hold every copy, while the drawn
// copies change with the view (and an instanced mesh keeps the bounding sphere of its first ray). Click boxes are skipped.
rc.layers.enable(2);
const real = h => h.object.isMesh && !h.object.userData.stream && h.object.material && h.object.material.visible !== false;
const solid = h => real(h) && !(h.object.material.transparent && h.object.material.opacity < 0.5);
function rayDist(x, y, z, dx, dz, far, near) {
  rcO.set(x, y, z);
  rcD.set(dx, 0, dz).normalize();
  rc.set(rcO, rcD);
  rc.near = near || 0;
  rc.far = far;
  const hit = rc.intersectObject(world, true).find(solid);
  return hit ? hit.distance : Infinity;
}
// what is under a point: the distance down to the first surface (glass counts), skipping one streamed copy (the thing itself)
function rayDown(x, y, z, far, model, index) {
  rcO.set(x, y, z);
  rc.set(rcO, rcD.set(0, -1, 0));
  rc.near = 0;
  rc.far = far;
  const hit = rc
    .intersectObject(world, true)
    .find(h => real(h) && !(model && h.object.userData.shadowOf === model && h.instanceId === index));
  return hit ? { d: hit.distance, on: hit.object.userData.shadowOf || hit.object.name || 'office' } : null;
}
function seatOffset(c, x, z, yaw) {
  const key = x.toFixed(2) + ',' + z.toFixed(2);
  if (seatCache.has(key)) return seatCache.get(key);
  world.updateMatrixWorld(true);
  const fx = Math.sin(yaw),
    fz = Math.cos(yaw),
    R = c.bodyR || 0.24,
    y0 = G.floorY;
  let back = Infinity,
    front = Infinity;
  for (const h of [0.7, 0.8, 0.95, 1.1])
    back = Math.min(back, rayDist(x + fx * 0.05, y0 + h, z + fz * 0.05, -fx, -fz, 0.8) - 0.05); // backrest (above the armrests)
  for (const h of [0.66, 0.8]) front = Math.min(front, rayDist(x, y0 + h, z, fx, fz, 1.2, 0.15)); // desk edge ahead, past the chair's own parts
  let off = 0;
  if (back > -0.2 && back < 0.6) off = Math.max(0, R + 0.03 - back); // push the body forward until it clears the backrest
  off = Math.min(off, Math.max(0, front - R - 0.03), 0.3);
  seatCache.set(key, off);
  return off;
}
function arrive(c) {
  const done = c.onArrive,
    d = c.dest;
  c.path = null;
  c.onArrive = null;
  if (d) {
    c.root.position.x = d.x;
    c.root.position.z = d.z;
    if (d.yaw != null) c.tyaw = d.yaw;
    c.tw.sit = d.sit ? 1 : 0;
    c.spot = d.spot || 'free';
    c.seatOff = d.sit ? seatOffset(c, d.x, d.z, d.yaw || 0) : 0;
  }
  if (done) done(true);
}
/* a standing spot must be floor. One that lands on a chair, a stool or a sofa (a top 0.3 to 0.62 m up) becomes a seat:
   sit there, facing away from the backrest. One inside anything else (a table, a cabinet) moves to the nearest free floor.
   So nobody ever stands inside a chair, and any chair a walk ends at gets sat on. */
function seatYaw(x, z, pref) {
  // the way to face on a seat: the backrest nearest behind (none found: as asked)
  const y0 = G.floorY;
  let best = pref || 0,
    bestBack = 0.55;
  for (let k = 0; k < 16; k++) {
    const yaw = (k / 16) * Math.PI * 2,
      fx = Math.sin(yaw),
      fz = Math.cos(yaw);
    let back = Infinity;
    for (const hh of [0.72, 0.88]) back = Math.min(back, rayDist(x + fx * 0.05, y0 + hh, z + fz * 0.05, -fx, -fz, 0.8));
    if (back < bestBack - 0.02) {
      bestBack = back;
      best = yaw;
    }
  }
  return best;
}
function fitSpot(d) {
  if (!d || d.sit || !G.nav || !G.office || G.nav.isOpen(d.x, d.z)) return d;
  world.updateMatrixWorld(true);
  const h = rayDown(d.x, G.floorY + 1.3, d.z, 1.3),
    top = h ? 1.3 - h.d : 0;
  if (top > 0.3 && top < 0.62) return { ...d, sit: true, yaw: seatYaw(d.x, d.z, d.yaw) };
  const cell = G.nav.nearestFree(...G.nav.cellOf(d));
  if (!cell) return d;
  const p = G.nav.centre(...cell);
  return { ...d, x: p.x, z: p.z, yaw: Math.atan2(d.x - p.x, d.z - p.z) };
}

export { arrive, fitSpot, rayDist, rayDown, rc, rcD, rcO, real, seatCache, seatOffset, seatYaw };
