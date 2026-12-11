/* Test hooks. */
import { chars } from './characters.js';
import { clock, runClockTo } from './clock.js';
import { G, api, camera, controls, renderer, sun } from './core.js';
import { goHome, goTo, homeOf, meetSpot, plan, seatOf } from './errands.js';
import { huddleNow, lifeInfo } from './life.js';
import { setShadowMapSize, shadowFit } from './lighting.js';
import { MECH } from './mechanics.js';
import { animateChar, separate } from './movement.js';
import { conf, puffs } from './particles.js';
import { engine } from './pipeline.js';
import { places, spareSeats } from './places.js';
import { fitSpot, rayDist, rayDown, seatAt, seatCache, seatOffset, takeSeat } from './seating.js';

/* Test hooks: tests set window.__debug before the page loads (see app/test/); nothing here runs otherwise. */
function installDebugHooks() {
  const d = window.__debug;
  if (!d) return;
  Object.assign(d, {
    chars,
    G: () => G,
    api,
    engine: () => engine,
    renderer: () => renderer,
    camera: () => camera,
    ray: (...a) => rayDist(...a),
    seatOffset: (...a) => seatOffset(...a),
    seatAt: (...a) => seatAt(...a),
    takeSeat,
    seatCache: () => seatCache,
    sitAt: (id, key) => {
      const c = chars[id],
        a = G.anchors[key];
      if (!c || !a) return false;
      c.path = null;
      c.onArrive = null;
      c.root.position.set(a.x, G.floorY, a.z);
      c.yaw = c.tyaw = a.yaw || 0;
      c.w.sit = c.tw.sit = 1;
      c.spot = 'meet';
      takeSeat(c, { ...a, sit: true });
      return c.seatOff;
    },
  });
  Object.assign(d, {
    controls: () => controls,
    sun: () => sun,
    shadowFit: () => shadowFit,
    shadowMapSize: n => setShadowMapSize(n),
    mech: () => MECH,
    goTo,
    goHome,
    homeOf,
    seatOf,
    spareSeats: () => spareSeats(),
    places: () => places().map(p => ({ ...p })),
    life: id => lifeInfo(id),
    huddle: huddleNow,
    fitSpot: d => fitSpot(d),
    meetSpot: (id, used) => meetSpot(id, used),
    rayDown,
    boxes: () => (G.stream ? G.stream.boxes() : []),
    plan: (moves, gap) =>
      plan(moves, gap).map(r => ({ id: r.id, dest: r.dest, t0: +r.t0.toFixed(2), walk: +(r.up + r.L / r.speed).toFixed(2) })),
    effects: () => ({ puffs: puffs.length, confetti: conf.length, landed: conf.filter(p => p.landed).length }),
    // runs the people forward by sec seconds without drawing, and counts what a viewer would see go wrong: two people standing
    // inside each other (closer than 86% of their two body widths, measured from each model), and someone mid-walk
    // inside furniture
    sim(sec, dt = 1 / 30) {
      const ids = Object.keys(chars),
        r = { frames: 0, overlaps: 0, minPair: Infinity, pair: '', offGrid: 0, offAt: [], walking: 0, ghosts: 0 };
      let now = clock();
      for (let f = Math.round(sec / dt); f > 0; f--) {
        now += dt * 1000;
        for (const id of ids) animateChar(chars[id], dt, now);
        separate(now);
        r.frames++;
        for (let i = 0; i < ids.length; i++) {
          const a = chars[ids[i]],
            A = a.root.position;
          if (a.path && a.w.sit < 0.25) {
            r.walking++;
            if (now < a.ghostUntil) r.ghosts++;
            if (G.nav && a.pi > 0 && a.pi < a.path.length - 1 && !G.nav.isOpen(A.x, A.z)) {
              r.offGrid++;
              if (r.offAt.length < 12) r.offAt.push(`${a.id}@${A.x.toFixed(2)},${A.z.toFixed(2)}`);
            }
          }
          if (a.w.sit > 0.5) continue;
          for (let j = i + 1; j < ids.length; j++) {
            const b = chars[ids[j]];
            if (b.w.sit > 0.5) continue;
            const d = Math.hypot(b.root.position.x - A.x, b.root.position.z - A.z);
            if (d < r.minPair) {
              r.minPair = d;
              r.pair = a.id + '/' + b.id;
            }
            if (d < (a.bodyR + b.bodyR) * 0.86) r.overlaps++; // bodies pressed into each other
          }
        }
      }
      runClockTo(now);
      r.minPair = +r.minPair.toFixed(3);
      r.stillWalking = ids.filter(id => chars[id].path);
      return r;
    },
    // how far the current path runs through furniture on the way out of the chair and on the way into the next one
    legs(id) {
      const c = chars[id],
        nav = G.nav;
      if (!c || !c.path || !nav) return null;
      const blocked = (p, q) => {
        const L = Math.hypot(q.x - p.x, q.z - p.z),
          n = Math.max(1, Math.ceil(L / 0.05));
        let k = 0;
        for (let i = 0; i <= n; i++) if (!nav.isOpen(p.x + ((q.x - p.x) * i) / n, p.z + ((q.z - p.z) * i) / n)) k++;
        return +((k / (n + 1)) * L).toFixed(2);
      };
      const P = c.path,
        from = { x: c.root.position.x, z: c.root.position.z };
      return { out: blocked(from, P[0]), in: blocked(P.length > 1 ? P[P.length - 2] : from, P[P.length - 1]) };
    },
  });
}

export { installDebugHooks };
