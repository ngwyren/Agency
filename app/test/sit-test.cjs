/* Seated on the seat, not in it (js/stage/seatfit.js, chairs.js, seating.js), on the real office. What is measured is what
 * is drawn: every triangle of a seated person's skin against every triangle of the furniture round them (the middle level
 * of detail), and the length of the curve where the two cut each other. Before seats were measured and bodies fitted,
 * that was 3 to 17 metres per person at a desk (boots in the cushion, armrests through the hips, the belly in the desk).
 * For the standing layout, check the same skin against the desks while typing and the table after walking to it.
 * For a seated layout:
 *   at their desks      everyone, both bodies: no more than a graze, and the fit within its limits;
 *   steady              seated and settled, nobody's body moves more than a few millimetres from one frame to the next
 *                       (the lean to the keyboard apart, which comes and goes with typing);
 *   the dining table    two people walk to it: the chairs are pulled out, sat on, stay as far out as the belly needs,
 *                       never turn under their sitter, and are back in their places after their sitters left (when
 *                       nobody's body fits between those chairs' arms, nobody is sent there: seats that fit);
 *   seats that fit      nobody is handed a break seat their body does not fit between the arms of (the lounge and accent
 *                       armchairs and the dining chairs are narrower than a crewmate's bean), and
 *                       on every seat taken nobody sits up above the cushion, on the seat's arms;
 *   the reading chairs  one of each body walks to one, pulls it out, sits and leaves, like the dining chairs;
 *   seats that stay     the sofa: walked to, stood in front of, sat on and left, by one of each body;
 *   the meeting table   everyone on their meeting seat at once: no more than a graze, nobody out of shape or up on arms;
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
  PASSING = 7, // and at any moment while they get on a seat or off it (walking into a seat and sitting down in it: 9 to 24)
  STEP = 0.012, // metres a settled body may move in one frame
  PERCH = 0.06; // metres someone's underside may be above the cushion they sit on (more: they sit up on the seat's arms)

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
          if (!G.standing && !(c.w.sit > 0.9)) continue;
          const m = await cuts(c);
          if (!out[id] || m.total > out[id].total) out[id] = m;
        }
      }
      return out;
    }
    const seatsOf = re => d.spareSeats().filter(s => re.test(s.key));
    const res = {};
    /* Getting on a seat and off it: frame by frame until `done`, the most skin through the furniture of each of `ids` while
       they are within a step of the seat or part way down, and whether they took it from a spot in front (perch.js). */
    async function passing(ids, seconds, done) {
      const most = {},
        spot = {};
      for (let t = 0; t < seconds; t += 1 / 30) {
        d.sim(1 / 30, 1 / 30);
        for (const id of ids) {
          const c = chars[id],
            u = d.chairOf(id) || {},
            P = c.root.position,
            at = c.path && c.dest ? c.dest : c.seat,
            part = (c.w.sit > 0.02 && c.w.sit < 0.98) || (u.phase && u.phase !== 'sat') || (c.perch && c.perch.stage === 'turn');
          if (c.perch && c.perch.stage === 'on') spot[id] = true;
          if (!part && (!c.path || !at || Math.hypot(P.x - at.x, P.z - at.z) > 1.2)) continue;
          const m = await cuts(c);
          if (!most[id] || m.total > most[id].total)
            most[id] = { ...m, sit: c.w.sit, phase: u.phase || (c.perch ? c.perch.stage : '-') };
        }
        if (done()) break;
      }
      return { most, spot };
    }

    if (G.standing) {
      d.api.setAmbient(false);
      const ids = Object.keys(chars);
      const meeting = ids.filter(id => G.anchors['MEET_' + id]);
      const issues = [];
      if (d.chairs().length || d.spareSeats().length || d.places().some(p => p.sit)) issues.push('unexpected seating');
      if (st.look === 'cobalt') {
        if (Object.keys(st.models).some(k => /^plant-/.test(k)) || st.instances.some(o => /^plant-/.test(o.m)))
          issues.push('unexpected plant in the standing studio');
        if (
          document.querySelectorAll('#pins .agent .tag .nm').length !== ids.length ||
          document.querySelector('#pins .agent .tag .dot')
        )
          issues.push('expected one name and no dot on each badge');
        const lenses = new Set();
        for (const id of ids) {
          const tint = {},
            finished = new Set();
          chars[id].model.traverse(o => {
            if (!o.isSkinnedMesh || !o.visible) return;
            tint[o.material.name] = o.material.color.getHex();
            if (o.material.colorNode) finished.add(o.material.name);
          });
          // the material holds the person's own colour, and the finish (crew-look.js) paints suit and rim white over it
          for (const part of ['BodyColor', 'VisorRim'])
            if (!finished.has(part) || tint[part] !== tint.Visor) issues.push(id + ' needs the white finish on ' + part);
          if (tint.Visor == null || tint.Visor === 0xffffff || lenses.has(tint.Visor))
            issues.push(id + ' needs a distinct tinted visor');
          lenses.add(tint.Visor);
        }
        // Check the actual markers, including hand-ins. Every hop
        // between two designated stops must exist in the painted network.
        const { spans, tiles, tracks, spacing } = await import('/js/stage/studio-routes.js');
        const { pitch, columns, rows, offset } = tiles;
        if (columns * pitch >= 22.4 || rows * pitch >= 16.4 || offset !== pitch / 2)
          issues.push('the grid must leave a complete white perimeter');
        const aligned = (n, step) => Math.abs(n / step - Math.round(n / step)) < 1e-5;
        for (const { m, t } of st.instances) {
          if (!aligned(t[12], pitch / 16) || !aligned(t[14], pitch / 16)) issues.push('off-grid asset ' + m);
          if (!m.endsWith('-keyboard')) continue;
          // All eight paired peripherals share the monitor axis. Check in the
          // display frame so both desk rows and the rotated Mac are covered.
          const screens = st.instances.filter(item => item.m + '-keyboard' === m);
          const matched = screens.filter(({ t: u }) => {
            const dx = t[12] - u[12],
              dz = t[14] - u[14];
            return Math.abs(dx * u[0] + dz * u[2]) < 0.001 && Math.abs(dx * u[8] + dz * u[10] - pitch / 4) < 0.001;
          });
          if (matched.length !== 1) issues.push('keyboard alignment at ' + t[12] + ',' + t[14]);
        }
        const key = p => Math.round(p.x * 10000) + ',' + Math.round(p.z * 10000);
        const links = new Set();
        for (const line of spans)
          for (let j = 1; j < line.length; j++) {
            const a = key(line[j - 1]),
              b = key(line[j]);
            links.add(a + '>' + b);
            links.add(b + '>' + a);
          }
        if (
          ['bk-water-dispenser', 'bk-water-bottle'].some(name => st.models[name] || st.instances.some(o => o.m === name)) ||
          d.places().some(p => p.kind === 'coffee') ||
          st.marks.ZONE_Pantry
        )
          issues.push('unexpected water prop or dispenser destination');
        for (const { points, offset, orange } of tracks) {
          let metres = 0;
          for (let i = 1; i < points.length; i++) {
            const a = points[i - 1],
              b = points[i];
            if (!links.has(key(a) + '>' + key(b))) issues.push('strip off the lane at ' + key(b));
            metres += Math.hypot(b.x - a.x, b.z - a.z);
          }
          if (offset < 0 || offset + metres / spacing > 2.00001) issues.push('strip distance exceeds the flow map');
          if (orange && (key(points[0]) !== key(points.at(-1)) || Math.abs(metres - 2 * spacing) > 1e-5))
            issues.push('discontinuous orange loop');
        }
        const stops = [...ids.map(d.homeOf), ...meeting.map(id => d.meetSpot(id)), ...d.places(), G.anchors.STAND_Report];
        const unique = [...new Map(stops.map(p => [key(p), p])).values()];
        for (const a of unique)
          for (const b of unique) {
            if (a === b) continue;
            const route = G.nav.path(a, b, false);
            if (route.length < 2 || route.some((p, i) => i && !links.has(key(route[i - 1]) + '>' + key(p))))
              issues.push('unmarked route from ' + key(a) + ' to ' + key(b));
          }
        // Reproduce the mid-aisle turn in both directions, including a
        // reassignment between two waypoints on the way home.
        const cj = chars.CJ,
          home = d.homeOf('CJ'),
          destination = d.meetSpot('CJ');
        d.goHome('CJ');
        d.sim(25);
        const onLine = p =>
          spans.some(line =>
            line.some((b, i) => {
              if (!i) return false;
              const a = line[i - 1],
                x = b.x - a.x,
                z = b.z - a.z;
              const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z)));
              return Math.hypot(p.x - a.x - t * x, p.z - a.z - t * z) < 0.002;
            }),
          );
        for (const target of [destination, home]) {
          d.goTo('CJ', target);
          for (let frame = 0; frame < 720 && cj.path; frame++) {
            if (target === home && frame === 133) d.goHome('CJ');
            d.sim(1 / 30);
            if (!onLine(cj.root.position)) {
              issues.push('CJ left the marked aisle at ' + key(cj.root.position));
              break;
            }
          }
          if (cj.path || key(cj.root.position) !== key(target)) issues.push('CJ missed ' + key(target));
        }
      }
      if (Object.values(G.anchors).some(a => a.sit)) issues.push('a standing anchor asks for a seated pose');
      const check = (id, spot) => {
        const c = chars[id],
          a = spot === 'desk' ? d.seatOf(id) : d.meetSpot(id);
        if (c.w.sit > 0.01 || c.tw.sit || c.seat || c.ch) issues.push(id + ' sat at ' + spot);
        if (c.path || c.spot !== spot || Math.hypot(c.root.position.x - a.x, c.root.position.z - a.z) > 0.15)
          issues.push(id + ' missed ' + spot);
      };
      for (const id of ids) d.goHome(id);
      d.sim(25);
      for (const id of ids) {
        Object.assign(chars[id], { st: 'work', mode: 'type', modeUntil: Infinity });
      }
      d.sim(2);
      for (const id of ids) {
        check(id, 'desk');
        const c = chars[id],
          clip = c.current?.getClip();
        if (!G.keys[id]?.glass || G.keys[id].top < 0.48 || G.keys[id].top > 0.54) issues.push(id + ' has no fitted keyboard');
        if (clip?.name !== 'StandTyping' || clip.tracks.some(t => /hip|leg|foot/i.test(t.name)))
          issues.push(id + ' typing with ' + clip?.name);
      }
      const desks = await worst(ids, 3, 0.67);
      for (const id of meeting) {
        const a = d.meetSpot(id);
        d.goTo(id, { ...a, spot: 'meet' });
        d.sim(0.75);
      }
      d.sim(30);
      for (const id of meeting) check(id, 'meet');
      const table = await worst(meeting, 2, 1.3);
      if (ids.length !== 8 || meeting.length !== 7) issues.push('some desks or meeting spots were not checked');
      return { standing: true, issues, desks, table };
    }

    // --- at their desks
    d.sim(8);
    const ids = Object.keys(chars),
      away = id => {
        const a = G.anchors['SEAT_' + id],
          P = chars[id].root.position;
        return !!a && Math.hypot(P.x - a.x, P.z - a.z) > 0.6;
      },
      strays = ids.filter(id => chars[id].w.sit > 0.9 && away(id)); // on a break seat by now: up and back to their desk
    for (const id of strays) d.goHome(id);
    for (let t = 0; t < 45 && strays.some(id => !(chars[id].w.sit > 0.98) || away(id) || chars[id].path); t++) d.sim(1);
    for (const id of ids) if ((!(chars[id].w.sit > 0.9) || away(id)) && G.anchors['SEAT_' + id]) d.sitAt(id, 'SEAT_' + id);
    d.sim(4);
    res.desks = await worst(ids, 3, 2.1);
    res.fits = Object.fromEntries(ids.map(id => [id, d.fitOf(id)]));
    res.onChair = Object.fromEntries(ids.map(id => [id, (d.chairOf(id) || {}).chair || null]));

    // --- steady: the body in its own frame, frame by frame
    const last = {},
      step = {};
    for (let t = 0; t < 12; t += 1 / 30) {
      const lean = Object.fromEntries(ids.map(id => [id, chars[id].scoot || 0])); // (a frame is drawn with the lean the frame before left)
      d.sim(1 / 30);
      for (const id of ids) {
        const c = chars[id],
          u = c.ch,
          p = c.model.position,
          z = p.z - lean[id] * c.w.type * c.w.sit, // (the lean to the keyboard comes and goes with typing: reach.js)
          w = c.model.scale.x * 0.3; // (were it drawn narrower: what that moves a flank by)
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
        ['Jason', dining[2]],
      ].filter(([id, s]) => chars[id] && s && d.suits(id, s));
    res.dining = { seats: dining.length, people: {}, fit: !!dining[0] && ids.some(id => d.suits(id, dining[0])) };
    if (pair.length) {
      for (const [id, s] of pair) d.goTo(id, { ...s });
      const who = pair.map(p => p[0]);
      res.dining.on = (await passing(who, 60, () => who.every(id => (d.chairOf(id) || {}).phase === 'sat'))).most;
      d.sim(5);
      const w = await worst(
        pair.map(p => p[0]),
        2,
        1.5,
      );
      for (const [id] of pair) res.dining.people[id] = { chair: d.chairOf(id), fit: d.fitOf(id), cut: w[id] || null };
      for (const [id] of pair) d.goHome(id);
      res.dining.off = (await passing(who, 12, () => who.every(id => !chars[id].ch && chars[id].w.sit < 0.02))).most;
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

    // --- seats that fit: which spare seats suit whom, and what break spots people are handed
    const kinds = [...new Set(d.spareSeats().map(q => q.key))];
    res.suits = kinds.map(key => {
      const q = d.spareSeats().find(x => x.key === key);
      return { key, fits: q.fits ?? null, who: ids.filter(id => d.suits(id, q)) };
    });
    // (how many seats to rest on there are for each of them, whoever holds them just now)
    res.rest = Object.fromEntries(
      ids.map(id => [id, d.places().filter(q => q.sit && q.kind === 'rest' && d.suits(id, q)).length]),
    );

    // --- the reading chairs: one of each body walks to one, sits, leaves
    const reading = seatsOf(/cavett/i),
      readers = [
        ['Niko', reading[0]],
        ['Trevor', reading[1]],
      ].filter(([id, q]) => chars[id] && q && d.suits(id, q));
    res.reading = { seats: reading.length, people: {} };
    if (readers.length) {
      for (const [id, q] of readers) d.goTo(id, { ...q });
      const who = readers.map(p => p[0]);
      res.reading.on = (await passing(who, 60, () => who.every(id => (d.chairOf(id) || {}).phase === 'sat'))).most;
      d.sim(5);
      const w = await worst(who, 2, 1.5);
      for (const id of who) res.reading.people[id] = { chair: d.chairOf(id), fit: d.fitOf(id), cut: w[id] || null };
      for (const id of who) d.goHome(id);
      res.reading.off = (await passing(who, 12, () => who.every(id => !chars[id].ch && chars[id].w.sit < 0.02))).most;
    }
    d.sim(25);

    // --- a seat that stays put: walked to, stood in front of, sat on and left
    const gone = ids2 => () => ids2.every(id => chars[id].w.sit < 0.02 && !chars[id].perch);
    const walk = [
      ['Franklin', seatsOf(/sofa/i)[0]],
      ['Tommy', seatsOf(/sofa/i)[1]],
    ].filter(([id, q]) => chars[id] && q && d.suits(id, q));
    res.walked = {};
    for (const [id, s] of walk) {
      const c = chars[id];
      d.goTo(id, { ...s });
      const on = await passing([id], 45, () => c.w.sit > 0.98 && !c.path);
      d.sim(2);
      const seated = c.w.sit > 0.9 && !!c.seat && Math.hypot(c.seat.x - s.x, c.seat.z - s.z) < 0.05,
        rest = seated ? await cuts(c) : null,
        fit = d.fitOf(id);
      d.goHome(id);
      const off = await passing([id], 10, gone([id]));
      res.walked[id] = {
        seat: s.key,
        seated,
        spot: !!on.spot[id],
        on: on.most[id] || null,
        rest,
        fit,
        off: off.most[id] || null,
      };
      d.sim(12);
    }

    // --- the meeting table: everyone on their meeting seat at once
    const meeters = ids.filter(id => G.anchors['MEET_' + id]);
    for (const id of meeters) d.sitAt(id, 'MEET_' + id);
    d.sim(5);
    const met = await worst(meeters, 3, 2.1);
    res.meeting = Object.fromEntries(
      meeters.map(id => [id, { chair: (d.chairOf(id) || {}).chair || null, fit: d.fitOf(id), cut: met[id] || null }]),
    );

    // --- and the break spots people are handed (last: asking lets go of the spot someone holds)
    res.handed = [];
    for (const id of ids)
      for (const kind of ['rest', 'pantry'])
        for (let n = 0; n < 12; n++) {
          const q = d.breakSpot(id, kind);
          if (q && q.sit && !d.suits(id, q)) res.handed.push(id + ': ' + q.id);
        }
    return res;
  });

  if (r.standing) {
    for (const [place, cuts] of [
      ['desk', r.desks],
      ['meeting', r.table],
    ]) {
      for (const [id, cut] of Object.entries(cuts)) {
        if (!(cut.total <= 0.01)) r.issues.push(id + ' at ' + place + ' intersects ' + cut.most);
      }
      console.log(place, Object.keys(cuts).length, 'people, worst cut (m)', Math.max(...Object.values(cuts).map(m => m.total)));
    }
    await browser.close();
    srv.close();
    if (errs.length || r.issues.length) throw new Error([...errs, ...r.issues].join('\n'));
    console.log('standing: ok');
    return;
  }
  // --- the verdict
  const fails = [],
    cm = x => (x * 100).toFixed(1) + ' cm',
    // nobody is bent out of shape to fit a seat: the body is drawn as wide as it is tall and deep (it is moved, not squeezed)
    shape = (who, f) => {
      const k = f && f.scale;
      if (k && Math.max(Math.abs(k[0] - k[1]), Math.abs(k[0] - k[2])) > 1e-4)
        fails.push(`${who} is drawn out of shape: scale ${k.map(x => x.toFixed(3)).join(', ')}`);
    },
    // and nobody sits up on a seat's arms: the underside rests on the cushion
    perch = (who, f) => {
      const up = f && f.seen ? -f.seen.seat : null;
      if (up != null && up > PERCH) fails.push(`${who} sits ${cm(up)} above the cushion: up on the seat's arms, not on the seat`);
    };
  console.log('at their desks (cut curve, hands apart; the fit):');
  for (const [id, m] of Object.entries(r.desks)) {
    const f = r.fits[id] || {};
    console.log(
      `  ${id.padEnd(9)} ${cm(m.total).padStart(8)}  ${(r.onChair[id] || 'no chair').padEnd(32)} up ${(f.up ?? 0).toFixed(3)} fwd ${(f.fwd ?? 0).toFixed(3)} side ${(f.side ?? 0).toFixed(3)} keep ${(f.keep ?? 0).toFixed(3)}  ${m.most}`,
    );
    if (m.total > GRAZE) fails.push(`${id} at their desk: ${cm(m.total)} of skin through the furniture (${m.most})`);
    if (!r.fits[id]) fails.push(`${id} at their desk has no fit`);
    else if (!(Math.abs(f.side) <= 0.1201 && f.up >= -0.0601 && f.up <= 0.2601 && f.keep <= 0.2201))
      fails.push(`${id}'s fit is outside its limits: ${JSON.stringify(f)}`);
    shape(id + ' at their desk', r.fits[id]);
    perch(id + ' at their desk', r.fits[id]);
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
      shape(id + ' at the dining table', p.fit);
      perch(id + ' at the dining table', p.fit);
    }
  }
  if (!r.dining.seats) fails.push('the dining chairs were not found');
  else if (!r.dining.fit) console.log("  nobody's body fits between their arms: nobody is sent there");
  else if (Object.keys(r.dining.people).length < 2) fails.push('nobody sat down at the dining table');
  else if (!r.dining.home) fails.push(`the dining chairs were not pushed back in: ${JSON.stringify(r.dining.chairs)}`);
  console.log(`  chairs back in their places after their sitters left: ${r.dining.home}`);
  console.log('seats that fit (the widest body a seat says it takes, half its width; whom it suits):');
  for (const q of r.suits)
    console.log(
      `  ${q.key.replace(/^seat:/, '').padEnd(30)} ${(q.fits == null ? 'any' : q.fits.toFixed(2) + ' m').padEnd(7)} ${q.who.join(', ') || 'nobody'}`,
    );
  console.log(
    `  seats to rest on that fit: ${Object.entries(r.rest)
      .map(([id, n]) => id + ' ' + n)
      .join(', ')}`,
  );
  for (const h of r.handed) fails.push(`handed a break seat their body does not fit: ${h}`);
  for (const id of Object.keys(r.desks)) if (!r.rest[id]) fails.push(`${id} has no seat to rest on that their body fits`);
  console.log(`the reading chairs (${r.reading.seats}):`);
  for (const [id, p] of Object.entries(r.reading.people)) {
    const ch = p.chair || {};
    console.log(
      `  ${id.padEnd(9)} ${ch.phase || 'not seated'} on ${ch.chair || '-'}, out ${(ch.back ?? 0).toFixed(3)} m; cut ${p.cut ? cm(p.cut.total) + ' ' + p.cut.most : '-'}`,
    );
    if (ch.phase !== 'sat' || !/cavett/i.test(ch.chair || ''))
      fails.push(`${id} did not sit down on a reading chair (${JSON.stringify(ch)})`);
    else {
      if (!p.cut || p.cut.total > GRAZE)
        fails.push(
          `${id} on a reading chair: ${p.cut ? cm(p.cut.total) + ' through the furniture (' + p.cut.most + ')' : 'not measured'}`,
        );
      shape(id + ' on a reading chair', p.fit);
      perch(id + ' on a reading chair', p.fit);
    }
  }
  if (Object.keys(r.reading.people).length < 2) fails.push('the reading chairs were not found, or do not suit one of each body');
  console.log('the meeting table (everyone on their meeting seat at once):');
  for (const [id, p] of Object.entries(r.meeting)) {
    const f = p.fit || {};
    console.log(
      `  ${id.padEnd(9)} ${p.cut ? cm(p.cut.total).padStart(8) : '       -'}  ${(p.chair || 'no chair').padEnd(32)} up ${(f.up ?? 0).toFixed(3)} fwd ${(f.fwd ?? 0).toFixed(3)} side ${(f.side ?? 0).toFixed(3)}  ${p.cut ? p.cut.most : ''}`,
    );
    if (!p.cut) fails.push(`${id} was not seated at the meeting table`);
    else if (p.cut.total > GRAZE)
      fails.push(`${id} at the meeting table: ${cm(p.cut.total)} of skin through the furniture (${p.cut.most})`);
    shape(id + ' at the meeting table', p.fit);
    perch(id + ' at the meeting table', p.fit);
  }
  if (Object.keys(r.meeting).length < 6) fails.push('the meeting seats were not found');
  console.log('getting on and off (the most skin through the furniture at any moment of it):');
  const pass = (who, what, m) => {
    console.log(
      `  ${who.padEnd(9)} ${what.padEnd(34)} ${m ? cm(m.total).padStart(9) + ' ' + m.most + ' (' + m.phase + ', sit ' + m.sit.toFixed(2) + ')' : '        -'}`,
    );
    if (m && m.total > PASSING) fails.push(`${who} ${what}: ${cm(m.total)} of skin through the furniture (${m.most})`);
  };
  for (const id of Object.keys(r.dining.people)) {
    pass(id, 'onto a dining chair', (r.dining.on || {})[id]);
    pass(id, 'off a dining chair', (r.dining.off || {})[id]);
  }
  for (const id of Object.keys(r.reading.people)) {
    pass(id, 'onto a reading chair', (r.reading.on || {})[id]);
    pass(id, 'off a reading chair', (r.reading.off || {})[id]);
  }
  for (const [id, w] of Object.entries(r.walked)) {
    const name = w.seat.replace(/^seat:/, '');
    pass(id, 'onto ' + name, w.on);
    pass(id, 'off ' + name, w.off);
    if (!w.seated) fails.push(`${id} walked to ${name} and did not sit down on it`);
    else if (!w.spot) fails.push(`${id} sat down on ${name} without first standing in front of it`);
    else if (!w.rest || w.rest.total > GRAZE)
      fails.push(
        `${id} on ${name} after walking to it: ${w.rest ? cm(w.rest.total) + ' through the furniture (' + w.rest.most + ')' : 'not measured'}`,
      );
    shape(id + ' on ' + name, w.fit);
    perch(id + ' on ' + name, w.fit);
  }
  if (Object.keys(r.walked).length < 2) fails.push('the sofa was not found, or does not suit one of each body');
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
