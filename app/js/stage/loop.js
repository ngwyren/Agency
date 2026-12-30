/* The frame loop: animate, office life and screens, fit the shadow, render, place the tags; resize and tab changes. */
import { $ } from '../lib/dom.js';
import { clamp } from '../lib/util.js';
import { layoutView, stepFraming } from './camera.js';
import { chars, hoverRing, ring } from './characters.js';
import { G, REACH, T, api, camera, canvas, controls, gpuReady, renderer, scene } from './core.js';
import { crewDetail } from './crew-look.js';
import { flutesDetail } from './flutes.js';
import { freshFrame } from './fresh.js';
import { fx, tweens } from './effects.js';
import { gfxBeat, gfxCalm, gfxLoading, gfxWatch } from './graphics.js';
import { hoverId, keyPan, keys, selId } from './input.js';
import { fitShadow, shadowFit } from './lighting.js';
import { chairsFrame } from './chairs.js';
import { feelFrame } from './feelings.js';
import { lifeTick } from './life.js';
import { animateChar, separate } from './movement.js';
import { sprinkle } from './particles.js';
import { placePins } from './pins.js';
import { engine, ensureEngine } from './pipeline.js';
import { updateScreens } from './screens.js';
import { updateTv } from './tv.js';

const note = $('#stage-note');
let raf = 0,
  last = 0,
  lastRender = 0,
  awake = 0,
  wasBusy = false;
function wake(ms = 1600) {
  awake = Math.max(awake, performance.now() + ms);
  if (!raf) raf = requestAnimationFrame(tick);
}
// someone walks, talks, waves or cheers, or something flies: shadows are then drawn more often (lighting.js)
function lively() {
  for (const id in chars) {
    const c = chars[id];
    if (c.path || c.vx || c.vz || c.w.walk > 0.02 || c.w.cheer > 0.02 || c.w.wave > 0.02 || c.w.talk > 0.02) return true;
  }
  return tweens.length > 0 || fx.length > 0;
}
function tick(now) {
  raf = requestAnimationFrame(tick);
  if (last) gfxBeat(now - last);
  const dt = last ? clamp((now - last) / 1000, 0, 0.1) : 0.016,
    began = performance.now();
  last = now;
  if (!G.office) return;
  stepFraming(dt);
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i],
      k = clamp((now - tw.t0) / tw.ms, 0, 1);
    tw.fn(tw.curve(k));
    if (k >= 1) {
      tweens.splice(tweens.indexOf(tw), 1);
      if (tw.done) tw.done();
    }
  }
  if (keys.size) keyPan(dt);
  controls.update();
  if (G.follow && chars[G.follow]) {
    const c = chars[G.follow],
      k = 1 - Math.exp(-dt * 4),
      dx = (c.root.position.x - controls.target.x) * k,
      dz = (c.root.position.z - controls.target.z) * k;
    if (Math.abs(dx) + Math.abs(dz) > 0.0005) {
      controls.target.x += dx;
      controls.target.z += dz;
      camera.position.x += dx;
      camera.position.z += dz;
    }
  }
  if (!G.still) {
    for (const id in chars) animateChar(chars[id], dt, now);
    chairsFrame(dt); // chairs let go of roll home
  }
  feelFrame(dt); // things on a desk hit by a fist land again
  separate(now);
  sprinkle(dt);
  for (let i = fx.length - 1; i >= 0; i--) if (fx[i](now) === false) fx.splice(i, 1);
  const sc = selId && chars[selId],
    hc = hoverId && hoverId !== selId && chars[hoverId];
  ring.visible = !!sc;
  hoverRing.visible = !!hc;
  if (sc) {
    ring.position.set(sc.root.position.x, sc.root.position.y + 0.02, sc.root.position.z);
    ring.material.opacity = 0.75 + Math.sin(now / 260) * 0.2;
  }
  if (hc) hoverRing.position.set(hc.root.position.x, hc.root.position.y + 0.02, hc.root.position.z);
  if (!G.still) lifeTick(now);
  if (!updateTv(now)) updateScreens(now); // one picture a frame to paint and send
  // no frame cap: every frame the browser offers is drawn, as fast as the screen refreshes (60, 120, 144 Hz...) and the
  // machine keeps up; Auto graphics trades quality for speed when it cannot.
  const ft = now - lastRender;
  lastRender = now;
  if (!gpuReady) {
    wasBusy = false;
    return;
  }
  if (window.__debug && window.__debug.beforeRender) window.__debug.beforeRender(scene, T);
  ensureEngine();
  if (G.stream) G.stream.update(now); // levels of detail for this view
  const perPixel = G.unit / Math.max(0.01, camera.zoom) / renderer.getPixelRatio();
  crewDetail(perPixel);
  flutesDetail(engine && engine.level < 1 ? perPixel : 0, camera); // Medium and High keep every face
  fitShadow(lively());
  // how long the picture has held still (camera and shadow frame both), eased in over 0.08 to 0.32 s
  if (engine) {
    const rest = now - Math.max(shadowFit.movedAt, shadowFit.refitAt);
    engine.stillness = clamp((rest - 80) / 240, 0, 1);
  }
  keepDepth();
  if (engine && !window.__plain && engine.opening(opened)) {
    note.hidden = wasBusy = false; // the office is not drawn yet: the last word on the page stays until it is
    return;
  }
  if (engine && !window.__plain) engine.render();
  else renderer.render(scene, camera);
  freshFrame();
  if (window.__debug && window.__debug.grab && !window.__debug.grabbing) {
    // test hook: read one finished frame back (headless browsers cannot screenshot a WebGPU canvas)
    window.__debug.grabbing = true;
    const d = new T.Vector2();
    renderer.getDrawingBufferSize(d);
    try {
      engine.render();
      const rt = engine.mainTarget; // the lit frame (with AO), before reflections and TAA
      renderer.readRenderTargetPixelsAsync(rt, 0, 0, rt.width, rt.height, 0).then(
        px => {
          window.__debug.frame = { w: rt.width, h: rt.height, type: px.constructor.name, px: Array.from(px) };
        },
        e => {
          window.__debug.frame = { err: String((e && e.stack) || e) };
        },
      );
    } catch (e) {
      renderer.setRenderTarget(null);
      renderer.setOutputRenderTarget && renderer.setOutputRenderTarget(null);
      window.__debug.frame = { err: String((e && e.stack) || e) };
    }
  }
  placePins();
  if (api.onFrame) api.onFrame();
  // back-to-back frames say how fast the machine is (the first after a hidden tab does not)
  gfxLoading(!!G.stream && G.stream.busy(), now); // frames stalled by furniture arriving are not the machine's speed
  if (wasBusy) gfxWatch(ft, now, performance.now() - began);
  wasBusy = true;
}
// a new office's shaders are there: its first frame may be drawn
function opened() {
  note.hidden = true;
  wake(3000);
}
// the depth the camera covers moves along with its distance (60 m but for the swing back to the whole plan, which cuts a corner)
function keepDepth() {
  const near = camera.position.distanceTo(controls.target) - REACH;
  if (Math.abs(near - camera.near) < 0.5) return;
  camera.near = near;
  camera.far = near + 2 * REACH;
  camera.updateProjectionMatrix();
}
function resize() {
  const w = canvas.clientWidth,
    hh = canvas.clientHeight;
  if (!w || !hh) return;
  G.view.w = w;
  G.view.h = hh;
  renderer.setSize(w, hh, false);
  layoutView(true);
  wake();
}
new ResizeObserver(resize).observe(canvas);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    last = 0;
    wasBusy = false;
    gfxCalm();
    wake();
  }
});

export { resize, wake };
