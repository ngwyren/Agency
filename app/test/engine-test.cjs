#!/usr/bin/env node
/* Engine regression test for the 3D office.
 *
 *   node app/test/engine-test.cjs                 all scenes below
 *   SCENES=high-dpr2 node app/test/engine-test.cjs one scene (comma-separated names)
 *
 * Needs Playwright with Chromium, and the streamed office: app/scene/stream.json plus its .glb files in
 * app/scene/stream/ (they are not in the repo; build them as the README says). A local server cannot reach the
 * /_blob/ asset links, so the app falls back to app/scene/stream/ and those 404s are expected.
 *
 * Each scene loads the office at one graphics level and pixel ratio, waits for streaming to finish and checks:
 * no script errors, every model drawn, nothing left loading, the level that was asked for, and no black areas
 * in the picture (the smear this test was written for covered a third of the screen: glow spreading texels that were not
 * finite). It also counts such texels in the lit frame and names the surfaces they sit on, see badTexels() below.
 * A close-up then zooms on a desk and checks that original meshes stream in on a high-DPI screen.
 * One scene also runs the physics checks (they do not depend on the graphics level), see physics() below,
 * and the office rules (Quy luật): limits, saving, effects.
 * Screenshots and report.json go to app/test/out/ (or OUT). The exit code is 1 when a check fails.
 * Headless Chromium draws with SwiftShader on the CPU: a scene takes minutes, and frame rates mean nothing.
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const APP = path.resolve(__dirname, '..');
const OUT = path.resolve(process.env.OUT || path.join(__dirname, 'out'));
const ALL = [
  { name: 'low-dpr1', level: 0, dpr: 1, physics: true },
  { name: 'medium-dpr1', level: 1, dpr: 1 },
  { name: 'high-dpr1', level: 2, dpr: 1 },
  { name: 'medium-dpr2', level: 1, dpr: 2 },
  { name: 'high-dpr2', level: 2, dpr: 2, close: true },
];
const pick = (process.env.SCENES || '').split(',').filter(Boolean);
const SCENES = pick.length ? ALL.filter(s => pick.includes(s.name)) : ALL;
const TALLEST = 1.1;   // a glTF person's head bone over their feet, as a share of their height: 0.91 at most as it should be, 3.5 after one walk across with the stretch bug
const BLACK_MAX = 3;   // % of the picture that may be near black (good frames: under 0.2 %; the smear: 33 %)

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.cjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
function serve(index = null) {   // index: another page to serve as index.html (experiments with a changed copy of the app)
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
    const file = index && rel === 'index.html' ? index : path.resolve(APP, rel);
    if ((file !== index && !file.startsWith(APP + path.sep)) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

function preflight() {
  const scene = JSON.parse(fs.readFileSync(path.join(APP, 'scene/scene.json'), 'utf8'));
  if (!scene.stream) return 'scene.json has no "stream": this test covers the streamed office';
  const st = JSON.parse(fs.readFileSync(path.join(APP, 'scene', scene.stream), 'utf8'));
  const files = new Set([st.shell, ...Object.values(st.models).flatMap(m => m.files)].filter(Boolean));
  const missing = [...files].filter(f => !fs.existsSync(path.join(APP, 'scene/stream', f)));
  if (missing.length) return `${missing.length} of ${files.size} stream files are missing from app/scene/stream/ (first: ${missing[0]})`;
  return null;
}

// share of near-black pixels in a PNG, decoded by the browser itself (no image library needed)
async function blackShare(browser, png) {
  const p = await browser.newPage();
  try {
    return await p.evaluate(async b64 => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) < 12) n++;
      return 100 * n / (d.length / 4);
    }, png.toString('base64'));
  } finally { await p.close(); }
}

/* Texels of the lit frame (the main pass, before glow and TRAA) that are not finite: NaN, or past half-float range. The engine
 * makes them harmless before anything blurs them (they caused the High smear), so they are reported, not failed: where they sit
 * says which surface's lighting divides by zero or overflows. Read back through window.__debug.grab, named by a ray from the camera. */
