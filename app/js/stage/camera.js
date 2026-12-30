/* Framing and camera moves: fit the office in the free part of the screen, reset, rotate, zoom, focus on a person. */
import { REDUCE, clamp, glide, lerp } from '../lib/util.js';
import { angLerp, chars } from './characters.js';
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
/* The view's moves: the point it looks at ('aim'), the way it is turned ('turn') and the zoom, each a list of numbers going to
   its goal along one curve (util.js: glide). One of a kind at a time: a new one takes over from where the last has got to, at
   the speed it has, which dies away under it. So a key pressed twice makes one longer move, not two that pull against each
   other, and all three can be under way at once. `goal` may be a function: someone who is walking. */
function move(kind, ms, from, goal, set, done) {
  const to = typeof goal === 'function' ? goal : () => goal,
    was = tweens.findIndex(tw => tw.kind === kind),
    old = was < 0 ? null : tweens.splice(was, 1)[0],
    speed = old ? old.speed() : from.map(() => 0),
    t0 = old ? old.last : performance.now(),
    life = REDUCE ? 1 : ms;
  const at = k => to().map((v, i) => lerp(from[i], v, glide(k)) + speed[i] * life * k * (1 - k) ** 3);
  const tw = {
    kind,
    to,
    done,
    last: t0,
    step(now) {
      tw.last = now;
      const k = clamp((now - t0) / life, 0, 1);
      set(at(k));
      return k >= 1;
    },
    speed() {
      const k = clamp((tw.last - t0) / life, 0, 1),
        a = Math.max(0, k - 0.01),
        b = Math.min(1, k + 0.01),
        before = at(a);
      return at(b).map((v, i) => (v - before[i]) / ((b - a) * life));
    },
  };
  tweens.push(tw);
  wake();
}
// where a kind of move is heading, or where things are if there is none
const heading = (kind, here) => {
  const tw = tweens.find(t => t.kind === kind);
  return tw ? tw.to() : here;
};
const sph = new T.Spherical(),
  arm = new T.Vector3(); // from the point looked at to the camera
const turned = () => {
  sph.setFromVector3(arm.copy(camera.position).sub(controls.target));
  return [sph.theta, sph.phi];
};
const aimTo = (ms, goal, done) =>
  move(
    'aim',
    ms,
    controls.target.toArray(),
    goal,
    p => {
      arm.copy(camera.position).sub(controls.target);
      controls.target.fromArray(p);
      camera.position.copy(controls.target).add(arm);
    },
    done,
  );
const turnTo = (ms, goal) =>
  move('turn', ms, turned(), goal, ([theta, phi]) => {
    turned(); // for the camera's distance
    camera.position.copy(controls.target).add(arm.setFromSphericalCoords(sph.radius, phi, theta));
    camera.lookAt(controls.target);
  });
// by its logarithm: every frame enlarges by the same share, so it looks as fast close up as from afar
const zoomGoal = (ms, zoom) =>
  move('zoom', ms, [Math.log(camera.zoom)], [Math.log(zoom)], ([z]) => {
    camera.zoom = Math.exp(z);
    camera.updateProjectionMatrix();
  });
function resetView(animate, opening = false) {
  const tgt = G.center.clone();
  tgt.y = G.floorY + (G.cobalt ? 1.15 : 0.5);
  // The first view frames the team. Home, 0 and a double right click always show the entire plan.
  const home = [Math.PI / 4, G.cobalt ? 1.07 : 0.99];
  G.follow = null;
  if (animate) {
    // the short way round, never over the top; a long way round gets more time
    const [theta] = turned(),
      to = angLerp(theta, home[0], 1),
      ms = 650 + 160 * Math.abs(to - theta);
    aimTo(ms, tgt.toArray());
    turnTo(ms, [to, home[1]]);
    zoomGoal(ms, 1);
    return;
  }
  controls.target.copy(tgt);
  camera.position.setFromSphericalCoords(60, home[1], home[0]).add(tgt);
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
  wake();
}
function rotateView(dir) {
  if (!G.office) return;
  const [theta, phi] = heading('turn', turned());
  turnTo(520, [theta + (dir * Math.PI) / 4, phi]);
}
function zoomBy(f) {
  if (!G.office) return;
  const [z] = heading('zoom', [Math.log(camera.zoom)]);
  zoomGoal(320, clamp(Math.exp(z) * f, controls.minZoom, controls.maxZoom));
}
function focusOn(id) {
  const c = chars[id];
  if (!c || !G.office) return;
  G.follow = null; // the last one, if someone was being followed
  const there = () => [c.root.position.x, G.floorY + 0.8, c.root.position.z];
  aimTo(950, there, () => {
    G.follow = id;
  });
  zoomGoal(950, Math.max(camera.zoom, 2.2));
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
