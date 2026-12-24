/* Mouse, touchpad and keys: picking people, hover, pinch to zoom, two fingers to turn the view, keyboard moves. */
import { $ } from '../lib/dom.js';
import { clamp } from '../lib/util.js';
import { focusOn, resetView, rotateView, zoomBy } from './camera.js';
import { chars } from './characters.js';
import { G, T, api, camera, canvas, controls } from './core.js';
import { tweens } from './effects.js';
import { wake } from './loop.js';

let selId = null,
  hoverId = null; // the person picked (info card open) and the one under the pointer
function select(id) {
  selId = id;
  for (const k in chars) chars[k].pin.el.classList.toggle('sel', k === id);
  if (!id) G.follow = null;
  wake();
}
const ray = new T.Raycaster(),
  ndc = new T.Vector2();
function pick(ev) {
  if (!G.office) return null;
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, (-(ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects([...Object.values(chars).map(c => c.hit), ...G.hits], false);
  return hits.length ? hits[0].object.userData.agent : null;
}
/* A mouse wheel zooms at the cursor, smoothly, a step per notch. Told from a touchpad by its notches: lines or pages, or a
   wheelDelta in whole 120s that is not the touchpad's -3 ratio (macOS gives a mouse wheel fine, fractional deltaY, which
   alone would read as a touchpad and move the office instead). */
const WHEEL_EASE = 21, // how fast a zoom closes in on its goal (per second): a wheel's notches ease,
  PINCH_EASE = 45; // fingers are followed closely, only their uneven steps are smoothed out
let zGoal = 0,
  zEase = WHEEL_EASE,
  zLast = 0, // when the last step was taken: the easing goes by time, so it feels the same at 30, 60 and 144 Hz
  zRaf = 0,
  zLive = false; // false once a pinch or a swipe has taken over: the easing ends where it is
const zAt = [0, 0];
function zoomStep(now) {
  zRaf = 0;
  if (!zLive) return;
  const dt = zLast ? clamp(now - zLast, 1, 60) : 16;
  zLast = now;
  const z = camera.zoom + (zGoal - camera.zoom) * (1 - Math.exp((-dt * zEase) / 1000)),
    done = Math.abs(zGoal - z) < zGoal * 0.002;
  zoomAt(zAt[0], zAt[1], done ? zGoal : z);
  controls.dispatchEvent({ type: 'change' });
  wake();
  if (!done) zRaf = requestAnimationFrame(zoomStep);
}
// where a zoom of this kind is heading; one of the other kind, still easing in, ends where it is
const goalNow = pace => (zRaf && zLive && zEase === pace ? zGoal : camera.zoom);
function zoomTo(cx, cy, z, pace) {
  if (!zRaf || !zLive) zLast = 0;
  zGoal = clamp(z, controls.minZoom, controls.maxZoom);
  zEase = pace;
  zLive = true;
  zAt[0] = cx;
  zAt[1] = cy;
  if (!zRaf) zRaf = requestAnimationFrame(zoomStep);
}
const wheelZoom = (cx, cy, notches) => zoomTo(cx, cy, goalNow(WHEEL_EASE) * Math.pow(1.18, -notches), WHEEL_EASE);
/* touchpad, as on a MacBook: a pinch zooms at the cursor, two fingers sliding turn the view (sideways) and tilt it (up and
   down), and the office is moved with Shift and two fingers, or with a right-button drag (on macOS: click with two fingers
   and drag). A click-and-drag, or three fingers once "Three-finger drag" is on in the system's trackpad settings (a page is
   never told about three fingers, the system turns them into a left-button drag), turns the view like a left mouse drag. A mouse wheel still zooms. A pinch comes as a
   wheel event with ctrlKey set (Chrome, Edge, Firefox) or as gesture events (Safari, which also reports the twist of the
   two fingers). Two-finger sliding is told from a wheel by its feel: sideways movement, fine or fractional steps, or the -3
   ratio Chrome and Safari give a touchpad; once seen, the rest of that swipe counts too. Caught before MapControls (capture
   on the parent), which would zoom. */
const padRay = new T.Raycaster(),
  floorAt = (cx, cy, out, r) => {
    padRay.setFromCamera(new T.Vector2(((cx - r.left) / r.width) * 2 - 1, (-(cy - r.top) / r.height) * 2 + 1), camera);
    const d = padRay.ray.direction,
      o = padRay.ray.origin,
      t = (controls.target.y - o.y) / (d.y || -1e-6);
    return out.copy(o).addScaledVector(d, t);
  };
const pA = new T.Vector3(),
  pB = new T.Vector3();
function zoomAt(cx, cy, z) {
  z = clamp(z, controls.minZoom, controls.maxZoom);
  if (Math.abs(z - camera.zoom) < 1e-5) return;
  const r = canvas.getBoundingClientRect();
  floorAt(cx, cy, pA, r);
  camera.zoom = z;
  camera.updateProjectionMatrix();
  floorAt(cx, cy, pB, r);
  pA.sub(pB);
  pA.y = 0;
  controls.target.add(pA);
  camera.position.add(pA); // the point under the cursor stays under it
}
function padPan(dx, dy) {
  camera.getWorldDirection(fwd);
  fwd.y = 0;
  fwd.normalize();
  rgt.set(-fwd.z, 0, fwd.x);
  const u = G.unit / camera.zoom,
    v = u / Math.max(0.34, Math.cos(controls.getPolarAngle())); // one screen pixel on the floor
  const mx = rgt.x * dx * u - fwd.x * dy * v,
    mz = rgt.z * dx * u - fwd.z * dy * v;
  controls.target.x += mx;
  controls.target.z += mz;
  camera.position.x += mx;
  camera.position.z += mz;
}
/* Turn the view about the point it looks at: dx sideways, dy up and down, in the pixels the fingers slid, kept between the
   same tilts as the mouse. At half the speed of a right-button drag: a swipe across a trackpad reports far more pixels than a
   hand moves a mouse (and coasts on after the fingers lift), so one swipe turns the office about a quarter round, not over. */
const PAD_TURN = 0.5,
  orb = new T.Spherical(),
  orbOff = new T.Vector3();
function padOrbit(dx, dy) {
  const k = ((2 * Math.PI) / Math.max(1, canvas.clientHeight)) * controls.rotateSpeed * PAD_TURN;
  orb.setFromVector3(orbOff.copy(camera.position).sub(controls.target));
  orb.theta += dx * k;
  orb.phi = clamp(orb.phi + dy * k, controls.minPolarAngle, controls.maxPolarAngle);
  camera.position.copy(controls.target).add(orbOff.setFromSpherical(orb));
  camera.lookAt(controls.target);
}
let padUntil = 0,
  gestZ = 1,
  gestR = 0, // Safari's twist so far, in degrees, and whether this gesture has turned into one
  gestTurn = false;
const takeOver = () => {
  G.follow = null;
  tweens.length = 0;
};
// a wheel's zoom still easing in would pull against the pinch or the swipe that follows it: it stops where it is
const stopWheelZoom = () => {
  zLive = false;
};
canvas.parentElement.addEventListener(
  'wheel',
  e => {
    if (e.target !== canvas || !G.office) return;
    const now = performance.now(),
      px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    if (e.ctrlKey) {
      // a pinch (or Ctrl + wheel)
      e.preventDefault();
      e.stopImmediatePropagation();
      takeOver();
      zoomTo(e.clientX, e.clientY, goalNow(PINCH_EASE) * Math.exp(-clamp(e.deltaY * px, -50, 50) * 0.01), PINCH_EASE);
      return;
    }
    const notch =
      e.deltaMode !== 0 ||
      (!e.deltaX && e.wheelDeltaY && e.wheelDeltaY % 120 === 0 && e.wheelDeltaY !== -3 * e.deltaY) ||
      (Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 100);
    if (notch && now > padUntil) {
      // a mouse wheel: zoom at the cursor, one step a notch
      e.preventDefault();
      e.stopImmediatePropagation();
      takeOver();
      const n = e.wheelDeltaY ? -e.wheelDeltaY / 120 : Math.sign(e.deltaY) * Math.max(1, Math.abs(e.deltaY * px) / 100);
      wheelZoom(e.clientX, e.clientY, clamp(n, -4, 4));
      return;
    }
    const like =
      e.deltaX !== 0 ||
      (e.wheelDeltaY && e.wheelDeltaY === -3 * e.deltaY) ||
      (!Number.isInteger(e.deltaY) && Math.abs(e.deltaY) < 50);
    if (like) padUntil = now + 450;
    else if (now > padUntil || Math.abs(e.deltaY) >= 100) {
      padUntil = 0;
      return;
    }
    padUntil = now + 450;
    e.preventDefault();
    e.stopImmediatePropagation();
    takeOver();
    stopWheelZoom();
    // fingers sliding right give a negative deltaX (the page would scroll with them): the view turns the way a drag would
    const sx = clamp(e.deltaX * px, -120, 120),
      sy = clamp(e.deltaY * px, -120, 120);
    if (e.shiftKey) padPan(sx, sy);
    else padOrbit(sx, sy);
    controls.dispatchEvent({ type: 'change' });
    wake();
  },
  { capture: true, passive: false },
);
canvas.addEventListener('gesturestart', e => {
  e.preventDefault();
  gestZ = camera.zoom;
  gestR = 0;
  gestTurn = false;
  takeOver();
  stopWheelZoom();
}); // Safari's pinch and twist
canvas.addEventListener('gesturechange', e => {
  e.preventDefault();
  zoomTo(e.clientX, e.clientY, gestZ * e.scale, PINCH_EASE);
  // the twist (degrees, clockwise positive) turns the view with the fingers, once past the few degrees any pinch wobbles by
  const rot = e.rotation || 0;
  if (!gestTurn && Math.abs(rot) > 6) {
    gestTurn = true;
    gestR = rot;
  }
  if (gestTurn) {
    orb.setFromVector3(orbOff.copy(camera.position).sub(controls.target));
    orb.theta += ((rot - gestR) * Math.PI) / 180;
    gestR = rot;
    camera.position.copy(controls.target).add(orbOff.setFromSpherical(orb));
    camera.lookAt(controls.target);
  }
  controls.dispatchEvent({ type: 'change' });
  wake();
});
canvas.addEventListener('gestureend', e => e.preventDefault());
let down = null,
  hoverQ = false,
  lastMove = null;
let rightAt = 0; // the last plain right click: a second one soon after puts the view back
canvas.addEventListener('pointerdown', e => {
  down = { x: e.clientX, y: e.clientY, t: performance.now(), b: e.button };
  wake();
});
canvas.addEventListener('mousedown', e => {
  if (e.button === 1) e.preventDefault(); // the middle button turns the view: no autoscroll
});
canvas.addEventListener('pointerup', e => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y),
    quick = performance.now() - down.t < 600,
    b = down.b;
  down = null;
  if (moved < 6 && quick && b === 0 && api.onPick) api.onPick(pick(e));
  if (moved < 6 && quick && b === 2) {
    const now = performance.now();
    if (now - rightAt < 400) {
      rightAt = 0;
      resetView(true); // a double right click: back to the view the office opened on
    } else rightAt = now;
  }
});
canvas.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || down) return;
  lastMove = e;
  if (hoverQ) return;
  hoverQ = true;
  requestAnimationFrame(() => {
    hoverQ = false;
    const id = lastMove ? pick(lastMove) : null;
    if (id !== hoverId) {
      hoverId = id;
      canvas.style.cursor = id ? 'pointer' : '';
      wake();
    }
  });
});
canvas.addEventListener('pointerleave', () => {
  hoverId = null;
  canvas.style.cursor = '';
  wake();
});
canvas.addEventListener('dblclick', e => {
  const id = pick(e);
  if (id) {
    if (api.onPick) api.onPick(id);
    focusOn(id);
  }
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
const keys = new Set();
const typing = el => el && el.closest && (el.closest('input,textarea,select,[contenteditable]') || el.closest('[role=tablist]'));
window.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || !$('#sheet-wrap').hidden) return;
  const k = e.key.toLowerCase();
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
    keys.add(k);
    G.follow = null;
    wake();
    e.preventDefault();
  } else if (k === 'q') rotateView(-1);
  else if (k === 'e') rotateView(1);
  else if (k === '+' || k === '=') zoomBy(1.3);
  else if (k === '-' || k === '_') zoomBy(1 / 1.3);
  else if (k === 'home' || k === 'r' || k === '0') resetView(true);
  else if (k === 'f' && selId) focusOn(selId);
  else if (k === 'h' && api.hud) api.hud();
  else if (k === 'escape' && api.onPick) {
    G.follow = null;
    api.onPick(null);
  }
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
const fwd = new T.Vector3(),
  rgt = new T.Vector3();
function keyPan(dt) {
  camera.getWorldDirection(fwd);
  fwd.y = 0;
  fwd.normalize();
  rgt.set(-fwd.z, 0, fwd.x);
  let mx = 0,
    mz = 0;
  const has = (...ks) => ks.some(x => keys.has(x));
  if (has('w', 'arrowup')) {
    mx += fwd.x;
    mz += fwd.z;
  }
  if (has('s', 'arrowdown')) {
    mx -= fwd.x;
    mz -= fwd.z;
  }
  if (has('d', 'arrowright')) {
    mx += rgt.x;
    mz += rgt.z;
  }
  if (has('a', 'arrowleft')) {
    mx -= rgt.x;
    mz -= rgt.z;
  }
  const sp = (10 / camera.zoom) * dt;
  controls.target.x += mx * sp;
  controls.target.z += mz * sp;
  camera.position.x += mx * sp;
  camera.position.z += mz * sp;
  controls.dispatchEvent({ type: 'change' });
}

export { hoverId, keyPan, keys, selId, select };