async function badTexels(page) {
  await page.evaluate(() => { const d = window.__debug; d.frame = null; d.grabbing = false; d.grab = true; d.api.wake(3000); });
  await page.waitForFunction(() => window.__debug.frame, null, { timeout: 300000 });
  return page.evaluate(() => {
    const d = window.__debug, f = d.frame; d.grab = false; d.frame = null;
    if (f.err) return { err: f.err.split('\n')[0].slice(0, 200) };
    const { w, h, px } = f, half = f.type === 'Uint16Array', top = d.api.backend === 'WebGPU', cells = new Map(); let nan = 0, inf = 0;
    for (let i = 0; i < px.length; i += 4) {
      let bad = 0;
      for (let k = 0; k < 4 && bad < 2; k++) {
        const v = px[i + k];
        if (half ? (v & 0x7c00) === 0x7c00 : !Number.isFinite(v)) bad = (half ? v & 0x3ff : Number.isNaN(v)) ? 2 : 1;
      }
      if (!bad) continue;
      if (bad === 2) nan++; else inf++;
      const t = i / 4, x = t % w, y = top ? Math.floor(t / w) : h - 1 - Math.floor(t / w), key = (x >> 5) + ',' + (y >> 5), c = cells.get(key);
      if (c) c.n++; else cells.set(key, { n: 1, x, y });
    }
    const T = d.T, rc = T && d.scene && new T.Raycaster(), shown = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
    const at = [...cells.values()].sort((a, b) => b.n - a.n).slice(0, 6).map(c => {
      let what = `pixel ${c.x},${c.y}`;
      if (rc) {
        rc.setFromCamera(new T.Vector2(c.x / w * 2 - 1, 1 - c.y / h * 2), d.camera());
        const hit = rc.intersectObject(d.scene, true).find(x => shown(x.object));
        if (hit) {
          const o = hit.object, m = Array.isArray(o.material) ? o.material[0] : o.material;
          what = `${o.name || (o.parent && o.parent.name) || o.type}` + (m ? ` (${m.name || m.type}, roughness ${m.roughness != null ? +m.roughness.toFixed(2) : '?'})` : '');
        }
      }
      return { n: c.n, what };
    });
    return { w, h, nan, inf, at };
  });
}

/* The smear guard. TRAA keeps a history of past frames; a NaN that stayed there would never fade. This puts a 64 x 64 block
 * of NaN straight into the history, pans the camera to a person for a few frames, and reads the history back: the block must be
 * gone (the engine keeps what TRAA stores finite, and r187 washes it out too on the test renderer). Medium and High only. */
async function smearGuard(page, frames = 6, move = null) {   // move: a person to pan the camera to meanwhile (motion moves the history)
  return page.evaluate(async ([frames, move]) => {
    const d = window.__debug, T = d.T, R = d.renderer(), E = d.engine(), H = E && E.history;
    if (!T || !H) return { skip: true };
    // a history about to be dropped (a few frames after a model loads) would wipe the block whatever the engine does
    d.api.wake(60000); await new Promise(ok => { const t = () => (E.resetting ? setTimeout(t, 50) : ok()); t(); });
    const count = async () => {
      const px = await R.readRenderTargetPixelsAsync(H, 0, 0, H.width, H.height, 0); let k = 0;
      if (px instanceof Uint16Array) { for (let i = 0; i < px.length; i += 4) if ((px[i] & 0x7c00) === 0x7c00 || (px[i + 1] & 0x7c00) === 0x7c00 || (px[i + 2] & 0x7c00) === 0x7c00) k++; }
      else for (let i = 0; i < px.length; i += 4) if (!Number.isFinite(px[i]) || !Number.isFinite(px[i + 1]) || !Number.isFinite(px[i + 2])) k++;
      return k;
    };
    const n = 64, block = new T.DataTexture(new Uint16Array(n * n * 4).fill(0x7e00), n, n, T.RGBAFormat, T.HalfFloatType);   // 0x7e00: a half-float NaN
    block.needsUpdate = true;
    R.copyTextureToTexture(block, H.texture, null, new T.Vector2((H.width - n) >> 1, (H.height - n) >> 1));
    const before = await count(), f0 = d.frames;
    d.api.wake(60000); if (move) d.api.focus(move);
    await new Promise(ok => { const t = () => (d.frames >= f0 + frames ? ok() : setTimeout(t, 50)); t(); });
    const after = await count(); block.dispose();
    return { w: H.width, h: H.height, before, after, frames: d.frames - f0, moved: !!move };
  }, [frames, move]);
}

