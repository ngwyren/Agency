/* The quick rays (js/stage/rays.js) against three.js's own Raycaster, on the real office: every ray must meet the same
 * thing at the same distance, to the last digit. The rays are the ones seats are measured with (round every chair and
 * sofa: sixteen ways at two heights, the backrest and desk-edge rays, the rays down onto the cushion), a few thousand at
 * random through the office (level, straight down and at any angle), rays round a chair that has just been moved, and rays
 * at made-up meshes of the kinds the office does not have (two-sided, inside-out, without an index, several materials,
 * an instanced mesh showing only some of its copies, a mesh too small for a grid). It also checks that the list of spare
 * seats is worked out once and kept while finer furniture is loading: working it out again on every call is what froze the
 * office for a second at a time.
 *   node test/rays-test.cjs        RAYS=6000 for more random rays
 * It prints how long each way took; the times are this machine's processor, not a phone's or a laptop's.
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
  const settled = () =>
    page.waitForFunction(
      () => {
        const d = window.__debug,
          st = d.api && d.api.info().stream;
        return document.getElementById('stage-note').hidden && d.G && d.G().office && st && !st.loading;
      },
      null,
      { timeout: 900000 },
    );
  await settled();
  await page.waitForTimeout(1500);

  const fails = [];
  const r = await page.evaluate(async N => {
    const d = window.__debug,
      { castRay } = await import('/js/stage/rays.js'),
      { T, world } = await import('/js/stage/core.js'),
      G = d.G();
    world.updateMatrixWorld(true);
    const ref = new T.Raycaster();
    ref.layers.enable(2);
    const real = o => o.isMesh && !o.userData.stream && o.material && o.material.visible !== false,
      solid = o => real(o) && !(o.material.transparent && o.material.opacity < 0.5);
    // three's own way: every hit under the office, nearest first, then the first that counts
    const old = (q, keep) => {
      ref.ray.origin.set(q[0], q[1], q[2]);
      ref.ray.direction.set(q[3], q[4], q[5]).normalize();
      ref.near = q[6];
      ref.far = q[7];
      const h = ref.intersectObject(world, true).find(h => keep(h.object));
      return h ? { distance: h.distance, object: h.object, instanceId: h.instanceId } : null;
    };
    const quick = (q, keep) => castRay(world, ref.layers, q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7], keep);
    const out = { sets: {}, wrong: [] };
    const compare = (name, rays, keep = solid) => {
      let t = performance.now();
      const a = rays.map(q => old(q, keep));
      const msOld = performance.now() - t;
      t = performance.now();
      const b = rays.map(q => quick(q, keep));
      const msNew = performance.now() - t;
      let hit = 0,
        bad = 0;
      rays.forEach((q, i) => {
        const x = a[i],
          y = b[i];
        if (x) hit++;
        const same = x && y ? x.distance === y.distance && x.object === y.object && x.instanceId === y.instanceId : !x && !y;
        if (same) return;
        bad++;
        if (out.wrong.length < 12)
          out.wrong.push({
            set: name,
            ray: q.map(v => +v.toFixed(4)),
            three: x && [x.distance, x.object.userData.shadowOf || x.object.name, x.instanceId],
            quick: y && [y.distance, y.object.userData.shadowOf || y.object.name, y.instanceId],
          });
      });
      out.sets[name] = { rays: rays.length, hit, bad, msThree: +msOld.toFixed(1), msQuick: +msNew.toFixed(1) };
    };
    // a random number generator with a fixed start, so a failure can be run again
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0), seed / 4294967296),
      between = (a, b) => a + (b - a) * rnd(),
      y0 = G.floorY,
      B = G.bounds;

    // 1. The rays seats are measured with, or the same rays around lowered desks in a standing office.
    const target = G.standing ? /desk|reception|conference/i : /chair|sofa|stool|bench|armchair|couch/i;
    const seats = d
      .boxes()
      .filter(b => target.test(b.key))
      .map(b => [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2]);
    const level = [],
      down = [];
    for (const [x, z] of seats) {
      for (let k = 0; k < 16; k++) {
        const yaw = (k / 16) * Math.PI * 2,
          fx = Math.sin(yaw),
          fz = Math.cos(yaw);
        for (const h of [0.47, 0.49, 0.72, 0.88]) level.push([x + fx * 0.05, y0 + h, z + fz * 0.05, -fx, 0, -fz, 0, 0.8]);
        if (k % 4) continue;
        for (const h of [0.7, 0.8, 0.95, 1.1]) level.push([x + fx * 0.05, y0 + h, z + fz * 0.05, -fx, 0, -fz, 0, 0.8]);
        for (const h of [0.66, 0.8]) level.push([x, y0 + h, z, fx, 0, fz, 0.15, 1.2]);
        for (let s = 0; s <= 5; s++) down.push([x + fx * 0.05 * s, y0 + 1, z + fz * 0.05 * s, 0, -1, 0, 0, 1]);
      }
    }
    compare('around workstations, level', level);
    compare('around workstations, down (glass counts)', down, real);

    // 2. at random through the office
    const anyLevel = [],
      anyDown = [],
      anyWay = [];
    for (let i = 0; i < N; i++) {
      const a = between(0, Math.PI * 2);
      anyLevel.push([
        between(B.min.x, B.max.x),
        y0 + between(0.03, 2.3),
        between(B.min.z, B.max.z),
        Math.sin(a),
        0,
        Math.cos(a),
        rnd() < 0.3 ? 0.15 : 0,
        between(0.3, 3),
      ]);
    }
    for (let i = 0; i < N / 2; i++)
      anyDown.push([
        between(B.min.x, B.max.x),
        y0 + between(0.9, 1.4),
        between(B.min.z, B.max.z),
        0,
        -1,
        0,
        0,
        between(0.8, 1.5),
      ]);
    for (let i = 0; i < N / 2; i++)
      anyWay.push([
        between(B.min.x, B.max.x),
        y0 + between(0.1, 2.3),
        between(B.min.z, B.max.z),
        between(-1, 1),
        between(-1, 1),
        between(-1, 1),
        rnd() < 0.3 ? between(0, 0.4) : 0,
        between(0.2, 6),
      ]);
    compare('at random, level', anyLevel);
    compare('at random, straight down', anyDown, real);
    compare('at random, any way', anyWay);

    // 3. a piece of furniture that has just been moved: the rays must meet it where it now is
    const piece = G.stream.copies(() => true).find(cp => (G.standing ? /whiteboard/i.test(cp.id) : /chair/i.test(cp.key)));
    if (piece) {
      const p = new T.Vector3().setFromMatrixPosition(piece.M),
        moved = piece.M.clone().setPosition(p.x + 0.31, p.y, p.z + 0.17),
        round = (cx, cz) => {
          const rays = [];
          for (let k = 0; k < 24; k++) {
            const a = (k / 24) * Math.PI * 2;
            for (const h of [0.3, 0.5, 0.72, 0.88, 1.05])
              rays.push([cx + Math.sin(a) * 0.9, y0 + h, cz + Math.cos(a) * 0.9, -Math.sin(a), 0, -Math.cos(a), 0, 1.4]);
          }
          for (let i = 0; i < 60; i++) rays.push([cx + between(-0.4, 0.4), y0 + 1.3, cz + between(-0.4, 0.4), 0, -1, 0, 0, 1.3]);
          return rays;
        };
      quick([p.x, y0 + 0.8, p.z + 1, 0, 0, -1, 0, 2], solid); // (so the piece's place is known before it moves)
      G.stream.move(piece.id, piece.i, moved);
      world.updateMatrixWorld(true);
      compare('a piece of furniture just moved', [...round(p.x + 0.31, p.z + 0.17), ...round(p.x, p.z)]);
      G.stream.move(piece.id, piece.i, piece.M);
      world.updateMatrixWorld(true);
      compare('the piece put back', round(p.x, p.z));
    } else out.noMovable = true;

    // 4. made-up meshes of kinds the office does not have, well above the roof so nothing else is near
    const top = B.max.y + 20,
      made = new T.Group(),
      knot = new T.TorusKnotGeometry(0.5, 0.18, 120, 16),
      mat = side => new T.MeshBasicMaterial({ side });
    const put = (m, x, turn = 0, scale = [1, 1, 1]) => {
      m.position.set(x, top, 0);
      m.rotation.set(turn, turn * 0.7, turn * 0.3);
      m.scale.set(...scale);
      made.add(m);
      return m;
    };
    put(new T.Mesh(knot, mat(T.FrontSide)), 0, 0.4);
    put(new T.Mesh(knot, mat(T.BackSide)), 3, 1.1, [1, 0.6, 1.4]);
    put(new T.Mesh(knot, mat(T.DoubleSide)), 6, 2.0, [-1, 1, 1]); // mirrored: its faces turn the other way
    put(new T.Mesh(knot.toNonIndexed(), mat(T.FrontSide)), 9, 0.2);
    put(
      new T.Mesh(
        new T.BoxGeometry(1, 1, 1),
        [0, 1, 2, 3, 4, 5].map(() => mat(T.FrontSide)),
      ),
      12,
      0.6,
    ); // several materials
    put(new T.Mesh(new T.PlaneGeometry(1.5, 1.5), mat(T.DoubleSide)), 15, 0.9); // two triangles: no grid
    const part = new T.BufferGeometry().copy(knot);
    part.setDrawRange(300, 3000); // only a stretch of its triangles is drawn, so only that stretch can be met
    put(new T.Mesh(part, mat(T.DoubleSide)), 18, 0.5);
    const many = put(new T.InstancedMesh(knot, mat(T.DoubleSide), 6), 21, 0.3),
      mm = new T.Matrix4();
    for (let i = 0; i < 6; i++) many.setMatrixAt(i, mm.makeRotationY(i).setPosition(i * 1.6, (i % 2) * 0.5, (i % 3) * 0.7));
    many.count = 4; // the last two are not shown, so no ray may meet them
    many.instanceMatrix.needsUpdate = true;
    world.add(made);
    world.updateMatrixWorld(true);
    const atMade = [];
    for (let i = 0; i < 2500; i++)
      atMade.push([
        between(-2, 31),
        top + between(-1.5, 2),
        between(-2.5, 2.5),
        between(-1, 1),
        between(-0.6, 0.6),
        between(-1, 1),
        rnd() < 0.3 ? between(0, 0.5) : 0,
        between(0.3, 5),
      ]);
    compare('made-up meshes', atMade);
    world.remove(made);

    // 5. the spare seats: worked out once, and the same list again
    const s1 = d.spareSeats(),
      s2 = d.spareSeats();
    out.seats = { standing: G.standing, count: s1.length, kept: s1 === s2 };
    return out;
  }, +process.env.RAYS || 3000);

  for (const [name, s] of Object.entries(r.sets)) {
    const speed = s.msQuick > 0 ? (s.msThree / s.msQuick).toFixed(0) + '× quicker' : '';
    console.log(
      `${s.bad ? 'FAIL' : 'ok  '} ${name}: ${s.rays} rays, ${s.hit} meet something, ${s.bad} differ; three ${s.msThree} ms, quick ${s.msQuick} ms ${speed}`,
    );
    if (s.bad) fails.push(`${name}: ${s.bad} of ${s.rays} rays differ from three's`);
    if (!s.hit) fails.push(`${name}: no ray met anything, so nothing was compared`);
  }
  for (const w of r.wrong) console.log('   differs:', JSON.stringify(w));
  if (r.noMovable) fails.push('no movable furniture for the test');
  if (r.seats.standing ? r.seats.count !== 0 : !r.seats.count) fails.push('spare seats do not match the layout');
  if (!r.seats.kept) fails.push('the spare seats were worked out again on the next call');

  // finer furniture loading (zoom in close) must not make the spare seats be worked out again
  const before = await page.evaluate(() => {
    const d = window.__debug,
      c = d.camera(),
      t = d.controls().target,
      G = d.G(),
      a = G.anchors.SEAT_Michael || G.center,
      off = c.position.clone().sub(t);
    window.__seats = d.spareSeats();
    window.__while = { calls: 0, again: 0, worst: 0, loading: 0 };
    const tick = () => {
      const w = window.__while,
        st = d.api.info().stream,
        t0 = performance.now(),
        s = d.spareSeats(),
        ms = performance.now() - t0;
      w.calls++;
      if (st && st.loading) w.loading++;
      if (s !== window.__seats) w.again++;
      w.worst = Math.max(w.worst, ms);
      if (!w.stop) setTimeout(tick, 40);
    };
    setTimeout(tick, 40); // (not once a frame: a frame can take a second here while detail loads)
    t.set(a.x, G.floorY, a.z);
    c.position.copy(t).add(off);
    c.zoom = 7;
    c.updateProjectionMatrix();
    d.api.wake(8000);
    return window.__seats.length;
  });
  await page.waitForTimeout(6000);
  const w = await page.evaluate(() => ((window.__while.stop = true), window.__while));
  console.log(
    `${w.again ? 'FAIL' : 'ok  '} spare seats while finer furniture loads: ${w.calls} calls, ${w.loading} while loading, worked out again ${w.again} times, slowest call ${w.worst.toFixed(2)} ms (${before} seats)`,
  );
  if (w.again) fails.push(`the spare seats were worked out again ${w.again} times while finer furniture was loading`);
  if (!w.loading) console.log('   (nothing was loading during this check: the zoom asked for no finer furniture)');

  for (const e of errs) fails.push(e);
  await browser.close();
  srv.close();
  if (fails.length) {
    console.log('\nFAILED\n - ' + fails.join('\n - '));
    process.exit(1);
  }
  console.log('\nrays: all the same as three.js');
})();
