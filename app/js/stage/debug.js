/* Test hooks. */
import { chairList, chairsFrame } from './chairs.js';
import { chars } from './characters.js';
import { clock, runClockTo } from './clock.js';
import { G, T, api, camera, controls, renderer, sun } from './core.js';
import { goHome, goTo, homeOf, meetSpot, plan, seatOf } from './errands.js';
import { huddleNow, lifeInfo, placeFor } from './life.js';
import { setShadowMapSize, shadowFit } from './lighting.js';
import { MECH } from './mechanics.js';
import { animateChar, separate } from './movement.js';
import { conf, puffs } from './particles.js';
import { feelFrame, feelNow } from './feelings.js';
import { engine } from './pipeline.js';
import { places, release, spareSeats } from './places.js';
import { fitSpot, rayDist, rayDown, seatAt, seatCache, takeSeat } from './seating.js';
import { suits } from './seatfit.js';

// how far a glTF body reaches up: its head bone above its feet, as a share of the height it is shown at
const heads = new WeakMap(),
  hv = new T.Vector3(),
  rv = new T.Vector3();
function reachUp(c) {
  if (!c.model || !c.glb) return 0;
  let h = heads.get(c.model);
  if (h === undefined) {
    h = null;
    c.model.traverse(o => {
      if (!h && o.isBone && /Head(Top)?$/.test(o.name)) h = o;
    });
    heads.set(c.model, h);
  }
  if (!h) return 0;
  h.getWorldPosition(hv);
  c.root.getWorldPosition(rv);
  // (less what sitting raises the head by: a crewmate's head bone is at the top of its dome, so seated it is above its height)
  return (hv.y - rv.y - (c.body ? c.body.position.y : 0)) / c.glb.height;
}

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
    seatOffset: (c, x, z, yaw) => seatAt(c, x, z, yaw).off,
    seatAt,
    takeSeat,
    seatCache: () => seatCache,
    sitAt: (id, key) => {
      const c = chars[id],
        a = G.anchors[key];
      if (G.standing || !c || !a) return false;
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
    // the swivel chairs: where each rests, how far it is out (back, turn) and who has it; and what a person's chair is doing
    chairs: () =>
      chairList().map(ch => ({
        model: ch.id,
        i: ch.i,
        x: ch.p0.x,
        z: ch.p0.z,
        back: ch.back,
        turn: ch.turn,
        by: ch.by && ch.by.id,
      })),
    // start a feeling now (feelings.js): stretch, doze, angry, stomp, sigh, spin, fidget
    feel: (id, name) => !!chars[id] && feelNow(chars[id], name),
    feelOf: id =>
      chars[id] &&
      chars[id].feel && {
        act: chars[id].feel.act && chars[id].feel.act.name,
        mood: chars[id].feelMood || null,
        slump: chars[id].feel.slump,
      },
    // how someone's body is fitted to the seat they are on (seatfit.js): raised, moved forward and across, legs lifted, the
    // chair kept out from the desk; what the last look at the pose found (metres in: negative is room left); and the
    // model's own scale (the same along all three, or the body is drawn out of shape)
    fitOf: id => {
      const c = chars[id],
        f = c && c.fit;
      return f
        ? {
            up: f.up,
            fwd: f.fwd,
            side: f.side,
            leg: f.leg.slice(),
            keep: f.keep,
            cap: f.cap,
            scoot: c.scoot || 0,
            scale: c.model ? c.model.scale.toArray() : null,
            seen: f.seen || null,
          }
        : null;
    },
    // whether a seat (one of spareSeats) is one someone's body fits: wide enough between its arms (seatfit.js); and the
    // break spot of a kind someone would be given now (life.js; let go of again at once)
    suits: (id, s) => suits(chars[id], s),
    breakSpot: (id, kind) => {
      const p = placeFor(id, kind);
      release(id);
      return p;
    },
    chairOf: id => {
      const u = chars[id] && chars[id].ch;
      return u && { phase: u.phase, chair: u.ch.id + '#' + u.ch.i, back: u.ch.back, turn: u.ch.turn, F: u.o && u.o.F };
    },
    plan: (moves, gap) =>
      plan(moves, gap).map(r => ({ id: r.id, dest: r.dest, t0: +r.t0.toFixed(2), walk: +(r.up + r.walk).toFixed(2) })),
    effects: () => ({ puffs: puffs.length, confetti: conf.length, landed: conf.filter(p => p.landed).length }),
    // runs the people forward by sec seconds without drawing, and counts what a viewer would see go wrong: two people standing
    // inside each other (closer than 86% of their two body widths, measured from each model), and someone mid-walk
    // inside furniture
    headUp: id => reachUp(chars[id]),
    sim(sec, dt = 1 / 30) {
      const ids = Object.keys(chars),
        r = {
          frames: 0,
          overlaps: 0,
          minPair: Infinity,
          pair: '',
          offGrid: 0,
          offAt: [],
          overAt: [], // where two people stood inside each other: who, the time, where, and what each was doing
          walking: 0,
          ghosts: 0,
          tallest: 0,
          tall: '',
        };
      let now = clock();
      for (let f = Math.round(sec / dt); f > 0; f--) {
        now += dt * 1000;
        for (const id of ids) animateChar(chars[id], dt, now);
        separate(now);
        chairsFrame(dt);
        feelFrame(dt);
        r.frames++;
        for (const id of ids) {
          const k = reachUp(chars[id]); // a body that draws out over time (a bone's turn or lift left on, piling up)
          if (k > r.tallest) {
            r.tallest = k;
            r.tall = id;
          }
        }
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
            if (d < (a.bodyR + b.bodyR) * 0.86) {
              r.overlaps++; // bodies pressed into each other
              const what = c => (c.path ? `walk ${c.pi}/${c.path.length}` : 'still') + ` sit ${c.w.sit.toFixed(2)}`;
              if (r.overAt.length < 6)
                r.overAt.push(
                  `${a.id}/${b.id} ${d.toFixed(2)} m t ${(r.frames * dt).toFixed(1)}s @${A.x.toFixed(2)},${A.z.toFixed(2)} (${what(a)}; ${what(b)})`,
                );
            }
          }
        }
      }
      runClockTo(now);
      r.minPair = +r.minPair.toFixed(3);
      r.tallest = +r.tallest.toFixed(3);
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