/* Physics, run inside the page with the people's simulation stepped by hand (window.__debug.sim):
 *  - people: to the meeting and home again the way the app sends them (one after another, the "Quy luật" gap apart), then
 *    two stress runs with everyone leaving at once: desks swapped in pairs (head-on in the aisles), three to the pantry and
 *    back; and the meeting once more with one person coming from the coffee machine. Fails when two standing people press
 *    into each other (closer than 86% of their two bodies' widths: each model's own, see gltf-characters.js), when
 *    someone mid-walk stands inside furniture, or when someone is still walking after the time a walk can take.
 *  - paths: how far the way out of a chair and the way into one runs through furniture (over 1 m: through a desk).
 *  - break spots: every POI and every spare chair or sofa seat is walked to; there the person sits, or stands on open floor.
 *  - seats: every SEAT_ and MEET_ chair has a desk or table ahead of it.
 *  - furniture: no streamed copy sinks into the floor or hangs in the air (wall- and ceiling-mounted things excepted).
 *  - rules: values are kept within their limits and saved; dust, confetti and the name-tag pop happen. */
async function physics(page, fails, notes) {
  const r = await page.evaluate(() => {
    const d = window.__debug, G = d.G(), ids = ['Michael', 'Tommy', 'CJ', 'Niko', 'Franklin', 'Jason', 'Trevor'];
    const out = { runs: {}, plans: {}, legs: [], seats: [], things: [], rules: {} };
    const leg = (tag, id) => { const l = d.legs(id); if (l) out.legs.push({ tag, id, ...l }); }, legs = tag => ids.forEach(id => leg(tag, id));
    const merge = (a, b) => !a ? b : { frames: a.frames + b.frames, overlaps: a.overlaps + b.overlaps, minPair: Math.min(a.minPair, b.minPair),
      pair: a.minPair <= b.minPair ? a.pair : b.pair, offGrid: a.offGrid + b.offGrid, offAt: a.offAt.concat(b.offAt).slice(0, 12), overAt: (a.overAt || []).concat(b.overAt || []).slice(0, 6),
      walking: a.walking + b.walking, ghosts: a.ghosts + b.ghosts, stillWalking: b.stillWalking,
      tallest: Math.max(a.tallest, b.tallest), tall: a.tallest >= b.tallest ? a.tall : b.tall };
    // as api.gather and api.disperse do it: each person sets off at the moment the app plans for them
    const together = (tag, moves, gap) => {
      const plan = d.plan(moves, gap).sort((x, y) => x.t0 - y.t0); let run = null, frames = 0;
      for (const p of plan) {
        const f = Math.round(p.t0 * 30) - frames; if (f > 0) { run = merge(run, d.sim(f / 30)); frames += f; }
        d.goTo(p.id, p.dest); leg(tag, p.id);
      }
      out.plans[tag] = plan.map(p => `${p.id} ${p.t0}s`).join(', ');
      return merge(run, d.sim(30));
    };
    // everyone starts at their desk, and nobody heads off for a break meanwhile (office life, stage/life.js)
    G.ambient = false;
    ids.forEach(id => d.goHome(id)); d.sim(30);
    const gap = d.mech().stagger, used = [];
    out.runs.meet = together('meet', ids.map(id => { const s = d.meetSpot(id, used); used.push(s); return [id, { x: s.x, z: s.z, yaw: s.yaw, sit: s.sit !== false, spot: 'meet' }]; }), gap);
    out.rules.dust = d.effects().puffs;
    out.runs.home = together('home', ids.map(id => [id, d.homeOf(id)]), gap * .75);
    for (const [a, b] of [['Tommy', 'Trevor'], ['CJ', 'Jason'], ['Niko', 'Franklin']]) {
      const A = d.seatOf(a), B = d.seatOf(b);
      d.goTo(a, { x: B.x, z: B.z, yaw: B.yaw, sit: true, spot: 'desk' }); d.goTo(b, { x: A.x, z: A.z, yaw: A.yaw, sit: true, spot: 'desk' });
    }
    legs('swap'); out.runs.swap = d.sim(30);
    G.pois.slice(0, 3).forEach((p, i) => d.goTo(ids[i + 1], { x: p.x, z: p.z, yaw: p.yaw, sit: false, spot: 'poi' }));
    legs('pantry'); out.runs.pantry = d.sim(25);
    ids.forEach(id => d.goHome(id)); out.runs.back = d.sim(30);
    // the meeting again with Tommy at the coffee machine: he joins late, from the far side, and crosses the others' way in
    // (the case that once had two people walk into each other at the meeting-room door)
    const cup = G.pois[0]; d.goTo('Tommy', { x: cup.x, z: cup.z, yaw: cup.yaw, sit: false, spot: 'poi' }); d.sim(20);
    const used2 = [];
    out.runs.late = together('late', ids.map(id => { const s = d.meetSpot(id, used2); used2.push(s); return [id, { x: s.x, z: s.z, yaw: s.yaw, sit: s.sit !== false, spot: 'meet' }]; }), gap);
    ids.forEach(id => d.goHome(id)); d.sim(30);
    // every break spot and every spare chair or sofa seat: walk there; at the end the person sits, or stands on open floor
    out.spots = [];
    const breaks = [...G.pois.map(p => ({ key: p.key, x: p.x, z: p.z, yaw: p.yaw, sit: false })), ...d.spareSeats()];
    for (const p of breaks) {
      d.goTo('Tommy', { x: p.x, z: p.z, yaw: p.yaw, sit: !!p.sit, spot: 'poi' }); d.sim(25);
      const c = d.chars.Tommy, P = c.root.position;
      out.spots.push({ key: p.key, at: `${p.x.toFixed(2)},${p.z.toFixed(2)}`, arrived: !c.path, sat: c.w.sit > .5, open: G.nav.isOpen(P.x, P.z) });
    }
    d.goHome('Tommy'); d.sim(25);
    for (const [k, a] of Object.entries(G.anchors)) {
      if (!/^(SEAT|MEET)_/.test(k)) continue;
      const fx = Math.sin(a.yaw || 0), fz = Math.cos(a.yaw || 0);
      // The low meeting tabletop spans 50.5–51.5 cm at its centre joint.
      // A ray at 50 cm alone can pass just below its bevel.
      let front = Infinity; for (const y of [.5, .51, .62, .7, .74, .78, .95]) front = Math.min(front, d.ray(a.x, G.floorY + y, a.z, fx, fz, 1.4, .28));
      out.seats.push({ k, front: Number.isFinite(front) ? +front.toFixed(2) : null });
    }
    const B = G.bounds, fl = G.floorY, boxes = d.boxes(); out.copies = boxes.length;
    for (const b of boxes) {
      const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, at = `${((x0 + x1) / 2).toFixed(1)},${((z0 + z1) / 2).toFixed(1)}`;
      if (y0 < fl - .03) { out.things.push({ key: b.key, at, why: 'sinks', by: +(fl - y0).toFixed(3) }); continue; }
      if (y0 <= fl + .03 || y1 > fl + 2.6) continue;                                                        // on the floor; from the ceiling
      if (x0 < B.min.x + .45 || x1 > B.max.x - .45 || z0 < B.min.z + .45 || z1 > B.max.z - .45) continue;   // on a wall
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) * .3, hz = (z1 - z0) * .3;
      let gap = Infinity, on = '';
      for (const [px, pz] of [[cx, cz], [cx - hx, cz - hz], [cx + hx, cz - hz], [cx - hx, cz + hz], [cx + hx, cz + hz]]) {
        const h = d.rayDown(px, y0 + .05, pz, 3, b.model, b.i); if (h && h.d - .05 < gap) { gap = h.d - .05; on = h.on; }
      }
      if (gap > .04) out.things.push({ key: b.key, at, why: 'floats', gap: Number.isFinite(gap) ? +gap.toFixed(3) : null, bottom: +y0.toFixed(3) });
    }
    const api = d.api, set = api.setMech({ walk: 99, dust: 0, nope: 1 });
    out.rules.clamped = set.walk === 3.5 && set.dust === 0 && !('nope' in set);
    out.rules.saved = (JSON.parse(localStorage.getItem('dmc-mech') || '{}').walk) === 3.5;
    out.rules.reset = api.resetMech().walk === 0.9 && !localStorage.getItem('dmc-mech'); // team/mechanics.js: the walk's default
    api.cheer(['Tommy']); d.sim(.2); out.rules.confetti = d.effects().confetti;
    api.agent('Tommy', { st: 'work', prog: .1 }); out.rules.pop = d.chars.Tommy.pin.el.classList.contains('pop'); api.agent('Tommy', { st: 'idle' });
    return out;
  });
  // then the frames go on as they are drawn, after the steps the runs above took on their own clock (a step back in time
  // once blew a typist's lean up to 1e21): every body stays its own height
  r.live = await page.evaluate(async () => {
    const d = window.__debug, ids = Object.keys(d.chars); let worst = 0, who = '', f = 0;
    d.api.wake(4000);
    await new Promise(done => { const tick = () => { for (const id of ids) { const k = d.headUp(id); if (!(k <= worst)) { worst = k; who = id; } } if (++f < 90) requestAnimationFrame(tick); else done(); }; requestAnimationFrame(tick); });
    return { worst: +Number(worst).toFixed(3), who };
  });
  if (!(r.live.worst <= TALLEST)) fails.push(`live frames: ${r.live.who}'s body drawn out, head at ${r.live.worst} of the height`);
  else notes.push(`live frames: head at most ${r.live.worst} of the height (${r.live.who || 'no glTF body'})`);
  for (const [tag, s] of Object.entries(r.runs)) {
    if (s.overlaps) fails.push(`physics ${tag}: people inside each other in ${s.overlaps} frame-pairs (closest ${s.minPair} m, ${s.pair}): ${(s.overAt || []).slice(0, 3).join(' | ')}`);
    if (s.offGrid > s.walking * .01) fails.push(`physics ${tag}: ${s.offGrid} of ${s.walking} walking samples inside furniture (${s.offAt.slice(0, 4).join(' ')})`);
    else if (s.offGrid) notes.push(`physics ${tag}: ${s.offGrid} of ${s.walking} walking samples inside furniture (${s.offAt.slice(0, 4).join(' ')})`);
    if (s.stillWalking.length) fails.push(`physics ${tag}: still walking after the run: ${s.stillWalking.join(', ')}`);
    // the head bone above the feet, as a share of the height: a turn or lift left on a bone piles up and draws the body out
    if (s.tallest > TALLEST) fails.push(`physics ${tag}: ${s.tall}'s body drawn out, head at ${s.tallest} of the height`);
    notes.push(`physics ${tag}: closest ${s.minPair} m (${s.pair}), ${s.ghosts} ghost samples, head at most ${s.tallest} of the height (${s.tall || 'no glTF body'})`);
  }
  for (const [tag, p] of Object.entries(r.plans)) notes.push(`physics ${tag}: set off at ${p}`);
  const badSpots = r.spots.filter(s => !s.arrived || (!s.sat && !s.open));
  if (badSpots.length) fails.push(`break spots: ${badSpots.map(s => `${s.key} at ${s.at} ${!s.arrived ? 'not reached' : 'standing inside furniture'}`).join('; ')}`);
  notes.push(`break spots: ${r.spots.length} checked, ${r.spots.filter(s => s.sat).length} of them seats sat on`);
  const deep = r.legs.filter(l => l.out > 1 || l.in > 1);
  if (deep.length) fails.push(`paths through furniture (over 1 m): ${deep.map(l => `${l.tag} ${l.id} out ${l.out} in ${l.in}`).join('; ')}`);
  const blind = r.seats.filter(s => s.front == null);
  if (blind.length) fails.push(`spots with no desk or table ahead: ${blind.map(s => s.k).join(', ')}`);
  for (const t of r.things) fails.push(`furniture ${t.why}: ${t.key} at ${t.at}` + (t.why === 'sinks' ? ` (${t.by} m under the floor)` : ` (${t.gap == null ? 'nothing' : t.gap + ' m'} under it, bottom at ${t.bottom} m)`));
  const R = r.rules;
  if (!R.clamped) fails.push('rules: values are not kept within their limits'); if (!R.saved) fails.push('rules: not saved'); if (!R.reset) fails.push('rules: reset did not restore the defaults');
  if (!(R.dust > 0)) fails.push('rules: no dust while walking'); if (!(R.confetti > 0)) fails.push('rules: no confetti on a cheer'); if (!R.pop) fails.push('rules: the name tag did not pop');
  notes.push(`physics: ${r.seats.length} desk and meeting spots, ${r.copies} furniture copies checked; longest way out of a spot ${Math.max(...r.legs.map(l => l.out))} m, into one ${Math.max(...r.legs.map(l => l.in))} m through furniture`);
  return r;
}

