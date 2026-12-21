/* Seats: rays against the office mesh so people sit clear of the backrest; what is under a point; fitting a spot. */
import { atRest } from './chairs.js';
import { G, T, world } from './core.js';
import { castRay } from './rays.js';

/* seating collision: find the chair's backrest with rays against the real office mesh, and sit far enough forward
   that the round body clears it (and never so far that it reaches the desk edge). Cached per seat. */
const seatCache = new Map(),
  rc = new T.Raycaster(),
  rcO = new T.Vector3(),
  rcD = new T.Vector3();
// Rays test the streamed furniture through its stand-ins (layer 2, SHADOW_LAYER below): they hold every copy, while the drawn
// copies change with the view. Click boxes are skipped. The rays themselves are rays.js's: three's own arithmetic, without
// the triangles a ray never comes near (three alone took a tenth of a second to find which way one chair faces).
rc.layers.enable(2);
const realMesh = o => o.isMesh && !o.userData.stream && o.material && o.material.visible !== false,
  solidMesh = o => realMesh(o) && !(o.material.transparent && o.material.opacity < 0.5),
  real = h => realMesh(h.object);
function rayDist(x, y, z, dx, dz, far, near) {
  const hit = castRay(world, rc.layers, x, y, z, dx, 0, dz, near || 0, far, solidMesh);
  return hit ? hit.distance : Infinity;
}
// what is under a point: the distance down to the first surface (glass counts), skipping one streamed copy (the thing itself)
function rayDown(x, y, z, far, model, index) {
  const skip = model ? (o, i) => o.userData.shadowOf === model && i === index : null,
    hit = castRay(world, rc.layers, x, y, z, 0, -1, 0, 0, far, realMesh, skip);
  return hit ? { d: hit.distance, on: hit.object.userData.shadowOf || hit.object.name || 'office' } : null;
}
/* Where on a seat the body goes: how far forward of the seat's point (off, metres, clear of the backrest), how high the
   top of the seat is there (top, metres above the floor; null when no seat is found under it) and whether the seat is
   deep. A glTF character's sitting clip is made for one chair height; the top lets it sit down onto a low sofa or up onto
   a bar stool instead of hovering over the one or sinking into the other. Cached per seat and body width. */
function seatAt(c, x, z, yaw) {
  const R = c.bodyR || 0.24,
    key = x.toFixed(2) + ',' + z.toFixed(2) + ',' + R.toFixed(2); // per body width: a wider body sits further forward
  if (seatCache.has(key)) return seatCache.get(key);
  return atRest(() => measureSeat(key, R, x, z, yaw)); // with every chair in its place (chairs.js)
}
function measureSeat(key, R, x, z, yaw) {
  world.updateMatrixWorld(true);
  const fx = Math.sin(yaw),
    fz = Math.cos(yaw),
    y0 = G.floorY;
  let back = Infinity,
    front = Infinity;
  for (const h of [0.7, 0.8, 0.95, 1.1])
    back = Math.min(back, rayDist(x + fx * 0.05, y0 + h, z + fz * 0.05, -fx, -fz, 0.8) - 0.05); // backrest (above the armrests)
  for (const h of [0.66, 0.8]) front = Math.min(front, rayDist(x, y0 + h, z, fx, fz, 1.2, 0.15)); // desk edge ahead, past the chair's own parts
  let off = 0;
  if (back > -0.2 && back < 0.6) off = Math.max(0, R + 0.03 - back); // push the body forward until it clears the backrest
  off = Math.min(off, Math.max(0, front - R - 0.03), 0.3);
  // the seat's top under the middle of the body: the lowest of a few rays (a ray that lands on an armrest or the front rail
  // reads too high), and only a height a seat can have
  let top = null;
  for (const [a, b] of [
    [0, 0],
    [0.06, 0],
    [-0.06, 0],
    [0, 0.06],
  ]) {
    const px = x + fx * (off + b) + fz * a,
      pz = z + fz * (off + b) - fx * a,
      h = rayDown(px, y0 + 1, pz, 1);
    const t = h ? 1 - h.d : null;
    if (t != null && t > 0.2 && t < 0.7 && (top == null || t < top)) top = t;
  }
  // deep: how far the cushion runs on in front of the middle of the body (edge, metres, measured to a quarter metre: that is
  // all deep needs). On a sofa or an armchair short legs lie out along it; on a chair, whose seat ends under the body, they
  // hang over the edge. Low seats only (a desk chair sits at 0.5 m and up)
  let edge = 0;
  if (top != null && top < 0.5)
    for (let k = 1; k <= 5; k++) {
      const a = off + 0.05 * k,
        h = rayDown(x + fx * a, y0 + 1, z + fz * a, 1);
      if (!h || Math.abs(1 - h.d - top) > 0.06) break;
      edge = 0.05 * k;
    }
  // lounge seats only: low (a desk chair sits at 0.5 m and up) with a cushion running a quarter metre on
  const r = { off, top, edge, deep: edge >= 0.25 && top < 0.5 };
  seatCache.set(key, r);
  return r;
}
// a person takes a seat (or none): how far forward and how high, for the pose
function takeSeat(c, d) {
  const s = d && d.sit ? seatAt(c, d.x, d.z, d.yaw || 0) : null;
  c.seatOff = s ? s.off : 0;
  c.seatTop = s ? s.top : null;
  c.seatDeep = !!(s && s.deep);
  // where that is: for fitting the body to the seat (seatfit.js), and for taking it again should the body change
  c.seat = s ? { x: d.x, z: d.z, yaw: d.yaw || 0, sit: true, key: d.x.toFixed(2) + ',' + d.z.toFixed(2) } : null;
}
function arrive(c) {
  const done = c.onArrive,
    d = c.dest;
  c.path = null;
  c.onArrive = null;
  if (d) {
    // someone taking a chair that moves stands in front of it and sits once turned round (chairs.js); so does someone
    // taking a seat that stays where it is, where there is floor in front of it (perch.js)
    const u = c.perch,
      chair = c.ch && c.ch.phase === 'in',
      front = chair || (!!u && u.stage === 'in' && u.dest === d);
    if (!front) {
      c.root.position.x = d.x;
      c.root.position.z = d.z;
    }
    if (d.yaw != null) c.tyaw = d.yaw;
    c.tw.sit = d.sit && !front ? 1 : 0;
    c.spot = d.spot || 'free';
    takeSeat(c, d);
    if (front && !chair) {
      c.via = null;
      u.stage = c.seat ? 'turn' : 'none'; // (no seat found there after all: they stand)
      u.key = c.seat ? c.seat.key : '';
    }
  }
  if (done) done(true);
}
/* a standing spot must be floor. One that lands on a chair, a stool or a sofa (a top 0.3 to 0.62 m up) becomes a seat:
   sit there, facing away from the backrest. One inside anything else (a table, a cabinet) moves to the nearest free floor.
   So nobody ever stands inside a chair, and any chair a walk ends at gets sat on. */
