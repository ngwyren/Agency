/* Break spots as smart objects, the way Unreal's Smart Objects work: each spot in the office says what it is for (a
   coffee, a rest, a bite, a browse; team/life.js PLACE_KINDS), and is claimed by one person at a time, so two people never
   head for the same chair. The spots are the office's POI_ markers and every chair, stool and sofa seat that is nobody's
   desk or meeting seat. */
import { G, world } from './core.js';
import { seatYaw } from './seating.js';
import { NOT_FOR_BREAKS, PLACE_KINDS } from '../team/life.js';

/* Every chair, stool and sofa that is nobody's desk or meeting seat is somewhere to sit on a break (sofas take two). Which
   way each faces is found with rays against the furniture's stand-ins, so the list is worked out again as those arrive and
   then kept: finer furniture loading later (every zoom asks for some) changes nothing a ray meets. It used to be worked
   out on every call for as long as anything was loading, which stopped the office for a second at a time. */
const SEAT = /chair|sofa|stool|bench|armchair|couch/i; // furniture to sit on
let seatsFor = null,
  seatsAt = -1,
  seatsList = [];
function spareSeats() {
  if (!G.stream || !G.nav) return [];
  const standing = G.stream.standing();
  if (seatsFor === G.stream && seatsAt === standing) return seatsList;
  world.updateMatrixWorld(true);
  const taken = Object.entries(G.anchors)
      .filter(([k]) => /^(SEAT|MEET|STAND)_/.test(k))
      .map(([, a]) => a),
    out = [];
  // the way each piece faces: its own +z
  const facing = new Map(
    (G.stream.copies ? G.stream.copies(k => SEAT.test(k)) : []).map(cp => [
      cp.id + '#' + cp.i,
      Math.atan2(cp.M.elements[8], cp.M.elements[10]),
    ]),
  );
  for (const b of G.stream.boxes()) {
    if (!SEAT.test(b.key)) continue;
    const cx = (b.min[0] + b.max[0]) / 2,
      cz = (b.min[2] + b.max[2]) / 2,
      wx = b.max[0] - b.min[0],
      wz = b.max[2] - b.min[2];
    const spots = Math.max(wx, wz) > 1.6 ? [-0.45, 0.45].map(o => (wx > wz ? [cx + o, cz] : [cx, cz + o])) : [[cx, cz]];
    for (const [x, z] of spots) {
      if (taken.some(a => Math.hypot(a.x - x, a.z - z) < 0.45)) continue;
      out.push({
        key: 'seat:' + b.key,
        x,
        z,
        yaw: seatYaw(x, z, Math.atan2(G.center.x - x, G.center.z - z), facing.get(b.model + '#' + b.i)),
        sit: true,
        fits: b.fits, // the widest body it takes between its arms (half that, metres; none said: any)
      });
    }
  }
  seatsFor = G.stream;
  seatsAt = standing;
  seatsList = out;
  return out;
}

// the zone a point lies in: the nearest zone marker within 4.5 m (none: open floor)
function zoneAt(x, z) {
  let best = 4.5,
    key = null;
  for (const k in G.zoneCenter) {
    const c = G.zoneCenter[k],
      d = Math.hypot(c.x - x, c.z - z);
    if (d < best) {
      best = d;
      key = k;
    }
  }
  return key;
}
// what a spot is for: its name first (a POI says it outright), then the zone it is in
function kindOf(name, zone, seat) {
  for (const p of PLACE_KINDS) if (!seat && p.poi.test(name)) return p.kind;
  for (const p of PLACE_KINDS) if (seat && p.seat && p.seat.test(name)) return p.kind;
  for (const p of PLACE_KINDS) if (p.zones && p.zones.includes(zone)) return p.kind;
  return seat ? 'rest' : null;
}

/* Every break spot with what it is for: { id, kind, x, z, yaw, sit, zone }. Built again when the office or its furniture
   changes (a seat found once the furniture has streamed in). */
let built = null,
  builtFor = null,
  builtSeats = null;
function places() {
  const seats = spareSeats();
  if (built && builtFor === G.office && builtSeats === seats) return built;
  const out = [];
  for (const p of G.pois) {
    const zone = zoneAt(p.x, p.z),
      kind = kindOf(p.key, zone, false);
    if (kind) out.push({ id: 'poi:' + p.key + ':' + p.x.toFixed(2), kind, x: p.x, z: p.z, yaw: p.yaw, sit: false, zone });
  }
  for (const s of seats) {
    const zone = zoneAt(s.x, s.z);
    if (NOT_FOR_BREAKS.includes(zone)) continue;
    const kind = kindOf(s.key, zone, true);
    if (kind)
      out.push({
        id: s.key + ':' + s.x.toFixed(2) + ',' + s.z.toFixed(2),
        kind,
        x: s.x,
        z: s.z,
        yaw: s.yaw,
        sit: true,
        fits: s.fits,
        zone,
      });
  }
  built = out;
  builtFor = G.office;
  builtSeats = seats;
  return out;
}

// who holds which spot (spot id -> person id)
const held = new Map();
const kinds = () => new Set(places().map(p => p.kind));
/* Claim a free spot of a kind for someone, the nearest to them first, with a little chance so the same chair is not always
   the one; null when every spot of that kind is taken. `ok`: which of them will do for this person (a seat their body
   fits: seatfit.js). */
function claim(id, kind, from, ok) {
  release(id);
  const free = places().filter(p => p.kind === kind && !held.has(p.id) && (!ok || ok(p)));
  if (!free.length) return null;
  free.sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z));
  const p = free[Math.random() < 0.7 ? 0 : Math.floor(Math.random() * Math.min(3, free.length))];
  held.set(p.id, id);
  return p;
}
function release(id) {
  for (const [k, v] of held) if (v === id) held.delete(k);
}
// the others at a spot of the same kind within a few metres (two at the coffee machine talk)
const sharing = (id, p) =>
  [...held]
    .filter(([k, v]) => v !== id && places().some(q => q.id === k && q.kind === p.kind && Math.hypot(q.x - p.x, q.z - p.z) < 3))
    .map(([, v]) => v);

export { claim, kinds, places, release, sharing, spareSeats };