async function runScene(sc, url, mock) {
  const t0 = Date.now(), fails = [], notes = [];
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const result = { scene: sc.name, level: sc.level, dpr: sc.dpr, fails, notes, shots: {} };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: sc.dpr });
    const page = await ctx.newPage();
    page.on('pageerror', e => fails.push('script error: ' + String(e.message).slice(0, 200)));
    page.on('console', m => {
      const text = m.text();
      if (m.type() === 'warning' && /^stream:/.test(text)) {   // the streamer warns when a file could not be loaded or a part was skipped
        (/could not load/.test(text) ? fails : notes).push(text.slice(0, 200)); return;
      }
      if (m.type() !== 'error') return;
      const where = (m.location() && m.location().url) || '';
      if (/Failed to load resource/.test(m.text()) && /\/_blob\//.test(where)) return;   // expected away from the artifact viewer
      fails.push('console error: ' + m.text().slice(0, 200) + (where ? ` [${where.replace(url, '')}]` : ''));
    });
    await page.addInitScript(`window.__debug = { level: ${sc.level}, frames: 0, beforeRender(scene, T) { this.scene = scene; this.T = T; this.frames++; } };\n` + mock);
    await page.goto(url + 'index.html');
    await page.waitForFunction(() => document.getElementById('stage-note').hidden && window.__debug.api && window.__debug.api.info().stream, null, { timeout: 600000 });
    const info = () => page.evaluate(() => window.__debug.api.info());
    // waits for streaming to finish. The CPU renderer is slow, so it keeps waiting while files still arrive (up to 15 minutes in
    // all); 5 minutes with nothing new means a load is stuck, and the files still in flight are named. Nothing loading counts
    // only once it has held for four drawn frames: a view asks for its files when it is drawn, and a camera still on its way
    // there (a frame can take many seconds here) has not asked yet.
    const drawn = () => page.evaluate(() => { window.__debug.api.wake(4000); return window.__debug.frames; });
    const settle = async () => {
      const t0 = Date.now(); let last = '', since = t0, s = null, quiet = -1;
      while (Date.now() - t0 < 900000) {
        await page.waitForTimeout(1500); s = (await info()).stream;
        if (s && !s.loading) { const n = await drawn(); if (quiet < 0) quiet = n; else if (n - quiet >= 4) return { done: true }; }
        else quiet = -1;
        const sig = s ? `${s.fullLoaded}|${s.gpuMB}|${s.levels.join(',')}|${s.loading}|${(s.pending || []).join(',')}` : '';
        if (sig !== last) { last = sig; since = Date.now(); } else if (Date.now() - since > 300000) return { done: false, stuck: true, s };
      }
      return { done: false, stuck: false, s };
    };
    const look = async tag => {
      const wait = await settle(), done = wait.done;
      await page.evaluate(() => window.__debug.api.wake(4000)); await page.waitForTimeout(6000);   // let a few frames pass, as a person would
      const i = await info(), s = i.stream, png = await page.screenshot({ timeout: 300000 });
      const file = path.join(OUT, `${sc.name}-${tag}.png`); fs.writeFileSync(file, png); result.shots[tag] = path.relative(process.cwd(), file);
      const black = await blackShare(browser, png);
      result[tag] = { stream: s, gfx: i.gfx, blackPct: +black.toFixed(2) };
      if (!done || s.loading) {
        const files = (s.pending || []).join(', ') || 'queued files';
        fails.push(wait.stuck ? `${tag}: streaming stuck, nothing new for 5 minutes; still loading: ${files}` : `${tag}: ${s.loading} model files still loading after 15 minutes (${files})`);
      }
      if (s.levels.reduce((a, b) => a + b, 0) !== s.models) fails.push(`${tag}: ${s.models - s.levels.reduce((a, b) => a + b, 0)} of ${s.models} models not drawn`);
      if (!(s.drawnTris > 0)) fails.push(`${tag}: nothing drawn`);
      if (i.gfx.tier !== sc.level) fails.push(`${tag}: graphics level ${i.gfx.tier}, asked for ${sc.level}`);
      if (black > BLACK_MAX) fails.push(`${tag}: ${black.toFixed(1)} % of the picture is black (the anti-aliasing smear?)`);
      const bad = result[tag].litFrame = await badTexels(page);
      if (bad.err) notes.push(`${tag}: lit frame not read back (${bad.err})`);
      else if (bad.nan + bad.inf) notes.push(`${tag}: lit frame ${bad.w}x${bad.h} has ${bad.nan} NaN and ${bad.inf} infinite texels (made harmless before glow and TRAA): ` + bad.at.map(a => `${a.n} on ${a.what}`).join('; '));
      return s;
    };
    await page.evaluate(() => window.__debug.api.reset());
    await page.waitForTimeout(1000);
    await look('overview');
    if (sc.level >= 1) {
      const g = result.smearGuard = await smearGuard(page, 12, 'Jason');
      if (g.skip) fails.push('smear guard: no TRAA history at this level');
      else if (!g.before) fails.push('smear guard: the NaN block did not reach the TRAA history');
      else if (g.after) fails.push(`smear guard: ${g.after} NaN texels still in the TRAA history ${g.frames} frames after ${g.before} were put in (they would grow into a black slab)`);
      else notes.push(`smear guard: ${g.before} NaN texels put into the TRAA history were gone ${g.frames} frames later`);
    }
    if (sc.close) {
      await page.evaluate(() => window.__debug.api.focus('CJ')); await page.waitForTimeout(2500);
      await page.evaluate(() => { const c = window.__debug.camera(); window.__debug.api.zoomBy(7 / c.zoom); });
      const s = await look('close');
      if (sc.dpr >= 2 && !(s.fullLoaded > 0)) fails.push('close: no original mesh streamed in at full zoom on a high-DPI screen');
      if (sc.dpr < 2) notes.push('a 1x screen never needs the originals (level 1 is within half a pixel)');
    }
    if (sc.physics) result.physics = await physics(page, fails, notes);
  } catch (e) {
    fails.push('test stopped: ' + String(e && e.message || e).split('\n')[0].slice(0, 300));
  } finally {
    await browser.close();
  }
  result.seconds = Math.round((Date.now() - t0) / 1000);
  return result;
}

