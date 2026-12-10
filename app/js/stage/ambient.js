/* Life between tasks: idle people get up for a coffee or a sit-down. */
import { REDUCE } from '../lib/util.js';
import { chars } from './characters.js';
import { clock } from './clock.js';
import { G, api, world } from './core.js';
import { goHome, goTo } from './errands.js';
import { selId } from './input.js';
import { MECH } from './mechanics.js';
import { seatYaw } from './seating.js';
import { A } from '../state.js';
import { STAFF } from '../team/team.js';

// every chair, stool and sofa that is nobody's desk or meeting seat is somewhere to sit on a break (sofas take two)
let seatsFor = null,
  seatsList = [];
function spareSeats() {
  if (!G.stream || !G.nav) return [];
  const st = G.stream.stats();
  if (seatsFor === G.stream && st && !st.loading) return seatsList;
  world.updateMatrixWorld(true);
  const taken = Object.entries(G.anchors)
      .filter(([k]) => /^(SEAT|MEET|STAND)_/.test(k))
      .map(([, a]) => a),
    out = [];
  for (const b of G.stream.boxes()) {
    if (!/chair|sofa|stool|bench|armchair|couch/i.test(b.key)) continue;
    const cx = (b.min[0] + b.max[0]) / 2,
      cz = (b.min[2] + b.max[2]) / 2,
      wx = b.max[0] - b.min[0],
      wz = b.max[2] - b.min[2];
    const spots = Math.max(wx, wz) > 1.6 ? [-0.45, 0.45].map(o => (wx > wz ? [cx + o, cz] : [cx, cz + o])) : [[cx, cz]];
    for (const [x, z] of spots) {
      if (taken.some(a => Math.hypot(a.x - x, a.z - z) < 0.45)) continue;
      out.push({ key: 'seat:' + b.key, x, z, yaw: seatYaw(x, z, Math.atan2(G.center.x - x, G.center.z - z)), sit: true });
    }
  }
  seatsFor = st && !st.loading ? G.stream : null;
  seatsList = out;
  return out;
}
let nextWander = performance.now() + 14000; // when someone may next get up for a coffee or a sit-down
const wanderSoon = ms => {
  nextWander = Math.min(nextWander, clock() + ms);
};
function ambient(now) {
  if (!G.ambient || api.busy || REDUCE || now < nextWander || !G.pois.length) return;
  nextWander = now + MECH.every * 1000 * (0.6 + Math.random() * 0.8);
  const idle = STAFF.filter(id => chars[id].spot === 'desk' && !chars[id].path && A[id].st === 'idle' && selId !== id);
  if (!idle.length) return;
  const id = idle[Math.floor(Math.random() * idle.length)];
  const taken = new Set(STAFF.map(x => (chars[x].spot !== 'desk' && chars[x].dest ? chars[x].dest.key : null)));
  const options = [...G.pois, ...spareSeats()].filter(p => !taken.has(p.key + p.x));
  if (!options.length) return;
  const poi = options[Math.floor(Math.random() * options.length)];
  goTo(id, { x: poi.x, z: poi.z, yaw: poi.yaw, sit: !!poi.sit, spot: 'poi', key: poi.key + poi.x }).then(ok => {
    if (!ok) return;
    setTimeout(
      () => {
        const c = chars[id];
        if (c.spot === 'poi' && !c.path) goHome(id);
      },
      MECH.linger * 1000 * (0.6 + Math.random() * 0.8),
    );
  });
}

export { ambient, spareSeats, wanderSoon };