function seatYaw(x, z, pref, own) {
  /* The way to face on a seat: the way the seat itself faces (own: a piece of furniture's front is its own +z), where a
     backrest is behind that way; else the backrest nearest behind, of sixteen ways round (none found: as asked). The
     nearest alone can be an armrest: on a wide low armchair that sat people sideways. */
  const y0 = G.floorY,
    behind = (yaw, low) => {
      const fx = Math.sin(yaw),
        fz = Math.cos(yaw);
      let back = Infinity;
      for (const hh of low ? [0.6, 0.72, 0.88] : [0.72, 0.88])
        for (const w of low ? [0, 0.14, -0.14] : [0])
          back = Math.min(back, rayDist(x + fx * 0.05 + fz * w, y0 + hh, z + fz * 0.05 - fx * w, -fx, -fz, 0.8));
      return back;
    };
  // (its own way is looked at lower and wider: a sofa's back can be low, and split between two cushions)
  if (own != null && behind(own, true) < 0.6) return own;
  let best = pref || 0,
    bestBack = 0.55;
  for (let k = 0; k < 16; k++) {
    const yaw = (k / 16) * Math.PI * 2,
      back = behind(yaw);
    if (back < bestBack - 0.02) {
      bestBack = back;
      best = yaw;
    }
  }
  return best;
}
function fitSpot(d) {
  // A low desk or coffee table has the height of a seat. In a standing office it is always an obstacle.
  if (d && d.sit && G.standing) d = { ...d, sit: false };
  if (!d || d.sit || !G.nav || !G.office || G.nav.isOpen(d.x, d.z)) return d;
  world.updateMatrixWorld(true);
  const h = rayDown(d.x, G.floorY + 1.3, d.z, 1.3),
    top = h ? 1.3 - h.d : 0;
  if (!G.standing && top > 0.3 && top < 0.62) return { ...d, sit: true, yaw: seatYaw(d.x, d.z, d.yaw) };
  const cell = G.nav.nearestFree(...G.nav.cellOf(d));
  if (!cell) return d;
  const p = G.nav.centre(...cell);
  return { ...d, x: p.x, z: p.z, yaw: Math.atan2(d.x - p.x, d.z - p.z) };
}

export { arrive, fitSpot, rayDist, rayDown, rc, rcD, rcO, real, realMesh, seatAt, seatCache, seatYaw, takeSeat };