module.exports = { serve, preflight, blackShare, badTexels, smearGuard, physics, runScene, SCENES: ALL };

if (require.main === module) (async () => {
  const why = preflight();
  if (why) { console.error('engine-test: ' + why); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const mock = fs.readFileSync(path.join(__dirname, 'mock-runtime.js'), 'utf8');
  const server = await serve(), url = `http://127.0.0.1:${server.address().port}/`;
  const results = [];
  for (const sc of SCENES) {
    process.stdout.write(`${sc.name} … `);
    const r = await runScene(sc, url, mock); results.push(r);
    const o = r.overview, c = r.close;
    console.log(`${r.fails.length ? 'FAIL' : 'ok'} in ${r.seconds}s` +
      (o ? ` | overview: levels ${o.stream.levels.join('/')}, ${(o.stream.drawnTris / 1e6).toFixed(2)}M tris, ${o.stream.gpuMB} MB, black ${o.blackPct}%` : '') +
      (c ? ` | close: originals ${c.stream.fullLoaded}, ${(c.stream.drawnTris / 1e6).toFixed(2)}M tris, ${c.stream.gpuMB} MB, black ${c.blackPct}%` : ''));
    for (const f of r.fails) console.log('   ✗ ' + f);
    for (const n of r.notes) console.log('   · ' + n);
  }
  server.close();
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(results, null, 2));
  const bad = results.filter(r => r.fails.length).length;
  console.log(`\n${results.length - bad}/${results.length} scenes passed. Screenshots and report.json in ${path.relative(process.cwd(), OUT) || '.'}`);
  process.exit(bad ? 1 : 0);
})();
