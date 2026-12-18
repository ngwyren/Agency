/* Seated on the seat, not in it (js/stage/seatfit.js, chairs.js, seating.js), on the real office. What is measured is what
 * is drawn: every triangle of a seated person's skin against every triangle of the furniture round them (the middle level
 * of detail), and the length of the curve where the two cut each other. Before seats were measured and bodies fitted,
 * that was 3 to 17 metres per person at a desk (boots in the cushion, armrests through the hips, the belly in the desk).
 *   at their desks      everyone, both bodies: no more than a graze, and the fit within its limits;
 *   steady              seated and settled, nobody's body moves more than a few millimetres from one frame to the next
 *                       (the lean to the keyboard apart, which comes and goes with typing);
 *   the dining table    two people walk to it: the chairs are pulled out, sat on, stay as far out as the belly needs,
 *                       never turn under their sitter, and are back in their places after their sitters left;
 *   armchairs           the lounge and accent chairs: nobody sits sideways on them or with an armrest through a hip;
 *   facing              on every spare seat with a backrest behind it, the sitter faces the way the seat itself does.
 * Fingers on a desk or table top are not counted: hands rest and type there (reach.js).
 *   node test/sit-test.cjs
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const et = require('./engine-test.cjs');
const APP = path.join(__dirname, '..');

const GRAZE = 0.3, // metres of cut curve a seated person may have (a boot's edge on a cushion, a sleeve on an armrest)
  STEP = 0.012; // metres a settled body may move in one frame

(async () => {
  const srv = await et.serve(null),
    url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: 900, height: 640 } });
  const errs = [];
  page.on('pageerror', e => errs.push('uncaught ' + e.message));
  await page.addInitScript('window.__debug = { level: 0 };\n' + fs.readFileSync(APP + '/test/mock-runtime.js', 'utf8'));
  await page.goto(url + 'index.html');
  await page.waitForFunction(
    () => {
      const d = window.__debug;
      return (
        d.G &&
        d.G().office &&
        document.getElementById('stage-note').hidden &&
        Object.keys(d.chars).length >= 6 &&
        Object.values(d.chars).every(c => c.model)
      );
    },
    null,
    { timeout: 900000, polling: 500 },
  );
  await page.waitForTimeout(2000);

  const r = await page.evaluate(async () => {
    window.requestAnimationFrame = () => 0; // the test steps the office itself
    await new Promise(res => setTimeout(res, 300));
    const { T, G, world } = await import('/js/stage/core.js'),
      { parseGlb } = await import('/js/stage/office.js');
    const d = window.__debug,
      chars = d.chars,
      st = await (await fetch('/scene/stream.json')).json();

    // --- the furniture as drawn (level 1), as world triangles in a grid
    const CELL = 0.04,
      models = {};
    async function modelTris(id) {
      if (models[id]) return models[id];
      const g = await parseGlb(await (await fetch('/scene/stream/' + st.models[id].files[1])).arrayBuffer());
      g.scene.updateMatrixWorld(true);
      const tris = [],
        v = new T.Vector3();
      g.scene.traverse(o => {
        if (!o.isMesh) return;
        const P = o.geometry.attributes.position,
          I = o.geometry.index,
          n = I ? I.count : P.count;
        for (let k = 0; k < n; k += 3) {
          const t = new Float32Array(9);
          for (let q = 0; q < 3; q++) {
            v.fromBufferAttribute(P, I ? I.getX(k + q) : k + q).applyMatrix4(o.matrixWorld);
            t.set([v.x, v.y, v.z], q * 3);
          }
          tris.push(t);
        }
      });
      return (models[id] = tris);
    }
    const group = world.getObjectByName('STREAM');
    async function around(x, z, R) {
      world.updateMatrixWorld(true);
      const tris = [],
        names = [],
        M = new T.Matrix4(),
        p = new T.Vector3(),
        v = new T.Vector3();
      for (const cp of G.stream.copies(() => true)) {
        M.multiplyMatrices(group.matrixWorld, cp.M);
        p.setFromMatrixPosition(M);
        const [a, b] = cp.box,
          r = (Math.hypot(b[0] - a[0], b[2] - a[2]) / 2) * new T.Vector3().setFromMatrixScale(cp.M).x;
        if (Math.hypot(p.x - x, p.z - z) > R + r) continue;
        for (const t of await modelTris(cp.id)) {
          const w = new Float32Array(9);
          for (let q = 0; q < 3; q++) {
            v.set(t[q * 3], t[q * 3 + 1], t[q * 3 + 2]).applyMatrix4(M);
            w.set([v.x, v.y, v.z], q * 3);
          }
          tris.push(w);
          names.push(cp.key);
        }
      }
      const grid = new Map();
      tris.forEach((t, i) => {
        const lo = [0, 1, 2].map(k => Math.floor(Math.min(t[k], t[3 + k], t[6 + k]) / CELL)),
          hi = [0, 1, 2].map(k => Math.floor(Math.max(t[k], t[3 + k], t[6 + k]) / CELL));
        if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > 4000) return; // a huge triangle (a floor)
        for (let a = lo[0]; a <= hi[0]; a++)
          for (let b = lo[1]; b <= hi[1]; b++)
            for (let c = lo[2]; c <= hi[2]; c++) {
              const k = a + ',' + b + ',' + c;
              let l = grid.get(k);
              if (!l) grid.set(k, (l = []));
              l.push(i);
            }
      });
      return { tris, names, grid };
    }
    // the length of the segment where triangle A cuts triangle B (0: they do not)
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
      cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
      dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    function cut(A, B) {
      const b0 = [B[0], B[1], B[2]],
        b1 = [B[3], B[4], B[5]],
        b2 = [B[6], B[7], B[8]],
        n = cross(sub(b1, b0), sub(b2, b0)),
        nl = Math.hypot(...n);
      if (nl < 1e-12) return 0;
      const a = [
          [A[0], A[1], A[2]],
          [A[3], A[4], A[5]],
          [A[6], A[7], A[8]],
        ],
        dist = a.map(p => dot(sub(p, b0), n) / nl);
      if ((dist[0] > 0 && dist[1] > 0 && dist[2] > 0) || (dist[0] < 0 && dist[1] < 0 && dist[2] < 0)) return 0;
      const pts = [];
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3,
          di = dist[i],
          dj = dist[j];
        if (di > 0 !== dj > 0) {
          const k = di / (di - dj);
          pts.push([a[i][0] + (a[j][0] - a[i][0]) * k, a[i][1] + (a[j][1] - a[i][1]) * k, a[i][2] + (a[j][2] - a[i][2]) * k]);
        }
      }
      if (pts.length < 2) return 0;
      const [p, q] = pts,
        dir = sub(q, p);
      let t0 = 0,
        t1 = 1;
      for (const [u, w] of [
        [b0, b1],
        [b1, b2],
        [b2, b0],
      ]) {
        const e = cross(n, sub(w, u)),
          f0 = dot(sub(p, u), e),
          f1 = f0 + dot(dir, e);
        if (f0 < 0 && f1 < 0) return 0;
        if (f0 < 0) t0 = Math.max(t0, f0 / (f0 - f1));
        else if (f1 < 0) t1 = Math.min(t1, f0 / (f0 - f1));
      }
      return t1 <= t0 ? 0 : Math.hypot(...dir) * (t1 - t0);
    }
    // how much of someone's skin (hands apart) cuts the furniture round them, and the piece it cuts most
    async function cuts(c) {
      const env = await around(c.root.position.x, c.root.position.z, 0.9),
        by = {},
        v = new T.Vector3();
      let total = 0;
      c.root.updateMatrixWorld(true); // (people are not under the office: this also refreshes each skin's bind matrix)
      c.model.traverse(o => {
        if (!o.isSkinnedMesh || !o.visible) return;
        const P = o.geometry.attributes.position,
          I = o.geometry.index,
          SI = o.geometry.attributes.skinIndex,
          SW = o.geometry.attributes.skinWeight,
          n = I ? I.count : P.count,
          pos = new Float32Array(P.count * 3);
        for (let j = 0; j < P.count; j++) {
          o.getVertexPosition(j, v).applyMatrix4(o.matrixWorld);
          pos.set([v.x, v.y, v.z], j * 3);
        }
        for (let k = 0; k < n; k += 3) {
          const t = new Float32Array(9),
            j0 = I ? I.getX(k) : k;
          for (let q = 0; q < 3; q++) {
            const j = I ? I.getX(k + q) : k + q;
            t.set([pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]], q * 3);
          }
          let bi = 0,
            bw = -1;
          for (let q = 0; q < 4; q++) {
            const w = SW.getComponent(j0, q);
            if (w > bw) [bw, bi] = [w, SI.getComponent(j0, q)];
          }
          if (/Hand/.test(o.skeleton.bones[bi].name)) continue;
          const lo = [0, 1, 2].map(a => Math.floor(Math.min(t[a], t[3 + a], t[6 + a]) / CELL)),
            hi = [0, 1, 2].map(a => Math.floor(Math.max(t[a], t[3 + a], t[6 + a]) / CELL)),
            seen = new Set();
          for (let a = lo[0]; a <= hi[0]; a++)
            for (let b = lo[1]; b <= hi[1]; b++)
              for (let cc = lo[2]; cc <= hi[2]; cc++) {
                const l = env.grid.get(a + ',' + b + ',' + cc);
                if (!l) continue;
                for (const i of l) {
                  if (seen.has(i)) continue;
                  seen.add(i);
                  const len = cut(t, env.tris[i]);
                  if (len < 1e-5) continue;
                  total += len;
                  by[env.names[i]] = (by[env.names[i]] || 0) + len;
                }
              }
        }
      });
      const most = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
      return { total, most: most ? `${most[0]} ${(most[1] * 100).toFixed(0)} cm` : '' };
    }
    // the worst of a few looks, some seconds apart
    async function worst(ids, looks, gap) {
      const out = {};
      for (let s = 0; s < looks; s++) {
        d.sim(gap);
        for (const id of ids) {
          const c = chars[id];
          if (!(c.w.sit > 0.9)) continue;
          const m = await cuts(c);
          if (!out[id] || m.total > out[id].total) out[id] = m;
        }
      }
      return out;
    }
    const put = (id, s) => {
      const c = chars[id];
      c.path = null;
      c.onArrive = null;
      c.root.position.set(s.x, G.floorY, s.z);
      c.yaw = c.tyaw = s.yaw || 0;
      c.w.sit = c.tw.sit = 1;
      c.spot = 'meet';
      d.takeSeat(c, s);
    };
    const seatsOf = re => d.spareSeats().filter(s => re.test(s.key));
    const res = {};

    // --- at their desks
    d.sim(8);
    const ids = Object.keys(chars);
    for (const id of ids) if (!(chars[id].w.sit > 0.9) && G.anchors['SEAT_' + id]) d.sitAt(id, 'SEAT_' + id);
    d.sim(4);
    res.desks = await worst(ids, 3, 2.1);
    res.fits = Object.fromEntries(ids.map(id => [id, d.fitOf(id)]));
    res.onChair = Object.fromEntries(ids.map(id => [id, (d.chairOf(id) || {}).chair || null]));

    // --- steady: the body in its own frame, frame by frame
    const last = {},
      step = {};
    for (let t = 0; t < 12; t += 1 / 30) {
      d.sim(1 / 30);
      for (const id of ids) {
        const c = chars[id],
          u = c.ch,
          p = c.model.position,
          z = p.z - (c.scoot || 0) * c.w.type * c.w.sit, // (the lean to the keyboard comes and goes with typing: reach.js)
          w = c.model.scale.x * 0.3; // (drawn narrower: what that moves a flank by)
        if (!(c.w.sit > 0.99) || !u || u.phase !== 'sat' || c.path) {
          last[id] = null;
          continue;
        }
        if (last[id])
          step[id] = Math.max(
            step[id] || 0,
            Math.hypot(p.x - last[id][0], p.y - last[id][1], z - last[id][2]) + Math.abs(w - last[id][3]),
          );
        last[id] = [p.x, p.y, z, w];
      }
    }
    res.step = step;

    // --- facing: every spare seat against its own furniture's +z
    world.updateMatrixWorld(true);
    const copies = G.stream.copies(() => true);
    res.facing = d.spareSeats().map(s => {
      let own = null,
        bd = 0.6;
      for (const cp of copies) {
        if ('seat:' + cp.key !== s.key) continue;
        const e = cp.M.elements,
          dd = Math.hypot(e[12] - s.x, e[14] - s.z);
        if (dd < bd) [bd, own] = [dd, Math.atan2(e[8], e[10])];
      }
      const off = own == null ? null : Math.abs(Math.atan2(Math.sin(s.yaw - own), Math.cos(s.yaw - own)));
      return { key: s.key, x: s.x, z: s.z, off };
    });

    // --- the dining table: walked to, pulled out, sat on, left
    const dining = seatsOf(/dchair/i),
      pair = [
        ['Tommy', dining[0]],
        ['Franklin', dining[2]],
      ].filter(([id, s]) => chars[id] && s);
    res.dining = { seats: dining.length, people: {} };
    if (pair.length) {
      for (const [id, s] of pair) d.goTo(id, { ...s });
      let sat = 0;
      for (let t = 0; t < 60 && sat < pair.length; t++) {
        d.sim(1);
        sat = pair.filter(([id]) => (d.chairOf(id) || {}).phase === 'sat').length;
      }
      d.sim(5);
      const w = await worst(
        pair.map(p => p[0]),
        2,
        1.5,
      );
      for (const [id] of pair) res.dining.people[id] = { chair: d.chairOf(id), fit: d.fitOf(id), cut: w[id] || null };
      for (const [id] of pair) d.goHome(id);
      let home = false;
      for (let t = 0; t < 45 && !home; t++) {
        d.sim(1);
        home = d
          .chairs()
          .filter(ch => /dchair/i.test(ch.model))
          .every(ch => ch.back < 1e-3 && Math.abs(ch.turn) < 1e-3 && !ch.by);
      }
      res.dining.home = home;
      res.dining.chairs = d
        .chairs()
        .filter(ch => /dchair/i.test(ch.model))
        .map(ch => ({ back: ch.back, turn: ch.turn, by: ch.by || null }));
    }

    // --- armchairs: one of each body on the lounge chairs and on the accent chairs
    const arm = [
      ['Jason', seatsOf(/esra/i)[0]],
      ['Trevor', seatsOf(/esra/i)[1]],
      ['Niko', seatsOf(/accent/i)[0]],
      ['CJ', seatsOf(/accent/i)[1]],
    ].filter(([id, s]) => chars[id] && s);
    d.sim(1);
    for (let k = 0; k < 6; k++) {
      for (const [id, s] of arm) if (!(chars[id].w.sit > 0.9 && chars[id].seat && chars[id].seat.key === s.key)) put(id, s);
      d.sim(1);
    }
    const aw = await worst(
      arm.map(a => a[0]),
      2,
      1.5,
    );
    res.arm = Object.fromEntries(arm.map(([id, s]) => [id, { seat: s.key, cut: aw[id] || null, fit: d.fitOf(id) }]));
    return res;
  });

  // --- the verdict
  const fails = [],
    cm = x => (x * 100).toFixed(1) + ' cm';
  console.log('at their desks (cut curve, hands apart; the fit):');
  for (const [id, m] of Object.entries(r.desks)) {
    const f = r.fits[id] || {};
    console.log(
      `  ${id.padEnd(9)} ${cm(m.total).padStart(8)}  ${(r.onChair[id] || 'no chair').padEnd(32)} up ${(f.up ?? 0).toFixed(3)} fwd ${(f.fwd ?? 0).toFixed(3)} side ${(f.side ?? 0).toFixed(3)} narrow ${(f.s ?? 1).toFixed(3)} shoulders ${(f.tuck || []).map(x => x.toFixed(3))} keep ${(f.keep ?? 0).toFixed(3)}  ${m.most}`,
    );
    if (m.total > GRAZE) fails.push(`${id} at their desk: ${cm(m.total)} of skin through the furniture (${m.most})`);
    if (!r.fits[id]) fails.push(`${id} at their desk has no fit`);
    else if (
      !(
        f.s >= 0.849 &&
        Math.abs(f.side) <= 0.0401 &&
        f.up >= -0.0601 &&
        f.up <= 0.1201 &&
        f.keep <= 0.2201 &&
        f.tuck.every(t => t <= 0.0651)
      )
    )
      fails.push(`${id}'s fit is outside its limits: ${JSON.stringify(f)}`);
  }
  if (Object.keys(r.desks).length < 6) fails.push(`only ${Object.keys(r.desks).length} people were seated at their desks`);
  console.log('steady (the most a settled body moved in one frame):');
  for (const [id, s] of Object.entries(r.step)) {
    console.log(`  ${id.padEnd(9)} ${(s * 1000).toFixed(1)} mm`);
    if (s > STEP) fails.push(`${id}'s body jumped ${(s * 1000).toFixed(1)} mm in one frame while seated`);
  }
  if (Object.keys(r.step).length < 4) fails.push(`only ${Object.keys(r.step).length} people were settled long enough to watch`);
  const askew = r.facing.filter(s => s.off == null || s.off > 0.2);
  console.log(`facing: ${r.facing.length - askew.length} of ${r.facing.length} spare seats faced the way the seat does`);
  for (const s of askew)
    console.log(
      `  askew: ${s.key} at ${s.x.toFixed(2)}, ${s.z.toFixed(2)}: ${s.off == null ? 'no furniture found' : ((s.off * 180) / Math.PI).toFixed(0) + '°'}`,
    );
  if (askew.length > 1) fails.push(`${askew.length} spare seats are sat on askew: ${askew.map(s => s.key).join(', ')}`); // (the sofa's far end has no backrest behind it)
  if (r.facing.some(s => /accent/i.test(s.key) && !(s.off < 0.2))) fails.push('an accent chair is sat on sideways');
  console.log(`the dining table (${r.dining.seats} chairs):`);
  for (const [id, p] of Object.entries(r.dining.people)) {
    const ch = p.chair || {};
    console.log(
      `  ${id.padEnd(9)} ${ch.phase || 'not seated'} on ${ch.chair || '-'}, out ${(ch.back ?? 0).toFixed(3)} m, turned ${(ch.turn ?? 0).toFixed(3)}; cut ${p.cut ? cm(p.cut.total) + ' ' + p.cut.most : '-'}`,
    );
    if (ch.phase !== 'sat' || !/dchair/i.test(ch.chair || ''))
      fails.push(`${id} did not sit down on a dining chair (${JSON.stringify(ch)})`);
    else {
      if (Math.abs(ch.turn) > 1e-3) fails.push(`${id}'s dining chair is turned under them (${ch.turn.toFixed(3)} rad)`);
      if (!(ch.back > 0.02)) fails.push(`${id}'s dining chair did not stay out from the table (${ch.back.toFixed(3)} m)`);
      if (!p.cut || p.cut.total > GRAZE)
        fails.push(
          `${id} at the dining table: ${p.cut ? cm(p.cut.total) + ' through the furniture (' + p.cut.most + ')' : 'not measured'}`,
        );
    }
  }
  if (Object.keys(r.dining.people).length < 2) fails.push('the dining chairs were not found');
  else if (!r.dining.home) fails.push(`the dining chairs were not pushed back in: ${JSON.stringify(r.dining.chairs)}`);
  console.log(`  chairs back in their places after their sitters left: ${r.dining.home}`);
  console.log('armchairs:');
  for (const [id, a] of Object.entries(r.arm)) {
    console.log(`  ${id.padEnd(9)} ${a.seat.padEnd(32)} cut ${a.cut ? cm(a.cut.total) + ' ' + a.cut.most : '-'}`);
    if (!a.cut) fails.push(`${id} was not seated on ${a.seat}`);
    else if (a.cut.total > GRAZE)
      fails.push(`${id} on ${a.seat}: ${cm(a.cut.total)} of skin through the furniture (${a.cut.most})`);
  }
  if (Object.keys(r.arm).length < 4) fails.push('the lounge and accent chairs were not found');
  for (const e of errs) fails.push(e);

  await browser.close();
  srv.close();
  if (fails.length) {
    console.log('\nFAIL');
    for (const f of fails) console.log('  ' + f);
    process.exit(1);
  }
  console.log('\nsit: ok');
})();
