/* Zooming in must not stutter. A zoom passes the threshold of a finer furniture level for every model in view at once,
 * and making a level ready costs the main thread time (unpacking meshes, fixing materials, sending pictures to the GPU).
 * The streamer (js/stage/stream.js) therefore fetches the files while the view moves, but does that work only once the
 * view holds still, one piece a frame; pictures are unpacked away from the main thread and let go once the GPU has them.
 * This test checks it, on the real office files:
 *   1. the app as it runs: after a zoom the finer level arrives, and no decoded picture is kept in memory;
 *   2. a streamer of its own, stepped with a clock of its own (16 ms a frame, whatever this machine's speed):
 *      a pinch (no picture unpacked, nothing sent to the GPU, nothing finer drawn while the view moves; the files are
 *      fetched meanwhile), the rest after it (everything arrives, at most one level given its turn a frame), a level the
 *      zoom went on past (dropped without being unpacked), and a long move (work trickles through).
 *   node test/stream-test.cjs
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const et = require('./engine-test.cjs');
const APP = path.join(__dirname, '..');

(async () => {
  const pre = et.preflight();
  if (pre) {
    console.log('stream-test: skipped, ' + pre);
    return;
  }
  const srv = await et.serve(null),
    url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  const errs = [];
  page.on('pageerror', e => errs.push('uncaught ' + e.message));
  page.on('console', m => {
    if (/^stream:/.test(m.text())) errs.push(m.text().slice(0, 160));
  });
  await page.addInitScript('window.__debug = { level: 0 };\n' + fs.readFileSync(APP + '/test/mock-runtime.js', 'utf8'));
  await page.goto(url + 'index.html');
  const settled = () =>
    page.waitForFunction(
      () => {
        const d = window.__debug,
          st = d.api && d.api.info().stream;
        return document.getElementById('stage-note').hidden && d.G && d.G().office && st && !st.loading;
      },
      null,
      { timeout: 900000, polling: 250 },
    );
  await settled();
  const fails = [],
    check = (ok, what) => {
      console.log((ok ? '  ok    ' : '  FAIL  ') + what);
      if (!ok) fails.push(what);
    };

  // 1. the app as it runs
  console.log('The app, zoomed in on a thing with pictures of its own:');
  const t0 = Date.now();
  const want = await page.evaluate(async () => {
    const d = window.__debug,
      G = d.G(),
      c = d.camera(),
      ctl = d.controls(),
      off = c.position.clone().sub(ctl.target),
      { dpr } = await import('/js/stage/graphics.js'),
      { engine } = await import('/js/stage/pipeline.js'),
      st = await (await fetch('/scene/stream.json')).json(),
      LV = st.levels;
    // look at a thing that has pictures of its own, as its file says: few do, and a view this close holds only a few things
    const pictures = async file => {
      const b = await (await fetch('/scene/stream/' + file)).arrayBuffer(),
        head = new Uint8Array(b, 20, new DataView(b).getUint32(12, true)); // a .glb opens with its list of contents
      return (JSON.parse(new TextDecoder().decode(head)).images || []).length;
    };
    const a = G.anchors.SEAT_Tommy || G.center;
    let at = [a.x, G.floorY, a.z];
    for (const it of st.instances)
      if (await pictures(st.models[it.m].files[1])) {
        at = [it.t[12], G.floorY + it.t[13], it.t[14]];
        break;
      }
    ctl.target.set(...at);
    c.position.copy(ctl.target).add(off);
    const share = engine && engine.level < 1 ? 1 : 0.5; // the error allowed: a whole device pixel on Low, half of one otherwise
    c.zoom = Math.min(ctl.maxZoom, G.unit / dpr / (share * Math.sqrt(LV[1] * LV[2]))); // the middle of level 1's zooms, if the app zooms that far
    c.updateProjectionMatrix();
    let L = LV.length - 1;
    while (L > 0 && LV[L] > (G.unit / c.zoom / dpr) * share) L--;
    return L; // the level this view asks for
  });
  await page
    .waitForFunction(() => window.__debug.api.info().stream.loading > 0, null, { timeout: 120000, polling: 50 })
    .catch(() => {});
  await settled();
  await page.waitForTimeout(2500); // a few frames: a level is drawn the frame after its last picture went up
  const app = await page.evaluate(() => {
    let s = window.__debug.sun();
    while (s.parent) s = s.parent;
    const seen = new Set(),
      n = { bitmap: 0, kept: 0, other: 0 };
    s.traverse(o => {
      if (!o.isInstancedMesh || !o.userData.stream || !o.visible) return;
      for (const k in o.material) {
        const t = o.material[k];
        if (!t || !t.isTexture || seen.has(t)) continue;
        seen.add(t);
        const im = t.image;
        if (t.isDataTexture || im instanceof HTMLCanvasElement) continue; // made by the app (the whiteboard, the big screen), not from a file
        if (im && typeof im.close === 'function') im.width ? n.kept++ : n.bitmap++;
        else n.other++;
      }
    });
    return { ...n, stream: window.__debug.api.info().stream };
  });
  console.log(
    `  ${((Date.now() - t0) / 1000).toFixed(1)} s to arrive here; drawn at levels 0-3: ${app.stream.levels.join(', ')}`,
  );
  check(
    want < app.stream.levels.length - 1 && app.stream.levels[want] > 0 && !app.stream.loading && !app.stream.held,
    `the finer level arrived (${app.stream.levels[want]} models at level ${want})`,
  );
  check(
    app.bitmap > 0 && !app.other,
    `the furniture's pictures were unpacked away from the main thread (${app.bitmap} bitmaps, ${app.other} not)`,
  );
  check(!app.kept, `no decoded picture is kept once the GPU has it (${app.kept} of ${app.bitmap + app.kept} kept)`);

  // 2. a streamer of its own, with a clock of its own
  const r = await page.evaluate(async () => {
    const { T, G, camera, renderer } = await import('/js/stage/core.js'),
      { makeStreamer } = await import('/js/stage/stream.js'),
      { dpr } = await import('/js/stage/graphics.js'),
      { engine } = await import('/js/stage/pipeline.js');
    const d = window.__debug,
      ctl = d.controls(),
      st = await (await fetch('/scene/stream.json')).json(),
      out = { notes: [] };
    // the app's own frames and streamer stop here: from now on only the streamer below works, at the pace it is stepped
    G.stream.stop();
    window.requestAnimationFrame = () => 0;
    await new Promise(res => setTimeout(res, 400));
    let bitmaps = 0,
      uploads = 0;
    const realBitmap = window.createImageBitmap,
      realInit = renderer.initTexture.bind(renderer);
    window.createImageBitmap = (...a) => (bitmaps++, realBitmap(...a));
    renderer.initTexture = t => (uploads++, realInit(t));
    // the models round one desk, without the few that are hundreds of megabytes at full detail
    const a = G.anchors.SEAT_Tommy || G.center,
      near = new Set(),
      p = new T.Vector3();
    for (const it of st.instances) {
      p.setFromMatrixPosition(new T.Matrix4().fromArray(it.t));
      if (Math.hypot(p.x - a.x, p.z - a.z) < 1.6 && st.models[it.m] && st.models[it.m].vram[0] < 60e6) near.add(it.m);
    }
    const sub = {
      ...st,
      models: Object.fromEntries(Object.entries(st.models).filter(([id]) => near.has(id))),
      instances: st.instances.filter(it => near.has(it.m)),
    };
    out.models = near.size;
    const LV = st.levels,
      share = engine && engine.level < 1 ? 1 : 0.5, // the error allowed: a whole device pixel on Low, half of one otherwise
      zoomFor = L => G.unit / dpr / (share * Math.sqrt(Math.max(LV[L], 0.0004) * LV[L + 1])), // the middle of level L's zooms
      park = z => {
        const off = camera.position.clone().sub(ctl.target);
        ctl.target.set(a.x, G.floorY, a.z);
        camera.position.copy(ctl.target).add(off);
        camera.zoom = z;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
      },
      wait = ms => new Promise(res => setTimeout(res, ms));
    let now = 1e6;
    const fresh = async () => {
      const fetched = [],
        s = makeStreamer(
          sub,
          async f => {
            const b = await (await fetch('/scene/stream/' + f)).arrayBuffer();
            fetched.push(f);
            return b;
          },
          new T.Group(),
        );
      await s.ready;
      return { s, fetched };
    };
    // frames with the view held still, until nothing is on its way (or `limit` frames)
    const rest = async (s, limit = 4000) => {
      let frames = 0,
        mostTurns = 0;
      for (; frames < limit; frames++) {
        const before = s.stats().held;
        s.update((now += 16));
        mostTurns = Math.max(mostTurns, before - s.stats().held);
        await wait(8);
        if (!s.stats().loading && frames > 12) break;
      }
      return { frames, mostTurns };
    };
    const levelOf = f => {
      for (const m of Object.values(sub.models)) if (m.files.includes(f)) return m.files.indexOf(f);
      return -1;
    };

    // a. a pinch from level 2 to level 1, then rest
    {
      const { s, fetched } = await fresh();
      park(zoomFor(2));
      await rest(s);
      const at2 = s.stats();
      out.a = { at2: at2.levels.slice() };
      const b0 = bitmaps,
        u0 = uploads,
        f0 = fetched.length,
        z0 = camera.zoom,
        z1 = zoomFor(1);
      let frames = 0,
        shownFiner = 0,
        t0 = now;
      // 40 frames of zooming, then the fingers keep moving a little until three files wait (well under a "long move")
      for (; frames < 320; frames++) {
        const k = Math.min(1, (frames + 1) / 40);
        camera.zoom = z0 * Math.pow(z1 / z0, k) * (frames >= 40 ? 1 + 0.004 * (frames % 2 ? 1 : -1) : 1);
        camera.updateProjectionMatrix();
        s.update((now += 4));
        shownFiner = Math.max(shownFiner, s.stats().levels[1] + s.stats().levels[0]);
        await wait(8);
        if (frames >= 40 && s.stats().held >= 3) break;
      }
      const moving = s.stats();
      Object.assign(out.a, {
        moveMs: now - t0,
        fetchedMoving: fetched.length - f0,
        heldMoving: moving.held,
        pendingMoving: moving.pending.length,
        bitmapsMoving: bitmaps - b0,
        uploadsMoving: uploads - u0,
        shownFinerMoving: shownFiner,
        busyMoving: s.busy(),
      });
      // the fingers stop: nothing for REST ms, then it all arrives
      camera.zoom = z1;
      camera.updateProjectionMatrix();
      s.update((now += 16)); // the last move
      let early = 0;
      for (let i = 0; i < 8; i++) {
        s.update((now += 16)); // 128 ms after the last move: still on hold
        await wait(8);
        early = Math.max(early, bitmaps - b0, uploads - u0);
      }
      out.a.earlyWork = early;
      const got = await rest(s);
      const end = s.stats();
      Object.assign(out.a, {
        framesToArrive: got.frames,
        mostTurns: got.mostTurns,
        end: end.levels.slice(),
        loading: end.loading,
        bitmaps: bitmaps - b0,
        uploads: uploads - u0,
      });
      out.a.gpuMB = end.gpuMB;
      // b. from here a long move on to level 0: work trickles through
      const b1 = bitmaps,
        u1 = uploads,
        zA = camera.zoom,
        zB = zoomFor(0),
        work = [];
      let firstWork = -1;
      t0 = now;
      for (frames = 0; frames < 500; frames++) {
        const k = Math.min(1, (frames + 1) / 60);
        camera.zoom = zA * Math.pow(zB / zA, k) * (frames >= 60 ? 1 + 0.004 * (frames % 2 ? 1 : -1) : 1);
        camera.updateProjectionMatrix();
        const heldWas = s.stats().held,
          upWas = uploads;
        s.update((now += 16));
        if (s.stats().held < heldWas || uploads > upWas) {
          if (firstWork < 0) firstWork = now - t0;
          work.push(now); // a level was given its turn, or textures were sent up, in this frame
        }
        await wait(12);
      }
      const gaps = work.slice(1).map((w, i) => w - work[i]);
      out.b = {
        moveMs: now - t0,
        firstWorkMs: firstWork,
        workFrames: work.length,
        closest: gaps.length ? Math.min(...gaps) : null,
        bitmaps: bitmaps - b1,
        uploads: uploads - u1,
      };
      camera.zoom = zB;
      camera.updateProjectionMatrix();
      await rest(s);
      out.b.end = s.stats().levels.slice();
      out.b.loading = s.stats().loading;
      s.stop();
    }

    // c. a pinch that goes on past level 1 to level 0: the level-1 files on hold are dropped, not unpacked
    {
      const { s, fetched } = await fresh();
      park(zoomFor(2));
      await rest(s);
      const z0 = camera.zoom,
        z1 = zoomFor(1),
        zz = zoomFor(0),
        b0 = bitmaps;
      let frames = 0,
        t0 = now;
      for (; frames < 300; frames++) {
        const k = Math.min(1, (frames + 1) / 30);
        camera.zoom = z0 * Math.pow(z1 / z0, k) * (frames >= 30 ? 1 + 0.004 * (frames % 2 ? 1 : -1) : 1);
        camera.updateProjectionMatrix();
        s.update((now += 2));
        await wait(8);
        if (frames >= 30 && s.stats().held >= 3) break;
      }
      const heldFiles = s.stats().pending.slice(),
        heldAt1 = s.stats().held;
      for (frames = 0; frames < 30; frames++) {
        camera.zoom = z1 * Math.pow(zz / z1, (frames + 1) / 30);
        camera.updateProjectionMatrix();
        s.update((now += 4));
        await wait(4);
      }
      const moveMs = now - t0,
        bitmapsMoving = bitmaps - b0;
      // rest: the first turns go to the three level-1 loads, which let go without unpacking anything
      for (let i = 0; i < 9; i++) s.update((now += 16)); // 144 ms: still on hold
      let turns = 0,
        unpackedAt1 = 0;
      for (let i = 0; i < 40 && turns < heldAt1; i++) {
        const before = s.stats().held;
        s.update((now += 16));
        if (s.stats().held < before) turns++;
        await wait(40); // long enough for a picture to start unpacking, had the file been read
        unpackedAt1 = Math.max(unpackedAt1, bitmaps - b0);
      }
      let shown1 = 0;
      for (let frames = 0; frames < 4000; frames++) {
        s.update((now += 16));
        shown1 = Math.max(shown1, s.stats().levels[1]);
        await wait(8);
        if (!s.stats().loading && frames > 12) break;
      }
      out.c = {
        moveMs,
        heldAt1,
        heldLevels: heldFiles.map(levelOf),
        bitmapsMoving,
        turns,
        unpackedAt1,
        shown1,
        end: s.stats().levels.slice(),
        loading: s.stats().loading,
        fetched1: fetched.filter(f => levelOf(f) === 1).length,
        fetched0: fetched.filter(f => levelOf(f) === 0).length,
      };
      s.stop();
    }

    // d. a pinch to level 1, then the view goes somewhere else before it rests: what was on hold is let go unread
    {
      const { s, fetched } = await fresh();
      park(zoomFor(2));
      await rest(s);
      const z0 = camera.zoom,
        z1 = zoomFor(1),
        b0 = bitmaps,
        u0 = uploads,
        x0 = camera.position.x;
      let frames = 0;
      for (; frames < 300; frames++) {
        const k = Math.min(1, (frames + 1) / 30);
        camera.zoom = z0 * Math.pow(z1 / z0, k) * (frames >= 30 ? 1 + 0.004 * (frames % 2 ? 1 : -1) : 1);
        camera.updateProjectionMatrix();
        s.update((now += 2));
        await wait(8);
        if (frames >= 30 && s.stats().held >= 3) break;
      }
      const heldThere = s.stats().held,
        f0 = fetched.length;
      for (frames = 0; frames < 20; frames++) {
        camera.position.x = x0 + (frames + 1) * 2; // 40 m to the side: none of these models is in view there
        camera.updateMatrixWorld(true);
        s.update((now += 4));
        await wait(4);
      }
      await rest(s);
      await wait(300); // long enough for a picture to start unpacking, had a file been read
      const away = s.stats();
      Object.assign((out.d = {}), {
        heldThere,
        bitmapsAway: bitmaps - b0,
        uploadsAway: uploads - u0,
        fetchedAway: fetched.length - f0,
        away: away.levels.slice(),
        heldAway: away.held,
        loadingAway: away.loading,
      });
      // and back: the level is asked for again and arrives
      for (frames = 0; frames < 20; frames++) {
        camera.position.x = x0 + (19 - frames) * 2;
        camera.updateMatrixWorld(true);
        s.update((now += 4));
        await wait(4);
      }
      await rest(s);
      out.d.back = s.stats().levels.slice();
      out.d.loadingBack = s.stats().loading;
      s.stop();
    }
    return out;
  });
  const { a, b, c, d } = r;
  console.log(`A streamer of its own (${r.models} models round one desk), stepped by the test's clock:`);
  console.log(`  a pinch of ${a.moveMs} ms from level 2 to level 1 (drawn before: ${a.at2.join(', ')})`);
  check(
    a.fetchedMoving > 0 && a.heldMoving >= 1,
    `files are fetched while the view moves (${a.fetchedMoving} fetched, ${a.heldMoving} waiting for the view to rest)`,
  );
  check(a.bitmapsMoving === 0, `no picture is unpacked while the view moves (${a.bitmapsMoving})`);
  check(a.uploadsMoving === 0, `nothing is sent to the GPU while the view moves (${a.uploadsMoving} textures)`);
  check(a.shownFinerMoving === 0, `nothing finer is drawn while the view moves (${a.shownFinerMoving} models)`);
  check(a.busyMoving === false, 'the frames of the move count as the machine\'s own (not "furniture arriving")');
  check(a.earlyWork === 0, `still nothing 128 ms after the fingers stop (${a.earlyWork})`);
  check(
    a.end[1] > 0 && a.loading === 0,
    `at rest the level arrives: ${a.end[1]} models at level 1 after ${a.framesToArrive} frames (${a.bitmaps} pictures unpacked, ${a.uploads} textures sent up)`,
  );
  check(a.mostTurns <= 1, `at 60 frames a second, at most one level is given its turn in a frame (${a.mostTurns})`);
  console.log(`  a move of ${b.moveMs} ms on to level 0`);
  check(b.firstWorkMs >= 1500, `nothing for the first 1.5 s (first work after ${b.firstWorkMs} ms)`);
  check(
    b.workFrames > 0 && (b.closest === null || b.closest >= 300),
    `then work trickles through: ${b.workFrames} frames with work, never closer than ${b.closest} ms`,
  );
  check(b.end[0] > 0 && b.loading === 0, `at rest everything in view is at level 0 (${b.end.join(', ')})`);
  console.log(`  a pinch of ${c.moveMs} ms from level 2 past level 1 to level 0`);
  check(c.heldAt1 >= 1 && c.heldLevels.every(L => L === 1), `level-1 files were fetched and on hold on the way (${c.heldAt1})`);
  check(
    c.turns === c.heldAt1 && c.bitmapsMoving === 0 && c.unpackedAt1 === 0,
    `they are dropped without being unpacked (${c.turns} turns, ${c.unpackedAt1} pictures unpacked)`,
  );
  check(
    c.shown1 === 0 && c.end[0] > 0 && c.loading === 0,
    `level 0 arrives, level 1 is never drawn (${c.end.join(', ')}; ${c.fetched1} level-1 and ${c.fetched0} level-0 files fetched)`,
  );
  console.log('  a pinch to level 1, then the view goes 40 m to the side before it rests');
  check(
    d.heldThere >= 1 && d.bitmapsAway === 0 && d.uploadsAway === 0 && d.heldAway === 0 && d.loadingAway === 0,
    `what was on hold is let go unread: ${d.heldThere} on hold, ${d.bitmapsAway} pictures unpacked, ${d.uploadsAway} textures sent up, ${d.fetchedAway} more files fetched`,
  );
  check(d.away[0] + d.away[1] === 0, `nothing finer stays loaded for models out of view (${d.away.join(', ')})`);
  check(d.back[1] > 0 && d.loadingBack === 0, `back at the desk the level is asked for again and arrives (${d.back.join(', ')})`);
  check(!errs.length, 'no errors on the page' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await browser.close();
  srv.close();
  console.log(fails.length ? `stream-test: ${fails.length} FAILED` : 'stream-test: all passed');
  process.exit(fails.length ? 1 : 0);
})();
