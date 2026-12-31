/* The Auto graphics setting, as graphics.js decides it: which step of the ladder it is on after a run of frame times.
 * The frame times are made up: each case is a pretend machine (its frame time on each step of the ladder) fed straight to
 * gfxWatch, with a clock of the test's own, so the app's own frames stay out of it. This covers the decisions, not how fast
 * a real machine draws. The cases:
 *   a machine that holds 60 climbs to the top; one that cannot hold a step it climbed to comes back down and stays;
 *   a GPU that misses every other refresh (a steady 30 on a 60 Hz screen, a steady 40 on a 120 Hz one) steps down
 *   until it holds 60;
 *   a browser capped at 30 from the start, and a 40 Hz screen, keep their picture;
 *   a cap that begins mid-visit costs four steps, then the picture comes back and stays;
 *   a slow machine with uneven frames goes to the bottom and loses its shadows;
 *   frames stalled by furniture arriving cost no step (and no step up is tried meanwhile), except on a slow machine once
 *   it has gone on for 15 s.
 * On a retina screen (2x), where the ladder has all of its eight steps.
 *   node test/auto-test.cjs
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
  const page = await browser.newPage({ viewport: { width: 450, height: 300 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push('uncaught ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200));
  });
  // no fixed level here: the app starts in Auto
  await page.addInitScript('window.__debug = {};\n' + fs.readFileSync(APP + '/test/mock-runtime.js', 'utf8'));
  await page.goto(url + 'index.html');
  await page.waitForFunction(
    () => window.__debug.G && window.__debug.G().office && document.getElementById('stage-note').hidden,
    null,
    { timeout: 600000 },
  );
  const out = await page.evaluate(async () => {
    const { gfx, gfxLoading, gfxWatch, setGfx } = await import('/js/stage/graphics.js');
    const { setShadows } = await import('/js/stage/lighting.js');
    const { renderer } = await import('/js/stage/core.js');
    const { engine } = await import('/js/stage/pipeline.js');
    /* A clock of the test's own, far ahead of the page's, so the app's own frames are never judged meanwhile. The pauses
       the app takes are kept: 1.8 s after each change of step (shaders compile), 2.5 s after the shadows change. */
    let now = performance.now() + 1e7;
    // the step to Low and back waits for its shaders; here every step takes effect at once
    const { turns } = engine;
    engine.turns = () => false;
    const start = (step, screen) => {
      setShadows(true);
      engine.level = [2, 2, 2, 1, 1, 1, 0, 0][step]; // the level of that step (see LADDER)
      now += 1e6;
      Object.assign(gfx, {
        mode: 'auto',
        step,
        avg: 16.7,
        jit: 4,
        calm: now + 1800,
        slowN: 0,
        fastN: 0,
        climbedAt: 0,
        blocked: {},
        long: false,
        screen,
        cap: 0,
        held: 0,
        noGain: 0,
        from: -1,
        cut: false,
        loadFrom: 0,
      });
    };
    // a machine is its frame time on each step of the ladder: machine(step, frame number) in ms
    // (`loading`: furniture is arriving meanwhile, as the frame loop tells Auto before each frame it has it judge)
    const run = (machine, n, loading = false) => {
      for (let i = 0; i < n; i++) {
        const ft = machine(gfx.step, i);
        now += ft;
        gfxLoading(loading, now);
        const calm = gfx.calm,
          step = gfx.step,
          shadows = renderer.shadowMap.enabled;
        gfxWatch(ft, now, 3);
        if (gfx.step !== step || gfx.calm !== calm) gfx.calm = now + 1800;
        if (renderer.shadowMap.enabled !== shadows) gfx.calm = now + 2500;
      }
    };
    const at = () => ({
      step: gfx.step,
      cap: Math.round(gfx.cap * 10) / 10,
      shadows: renderer.shadowMap.enabled,
      level: engine.level,
      blocked: Object.keys(gfx.blocked).map(Number),
    });
    const r = { mode: gfx.mode, started: gfx.step };
    const fast = () => 16.7,
      thirty = () => 33.3,
      uneven = (s, i) => (i % 2 ? 62 : 40);

    start(3, 16.7);
    run(fast, 2500);
    r.climbs = at();

    start(1, 16.7);
    run(s => (s === 0 ? 33.3 : 16.7), 1000);
    r.cameBack = at();
    run(s => (s === 0 ? 33.3 : 16.7), 3000);
    r.stays = at();

    start(1, 8.3);
    run(s => (s === 0 ? 25 : 16.7), 4000);
    r.missed120 = at();

    start(3, 16.7);
    run(s => (s <= 3 ? 33.3 : 16.7), 3000);
    r.missed60 = at();

    start(3, 16.7);
    run(s => (s <= 5 ? 33.3 : 16.7), 3000);
    r.needsThree = at();

    start(3, 16.7);
    run(s => [50, 50, 50, 50, 33.3, 16.7, 16.7, 16.7][s], 3000);
    r.gains = at();

    start(3, 33.3);
    run(thirty, 1500);
    r.cappedFromStart = at();

    start(3, 25);
    run(() => 25, 1500);
    r.screen40 = at();

    start(3, 0);
    run(thirty, 1500);
    r.unknown30 = at();

    start(3, 0);
    run(() => 25, 1500);
    r.unknown40 = at();

    start(3, 16.7);
    run(fast, 200);
    run(thirty, 330);
    r.capMidway = at(); // four steps down by now
    run(thirty, 200);
    r.capFound = at();
    run(thirty, 1500);
    r.capStays = at();
    run(fast, 60);
    r.capGone = at();
    run(fast, 2500);
    r.capGoneClimbs = at();

    start(6, 16.7);
    run(fast, 150);
    run(thirty, 200);
    r.capLowMidway = at(); // at the bottom, shadows cut
    run(thirty, 400);
    r.capLow = at();

    start(3, 16.7);
    run(uneven, 1500);
    r.slow = at();

    start(1, 16.7);
    gfx.mode = 'high';
    run(uneven, 600);
    r.fixed = at();

    // furniture arriving: frames stall (here 30 ms, with a 90 ms one every tenth) for 9 s, on a machine that holds 60
    const stalls = (s, i) => (i % 10 ? 30 : 90);
    start(3, 16.7);
    run(stalls, 250, true);
    r.loading = at();
    run(fast, 120);
    r.loaded = at();
    run(fast, 2500);
    r.loadedClimbs = at();
    // no step is tried while more is arriving (a step tried then would fail, and be lost for the visit)
    start(3, 16.7);
    run(fast, 800, true);
    r.loadingFast = at();
    // a slow machine on a slow connection: furniture arrives for a minute, and after 15 s Auto helps all the same
    start(3, 16.7);
    run(uneven, 250, true);
    r.loadingSlow = at();
    run(uneven, 900, true);
    r.loadingSlowLater = at();

    engine.turns = turns;
    localStorage.removeItem('dmc-gfx-step'); // Auto opens on the step it held last; forget the cases' own, as on a first visit
    setGfx('auto');
    return r;
  });
  // the cases went through every level many times over; the app must still draw afterwards (back in Auto, on Medium). The last
  // case ends on Low, and the way back builds its shaders before the level changes: seconds here, so wait for the change, not
  // the clock. If it never comes, the check below says so.
  await page
    .waitForFunction(() => window.__debug.api.info().gfx.tier === 1, null, { timeout: 60000, polling: 100 })
    .catch(() => {});
  const alive = await page.evaluate(() => {
    const g = window.__debug.api.info().gfx;
    return { mode: g.mode, tier: g.tier, drawing: !!window.__debug.engine() };
  });
  await browser.close();
  srv.close();
  let bad = 0;
  const check = (name, got, want) => {
    const ok = Object.keys(want).every(k => JSON.stringify(got[k]) === JSON.stringify(want[k]));
    if (!ok) bad++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${JSON.stringify(got)}${ok ? '' : '   expected ' + JSON.stringify(want)}`);
  };
  check('starts in Auto on Medium', { mode: out.mode, started: out.started }, { mode: 'auto', started: 3 });
  check('holds 60 on every step: climbs to the top', out.climbs, { step: 0, level: 2, cap: 0, blocked: [] });
  check('30 on the top step of a 60 Hz screen: comes back down', out.cameBack, { step: 1, blocked: [0], cap: 0 });
  check('and does not try that step again', out.stays, { step: 1, blocked: [0] });
  check('40 on the top step of a 120 Hz screen: comes back down', out.missed120, { step: 1, blocked: [0], cap: 0 });
  check('30 on Medium, 60 one step lower: steps down once', out.missed60, { step: 4, cap: 0, shadows: true });
  check('30 until the third step down: gets all three', out.needsThree, { step: 6, cap: 0, shadows: true });
  check('each step helps a little: stops where 60 is reached', out.gains, { step: 5, cap: 0, shadows: true });
  check('browser capped at 30 from the start: picture kept', out.cappedFromStart, { step: 3, level: 1, shadows: true, cap: 0 });
  check('40 Hz screen: picture kept', out.screen40, { step: 3, shadows: true });
  check('screen not known, steady 30: picture kept', out.unknown30, { step: 3 });
  check('screen not known, steady 40: picture kept', out.unknown40, { step: 3 });
  check('cap begins mid-visit: four steps are tried', out.capMidway, { step: 7, shadows: true });
  check('they change nothing: the picture comes back', out.capFound, { step: 3, cap: 33.3, shadows: true, level: 1 });
  check('and stays', out.capStays, { step: 3, cap: 33.3, shadows: true });
  check('the cap goes away', out.capGone, { step: 3, cap: 0 });
  check('and Auto climbs again', out.capGoneClimbs, { step: 0 });
  check('cap begins on a low step: shadows cut at the bottom', out.capLowMidway, { step: 7, shadows: false });
  check('then picture and shadows come back', out.capLow, { step: 6, cap: 33.3, shadows: true });
  check('slow machine, uneven frames: bottom, no shadows', out.slow, { step: 7, shadows: false, cap: 0, level: 0 });
  check('a level picked in the menu is left alone', out.fixed, { step: 1, shadows: true });
  check('furniture arriving, frames stall for 9 s: the picture is kept', out.loading, { step: 3, shadows: true, blocked: [] });
  check('it has arrived, the machine holds 60: still kept', out.loaded, { step: 3, blocked: [] });
  check('and Auto climbs as before', out.loadedClimbs, { step: 0, blocked: [] });
  check('no step up is tried while furniture arrives', out.loadingFast, { step: 3, blocked: [] });
  check('slow machine, furniture arriving for a minute: kept for 15 s', out.loadingSlow, { step: 3, shadows: true });
  check('then stepped down all the same', out.loadingSlowLater, { step: 7, shadows: false });
  check('afterwards the app is back in Auto and drawing', alive, { mode: 'auto', tier: 1, drawing: true });
  if (errs.length) {
    bad++;
    console.log('FAIL page errors: ' + errs.join(' | '));
  }
  console.log(bad ? `FAILED: ${bad}` : 'Auto graphics: all cases passed');
  process.exit(bad ? 1 : 0);
})();
