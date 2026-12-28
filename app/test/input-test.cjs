/* Touchpad and mouse, as input.js reads them: a pinch zooms at the cursor, two fingers sliding turn and tilt the view, Shift
 * with two fingers and a right-button drag move the office, a left-button drag (macOS's three-finger drag) turns it, a mouse wheel zooms, Safari's
 * gesture events zoom and twist. The gestures are made-up wheel, gesture and mouse events with the numbers a MacBook gives;
 * what a real trackpad sends beyond that (momentum, the system's own gestures) is not covered here.
 *   node test/input-test.cjs
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const et = require('./engine-test.cjs');
const APP = path.join(__dirname, '..');

(async () => {
  const srv = await et.serve(null),
    url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
  const errs = [];
  page.on('pageerror', e => errs.push('uncaught ' + e.message));
  await page.addInitScript('window.__debug = { level: 0 };\n' + fs.readFileSync(APP + '/test/mock-runtime.js', 'utf8'));
  await page.goto(url + 'index.html');
  await page.waitForFunction(
    () => window.__debug.G && window.__debug.G().office && document.getElementById('stage-note').hidden,
    null,
    {
      timeout: 600000,
    },
  );
  await page.waitForTimeout(1500);
  const box = await page.locator('#gl').boundingBox(),
    cx = Math.round(box.x + box.width * 0.5),
    cy = Math.round(box.y + box.height * 0.5);
  // where the camera is: the point it looks at, the angle round it (theta), the tilt (phi) and the zoom
  const view = () =>
    page.evaluate(() => {
      const d = window.__debug,
        c = d.camera(),
        t = d.controls().target,
        o = [c.position.x - t.x, c.position.y - t.y, c.position.z - t.z],
        r = Math.hypot(...o);
      return { x: t.x, z: t.z, theta: Math.atan2(o[0], o[2]), phi: Math.acos(o[1] / r), zoom: c.zoom };
    });
  // wait for n frames to be drawn: the first after loading can take several seconds here, longer than any fixed pause
  const frames = n =>
    page.evaluate(
      n =>
        new Promise(done => {
          const f = () => (n-- > 0 ? requestAnimationFrame(f) : done());
          f();
        }),
      n,
    );
  // wait until the view stops drifting: a drag's damping eases on for many frames, and a frame takes most of a second here
  const still = async () => {
    let prev = await view();
    for (let i = 0; i < 60; i++) {
      await page.waitForTimeout(300);
      await frames(3);
      const v = await view();
      if (Math.hypot(v.x - prev.x, v.z - prev.z) < 1e-4 && Math.abs(v.theta - prev.theta) < 1e-5) return;
      prev = v;
    }
  };
  const wheel = (init, n = 1) =>
    page.evaluate(
      ([init, n]) => {
        const el = document.getElementById('gl');
        for (let i = 0; i < n; i++)
          el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaMode: 0, ...init }));
      },
      [init, n],
    );
  const gesture = (type, init) =>
    page.evaluate(
      ([type, init]) => {
        const e = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(e, init);
        document.getElementById('gl').dispatchEvent(e);
      },
      [type, init],
    );
  const settle = ms => page.waitForTimeout(ms);
  // a zoom eases in over a few animation frames, and a frame can take most of a second here: wait for the steps, not the clock
  const zoomed = async () => {
    for (let i = 0, same = 0, z = NaN; i < 60 && same < 4; i++) {
      await settle(300);
      await frames(3);
      const now = (await view()).zoom;
      same = now === z ? same + 1 : 0;
      z = now;
    }
  };
  const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a)); // the angle from a to b, the short way
  const fails = [],
    lines = [];
  const check = (name, ok, detail) => {
    lines.push(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
    if (!ok) fails.push(name);
  };
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const at = { clientX: cx + 120, clientY: cy + 40 };
  const limits = await page.evaluate(() => {
    const c = window.__debug.controls();
    return { lo: c.minPolarAngle, hi: c.maxPolarAngle, speed: c.rotateSpeed, h: document.getElementById('gl').clientHeight };
  });
  const perPx = ((2 * Math.PI) / limits.h) * limits.speed * 0.5; // input.js PAD_TURN: half a mouse drag's speed

  // 1. a pinch: Chrome sends wheel events with ctrlKey; fingers apart give a negative deltaY
  let a = await view();
  await wheel({ ...at, ctrlKey: true, deltaY: -6.5 }, 8);
  await zoomed();
  let b = await view();
  check(
    'pinch out zooms in',
    b.zoom > a.zoom * 1.3 && near(turn(a.theta, b.theta), 0, 1e-4) && near(b.phi, a.phi, 1e-4),
    `zoom ${a.zoom.toFixed(3)} → ${b.zoom.toFixed(3)}, turned ${turn(a.theta, b.theta).toFixed(5)}`,
  );
  await wheel({ ...at, ctrlKey: true, deltaY: 6.5 }, 8);
  await zoomed();
  let c = await view();
  check('pinch in zooms back out', near(c.zoom, a.zoom, a.zoom * 0.01), `zoom ${b.zoom.toFixed(3)} → ${c.zoom.toFixed(3)}`);
  check(
    'the point under the pinch stays put',
    near(c.x, a.x, 0.02) && near(c.z, a.z, 0.02),
    `moved ${(c.x - a.x).toFixed(4)}, ${(c.z - a.z).toFixed(4)}`,
  );

  // 2. two fingers sliding sideways turn the view, and it neither moves nor zooms
  a = await view();
  await wheel({ ...at, deltaX: -8.5, deltaY: 0 }, 20); // fingers to the right
  await settle(300);
  b = await view();
  check(
    'two fingers sideways turn the view',
    near(turn(a.theta, b.theta), -170 * perPx, 0.01) &&
      near(b.zoom, a.zoom, 1e-6) &&
      near(b.x, a.x, 1e-4) &&
      near(b.z, a.z, 1e-4),
    `turned ${turn(a.theta, b.theta).toFixed(4)} rad (expected ${(-170 * perPx).toFixed(4)}), zoom ${b.zoom.toFixed(3)}, moved ${(b.x - a.x).toFixed(4)}`,
  );
  await wheel({ ...at, deltaX: 8.5, deltaY: 0 }, 20);
  await settle(300);
  c = await view();
  check('and back the other way', near(turn(a.theta, c.theta), 0, 0.005), `off by ${turn(a.theta, c.theta).toFixed(5)}`);

  // 3. two fingers up and down tilt it, never past the tilts the mouse is held to
  a = await view();
  await wheel({ ...at, deltaX: 0, deltaY: 7.25 }, 6);
  await settle(300);
  b = await view();
  check(
    'two fingers up and down tilt the view',
    Math.abs(b.phi - a.phi) > 0.02 && near(turn(a.theta, b.theta), 0, 1e-3) && near(b.zoom, a.zoom, 1e-6),
    `tilt ${a.phi.toFixed(3)} → ${b.phi.toFixed(3)}`,
  );
  await wheel({ ...at, deltaX: 0, deltaY: 40.5 }, 60);
  await settle(300);
  b = await view();
  await wheel({ ...at, deltaX: 0, deltaY: -40.5 }, 120);
  await settle(300);
  c = await view();
  check(
    'the tilt stays within its limits',
    b.phi <= limits.hi + 1e-3 && c.phi >= limits.lo - 1e-3 && b.phi > c.phi,
    `${c.phi.toFixed(3)} … ${b.phi.toFixed(3)} within ${limits.lo} … ${limits.hi}`,
  );
  await page.evaluate(() => window.__debug.api.resetView && window.__debug.api.resetView());
  await page.keyboard.press('Home');
  await settle(1200);

  // 4. Shift with two fingers moves the office
  a = await view();
  await wheel({ ...at, shiftKey: true, deltaX: -6.5, deltaY: -3.5 }, 20);
  await settle(300);
  b = await view();
  check(
    'Shift + two fingers move the office',
    Math.hypot(b.x - a.x, b.z - a.z) > 0.3 &&
      near(turn(a.theta, b.theta), 0, 1e-4) &&
      near(b.phi, a.phi, 1e-4) &&
      near(b.zoom, a.zoom, 1e-6),
    `moved ${Math.hypot(b.x - a.x, b.z - a.z).toFixed(3)} m, turned ${turn(a.theta, b.theta).toFixed(5)}`,
  );

  // 5. a right-button drag moves the office
  a = await view();
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'right' });
  for (let i = 1; i <= 10; i++) await page.mouse.move(cx + i * 12, cy + i * 6);
  await page.mouse.up({ button: 'right' });
  await settle(800);
  b = await view();
  check(
    'a right-button drag moves the office',
    Math.hypot(b.x - a.x, b.z - a.z) > 0.3 && near(turn(a.theta, b.theta), 0, 1e-3) && near(b.zoom, a.zoom, 1e-6),
    `moved ${Math.hypot(b.x - a.x, b.z - a.z).toFixed(3)} m, turned ${turn(a.theta, b.theta).toFixed(5)}`,
  );

  // 5b. a left-button drag (and three fingers on a MacBook with "Three-finger drag" on) turns the view, not moves it
  await still();
  a = await view();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(cx + i * 12, cy);
  await page.mouse.up();
  await still();
  b = await view();
  check(
    'a left-button drag turns the view',
    Math.abs(turn(a.theta, b.theta)) > 0.1 && Math.hypot(b.x - a.x, b.z - a.z) < 0.05 && near(b.zoom, a.zoom, 1e-6),
    `turned ${turn(a.theta, b.theta).toFixed(3)}, moved ${Math.hypot(b.x - a.x, b.z - a.z).toFixed(3)} m`,
  );

  // 6. a mouse wheel still zooms (a notch: whole 120s), once the last swipe is over
  await settle(600);
  await still();
  a = await view();
  await wheel({ ...at, deltaY: -100, wheelDeltaY: 120 }, 2);
  // the zoom eases in a step per animation frame, and a frame takes most of a second here: wait for the steps, not the clock
  await page.waitForFunction(z => window.__debug.camera().zoom > z, a.zoom * 1.2, { timeout: 15000 }).catch(() => {});
  b = await view();
  check(
    'a mouse wheel zooms',
    b.zoom > a.zoom * 1.2 && near(turn(a.theta, b.theta), 0, 1e-4),
    `zoom ${a.zoom.toFixed(3)} → ${b.zoom.toFixed(3)}`,
  );
  // a pinch right after a wheel notch, its zoom still easing in: the pinch wins, the wheel's zoom does not pull against it
  await wheel({ ...at, deltaY: -100, wheelDeltaY: 120 }, 2);
  await wheel({ ...at, ctrlKey: true, deltaY: 6.5 }, 1);
  a = await view();
  await zoomed();
  b = await view();
  check(
    'a pinch stops a wheel zoom still easing in',
    b.zoom <= a.zoom + 1e-6 && b.zoom > a.zoom * 0.93, // the pinch's own few percent, and nothing of the wheel's
    `zoom ${a.zoom.toFixed(3)} → ${b.zoom.toFixed(3)} after the pinch`,
  );

  // 7. Safari: gesture events carry the pinch's scale and the twist of the two fingers
  a = await view();
  await gesture('gesturestart', { ...at, scale: 1, rotation: 0 });
  await gesture('gesturechange', { ...at, scale: 0.8, rotation: 2 }); // a pinch wobbles a little: no turn yet
  await zoomed();
  b = await view();
  check(
    'Safari pinch zooms without turning',
    near(b.zoom, a.zoom * 0.8, a.zoom * 0.01) && near(turn(a.theta, b.theta), 0, 1e-4),
    `zoom ${a.zoom.toFixed(3)} → ${b.zoom.toFixed(3)}`,
  );
  await gesture('gesturechange', { ...at, scale: 0.8, rotation: 8 });
  await gesture('gesturechange', { ...at, scale: 0.8, rotation: 28 });
  await gesture('gestureend', { ...at, scale: 0.8, rotation: 28 });
  await settle(300);
  c = await view();
  check(
    'Safari twist turns the view',
    near(turn(b.theta, c.theta), (20 * Math.PI) / 180, 0.005),
    `turned ${((turn(b.theta, c.theta) * 180) / Math.PI).toFixed(2)}° for a 20° twist`,
  );

  console.log(lines.join('\n'));
  if (errs.length) console.log('page errors:', errs);
  console.log(fails.length || errs.length ? `input: ${fails.length} failed` : `input: ok (${lines.length} checks)`);
  await browser.close();
  srv.close();
  process.exit(fails.length || errs.length ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
