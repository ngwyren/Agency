/* Shadow test: the sun's shadow map follows the view (see fitShadow in js/stage/lighting.js). Two things must hold for that to look right:
 *
 *   coverage   every part of the office on screen, floor to head height, lies inside the shadow map, at every zoom, angle
 *              and pan the controls allow, both on the very frame the camera moves (mid-gesture) and once it has settled.
 *              A point outside would lose its shadow at the edge of the screen.
 *   pan        panning by whole pixels shifts the shadows by exactly those pixels. The shadow window slides in whole
 *              shadow texels, so a shadow edge must not crawl or shimmer while the view is dragged. The shadow is
 *              measured alone: each view is taken with the sun's shadow at full strength and at none, and the
 *              difference compared. Pixels where the unshadowed picture itself changed are left out: a thin part such
 *              as a chair leg may land a pixel apart after a pan, shadow or not. The map is made coarse for this (a texel
 *              about 2 screen pixels, as on a large screen), and a control nudges the window half a texel off the grid
 *              to prove the measure sees a crawl.
 *              The soft 16-tap shadow edge spreads a half-texel crawl into a change of 2 to 3 levels over a band several
 *              pixels wide, so the measure counts changes over 2 levels, and only where at least 2 of a pixel's 8
 *              neighbours changed too: a crawl moves whole edges, while a whole-pixel pan can still flip a lone pixel
 *              where rounding decides a depth comparison on a thin part (a chair leg, a desk edge). Measured once:
 *              the pan 0.022 % of pixels, the half-texel control 1.08 %, the window slid by one whole texel 0.000 %.
 *              Measured on Low (no temporal jitter, so two frames of the same view are bit-identical).
 *
 *   node app/test/shadow-test.cjs                 (about 3 minutes in a headless WebGL 2 browser)
 *   CASES=80 node app/test/shadow-test.cjs        more random camera states
 */
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path'), os = require('os');
const et = require('./engine-test.cjs');
const OUT = process.env.OUT || path.join(os.tmpdir(), 'dmc-shadow'), CASES = +(process.env.CASES || 40);
const PAN_MAX = .1, TOL = 2;   // % of overlapping pixels whose shadow may change by over TOL levels (with 2 neighbours) after a whole-pixel pan
fs.mkdirSync(OUT, { recursive: true });

// worst |x| or |y| of the visible office (floor to 2.8 m) in the shadow camera's clip space: over 1 means outside the map
const coverage = () => {
  const d = window.__debug, G = d.G(), cam = d.camera(), sun = d.sun(), T = window.THREE, sc = sun.shadow.camera, b = G.bounds;
  cam.updateMatrixWorld(); sc.updateMatrixWorld();
  const m = new T.Matrix4().multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse);
  const o = new T.Vector3(), dir = new T.Vector3(), p = new T.Vector3();
  let worst = 0, seen = 0;
  for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) {
    const u = i / 12 - 1, v = j / 12 - 1;
    o.set(u, v, -1).unproject(cam); dir.set(u, v, 1).unproject(cam).sub(o);
    if (Math.abs(dir.y) < 1e-6) continue;
    for (const hgt of [0, 1.4, 2.8]) {
      p.copy(o).addScaledVector(dir, (G.floorY + hgt - o.y) / dir.y);
      if (p.x < b.min.x || p.x > b.max.x || p.z < b.min.z || p.z > b.max.z) continue;   // past the office the map is clamped on purpose
      p.applyMatrix4(m); seen++;
      worst = Math.max(worst, Math.abs(p.x), Math.abs(p.y));
    }
  }
  return { worst, seen };
};

async function frames(page, n) { await page.evaluate(n => new Promise(r => { const f = () => (--n > 0 ? requestAnimationFrame(f) : r()); requestAnimationFrame(f); }), n); }

(async () => {
  const srv = await et.serve(process.env.INDEX || null), url = `http://127.0.0.1:${srv.address().port}/`;
  const mock = fs.readFileSync(path.join(__dirname, 'mock-runtime.js'), 'utf8');
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  // reduced motion: the lights gliding along the floor lines stand still, or one passing between two pictures counts as shadow
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: 'reduce' });
  const fails = [], bad = [];
  page.on('pageerror', e => bad.push('script error: ' + e.message));
  await page.addInitScript('window.__debug = { level: 0 };\n' + mock);
  await page.goto(url + 'index.html');
  await page.waitForFunction(() => document.getElementById('stage-note').hidden && window.__debug.api && window.__debug.api.info().stream && !window.__debug.api.info().stream.loading, null, { timeout: 900000 });
  await page.evaluate(() => { const d = window.__debug, G = d.G(); G.ambient = false; G.still = true; for (const id in d.chars) d.chars[id].root.visible = false; // hidden and still: chairs they sit on would move between two views
    // only the 3D view may show: every panel, label and button over the canvas is hidden (they do not move with a pan)
    const gl = document.getElementById('gl'); for (const el of document.querySelectorAll('body *')) if (el !== gl && !el.contains(gl)) el.style.visibility = 'hidden';
  });

  /* ---- coverage over random camera states (a fixed seed, so a failure can be replayed) ---- */
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let worstMoving = 0, worstSettled = 0, cases = 0;
  for (let k = 0; k < CASES; k++) {
    const s = { zoom: .55 * Math.pow(7 / .55, rnd()), az: rnd() * Math.PI * 2, polar: .32 + rnd() * (1.22 - .32), px: rnd(), pz: rnd() };
    const moving = await page.evaluate(s => {
      const d = window.__debug, G = d.G(), c = d.camera(), ctl = d.controls(), b = G.bounds;
      G.follow = null;
      const tx = b.min.x + (b.max.x - b.min.x) * s.px, tz = b.min.z + (b.max.z - b.min.z) * s.pz, r = c.position.distanceTo(ctl.target);
      ctl.target.set(tx, G.floorY, tz);
      c.position.set(tx + r * Math.sin(s.polar) * Math.sin(s.az), G.floorY + r * Math.cos(s.polar), tz + r * Math.sin(s.polar) * Math.cos(s.az));
      c.zoom = s.zoom; c.updateProjectionMatrix(); c.lookAt(ctl.target); d.api.wake(5000);
      return new Promise(res => requestAnimationFrame(() => requestAnimationFrame(() => res(null))));
    }, s).then(() => page.evaluate(coverage));
    await page.waitForTimeout(600);
    const settled = await page.evaluate(coverage);
    worstMoving = Math.max(worstMoving, moving.worst); worstSettled = Math.max(worstSettled, settled.worst); cases++;
    if (moving.worst > 1.0005 || settled.worst > 1.0005)
      fails.push(`coverage case ${k} (zoom ${s.zoom.toFixed(2)}, polar ${s.polar.toFixed(2)}, azimuth ${s.az.toFixed(2)}): part of the office on screen is outside the shadow map (worst ${moving.worst.toFixed(3)} moving, ${settled.worst.toFixed(3)} settled)`);
  }
  console.log(`coverage   ${cases} camera states: worst ${worstMoving.toFixed(3)} on the frame the camera moved, ${worstSettled.toFixed(3)} settled (must stay under 1)`);

  /* ---- a gesture: zoom in step by step, one frame each; the map may lag in sharpness, never in coverage ---- */
  let worstGesture = 0;
  await page.evaluate(() => { const d = window.__debug, G = d.G(), c = d.camera(), ctl = d.controls(), a = G.anchors.SEAT_Tommy || G.center, r = c.position.distanceTo(ctl.target); ctl.target.set(a.x, G.floorY, a.z); c.position.set(a.x + r * .55, G.floorY + r * .7, a.z + r * .45); c.zoom = .6; c.updateProjectionMatrix(); c.lookAt(ctl.target); });
  await page.waitForTimeout(800);
  for (let z = .6; z < 7; z *= 1.18) {
    await page.evaluate(z => { const c = window.__debug.camera(); c.zoom = z; c.updateProjectionMatrix(); }, z);
    await frames(page, 1);
    worstGesture = Math.max(worstGesture, (await page.evaluate(coverage)).worst);
  }
  console.log(`gesture    zoom 0.6 to 7 a step a frame: worst ${worstGesture.toFixed(3)}`);
  if (worstGesture > 1.0005) fails.push(`during a zoom gesture part of the view left the shadow map (worst ${worstGesture.toFixed(3)})`);

  /* ---- pan by whole pixels: the picture, shadows included, must shift and otherwise stay the same ---- */
  const DX = 37, DY = 23;
  // a coarse map, so that one shadow texel covers about 2 screen pixels (as on a large screen): a crawl would show plainly.
  // At the app's own sizes a texel is under a pixel here and even an unsnapped window barely shows.
  // (through the app's own setShadowMapSize: a resize that lost the shadow would fail the "in shadow" check below)
  await page.evaluate(() => window.__debug.shadowMapSize(512));
  await page.evaluate(() => {
    const d = window.__debug, G = d.G(), c = d.camera(), ctl = d.controls(), T = window.THREE;
    const a = G.cobalt ? (G.zoneCenter.staff || G.center) : (G.anchors.SEAT_Tommy || G.center);
    const r = c.position.distanceTo(ctl.target);
    ctl.target.set(a.x, G.floorY, a.z);
    c.position.set(a.x + r * .55, G.floorY + r * .7, a.z + r * .45);
    c.zoom = G.cobalt ? 6 : 2.6;
    c.updateProjectionMatrix();
    c.lookAt(ctl.target);
    if (G.cobalt) {
      // The studio has little unbaked shadow on the bare floor. Add a calibration
      // strip beside the desks for this test only, so a half-texel slip is visible
      // under the softer filter. The same strip is in every compared frame.
      const plate = new T.Mesh(new T.PlaneGeometry(2.6, 1.5),
        new T.MeshStandardMaterial({color:0xadb5c6,roughness:1}));
      plate.rotation.x = -Math.PI/2;
      plate.position.set(a.x-.75, G.floorY+.012, a.z+1.9);
      plate.receiveShadow = true;
      const slats = new T.InstancedMesh(new T.BoxGeometry(.074,.06,1.2), new T.MeshBasicMaterial(), 14);
      slats.layers.set(2); // the shadow-only layer in stage/lighting.js
      slats.castShadow = true;
      for (let i=0; i<14; i++) {
        const matrix = new T.Matrix4().makeRotationY(.09);
        matrix.setPosition(a.x-2.07+.18*i,G.floorY+.3,a.z+2.05);
        slats.setMatrixAt(i,matrix);
      }
      G.office.add(plate,slats);
    }
    d.api.wake(60000);
  });
  await page.waitForTimeout(6000);
  await page.waitForFunction(() => !window.__debug.api.info().stream.loading, null, { timeout: 300000 });
  await page.waitForTimeout(1500);
  const shot = () => page.locator('#gl').screenshot();
  // the view with the sun's shadow at full strength and at none (shadow.intensity is a live uniform: no recompiling)
  const pair = async () => {
    const strength = k => page.evaluate(k => { window.__debug.sun().shadow.intensity = k; window.__debug.api.wake(5000); }, k).then(() => frames(page, 4));
    await strength(1); const lit = await shot();
    await strength(0); const flat = await shot();
    await strength(1);
    return [lit, flat];
  };
  const before = await pair(), again = await pair();
  const key0 = await page.evaluate(() => window.__debug.shadowFit().key);
  await page.evaluate(([dx, dy]) => {   // move the camera (and its target) by dx, dy screen pixels along the screen axes
    const d = window.__debug, c = d.camera(), ctl = d.controls(), T = window.THREE;
    const upp = d.G().unit / c.zoom, vpp = upp;   // the camera maps one world unit per G.unit / zoom pixels (layoutCamera)
    const right = new T.Vector3().setFromMatrixColumn(c.matrixWorld, 0), up = new T.Vector3().setFromMatrixColumn(c.matrixWorld, 1);
    const off = right.multiplyScalar(dx * upp).addScaledVector(up, -dy * vpp);
    c.position.add(off); ctl.target.add(off); c.updateMatrixWorld();
  }, [DX, DY]);
  await page.waitForTimeout(3000);
  await page.waitForFunction(() => !window.__debug.api.info().stream.loading, null, { timeout: 300000 });
  await page.waitForTimeout(1500);
  const after = await pair(), key1 = await page.evaluate(() => window.__debug.shadowFit().key);
  // control: the same view with the shadow window nudged half a texel off the grid (what a crawling shadow does). The
  // measure must see it, or a pass above would prove nothing. fitShadow leaves the window alone while the view holds still.
  const nudged = await (async () => {
    await page.evaluate(() => { const sc = window.__debug.sun().shadow.camera, t = (sc.right - sc.left) / window.__debug.sun().shadow.mapSize.x; sc.left += t / 2; sc.right += t / 2; sc.updateProjectionMatrix(); });
    const p = await pair();
    await page.evaluate(() => { window.__debug.shadowFit().key = ''; window.__debug.api.wake(2000); });   // fit again
    return p;
  })();
  const cmp = await browser.newPage();
  const compare = ([A1, A0], [B1, B0], [C1, C0], dx, dy) => cmp.evaluate(async ([pngs, dx, dy, TOL]) => {
    const load = async b => { const im = new Image(); im.src = 'data:image/png;base64,' + b; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
    const [A1, A0, C1, C0, B1, B0] = await Promise.all(pngs.map(load)), W = 1000, H = 700;
    const L = (d, i) => .2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2];
    const shade = (lit, flat, i) => L(flat, i) - L(lit, i);   // how much the sun's shadow darkens this pixel
    let n = 0, over = 0, still = 0, sum = 0, shaded = 0, edge = 0;
    // where the unshadowed picture itself changed (a thin part landing a pixel apart), and the pixels next to it, are left out
    const near = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const xs = x - dx, ys = y - dy; if (xs < 0 || ys < 0 || xs >= W || ys >= H) continue;
      if (Math.abs(L(A0, (y * W + x) * 4) - L(B0, (ys * W + xs) * 4)) > 4) for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) near[(y + v) * W + x + u] = 1;
    }
    const hc = document.createElement('canvas'); hc.width = W; hc.height = H; const hx = hc.getContext('2d'), hd = hx.createImageData(W, H);
    const D = new Float32Array(W * H);   // how much the shadow changed at each compared pixel (0 where not compared)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, sa = shade(A1, A0, i), g = L(A1, i) * .35 + 150;
      hd.data[i] = hd.data[i + 1] = hd.data[i + 2] = g; hd.data[i + 3] = 255;
      if (sa > 6) shaded++;
      if (Math.abs(sa - shade(C1, C0, i)) > TOL) still++;
      const xs = x - dx, ys = y - dy; if (xs < 8 || ys < 8 || xs >= W - 8 || ys >= H - 8) continue;   // the camera moved right/down: content moved left/up
      if (near[y * W + x]) { edge++; continue; }
      const dd = Math.abs(sa - shade(B1, B0, (ys * W + xs) * 4)); n++; sum += dd; D[y * W + x] = dd;
    }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      if (!(D[y * W + x] > TOL)) continue;
      let nb = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) if ((u || v) && D[(y + v) * W + x + u] > TOL) nb++;
      if (nb < 2) continue;   // a lone flipped pixel, not a moving edge
      over++; const i = (y * W + x) * 4; hd.data[i] = 255; hd.data[i + 1] = 0; hd.data[i + 2] = 0;
    }
    hx.putImageData(hd, 0, 0);
    return { pct: 100 * over / n, mean: sum / n, edgePct: 100 * edge / (n + edge), stillPct: 100 * still / (W * H), shadedPct: 100 * shaded / (W * H), heat: hc.toDataURL('image/png') };
  }, [[A1, A0, C1, C0, B1, B0].map(b => b.toString('base64')), dx, dy, TOL]);
  const r = await compare(before, after, again, DX, DY), ctl = await compare(after, nudged, after, 0, 0);
  await cmp.close();
  fs.writeFileSync(path.join(OUT, 'pan-before.png'), before[0]); fs.writeFileSync(path.join(OUT, 'pan-after.png'), after[0]);
  fs.writeFileSync(path.join(OUT, 'pan-diff.png'), Buffer.from(r.heat.split(',')[1], 'base64'));
  fs.writeFileSync(path.join(OUT, 'pan-control.png'), Buffer.from(ctl.heat.split(',')[1], 'base64'));
  console.log(`pan        ${DX}x${DY} px: the shadow (on ${r.shadedPct.toFixed(1)} % of the view) changed by over ${TOL} levels (with 2 neighbours) on ${r.pct.toFixed(3)} % of pixels (mean ${r.mean.toFixed(3)}; ${r.edgePct.toFixed(3)} % left out at edges), shadow window ${key0 === key1 ? 'unchanged' : 'slid'}; same view twice: ${r.stillPct.toFixed(3)} %`);
  console.log(`control    the shadow window half a texel off the grid: ${ctl.pct.toFixed(3)} % of pixels changed (the pan above must stay under ${PAN_MAX} %)`);
  if (r.pct > PAN_MAX) fails.push(`panning by whole pixels moved the shadow by more than the pan on ${r.pct.toFixed(3)} % of the picture (see ${path.join(OUT, 'pan-diff.png')})`);
  if (ctl.pct < 5 * PAN_MAX) fails.push(`the control (a half-texel crawl) changed only ${ctl.pct.toFixed(3)} % of pixels: the pan measure is too blunt to trust`);
  if (r.shadedPct < 2) fails.push(`only ${r.shadedPct.toFixed(1)} % of the view is in shadow, too little to judge the pan`);
  if (key0 === key1) fails.push('the pan did not move the shadow window, so the test proved nothing (pan further)');

  for (const b of new Set(bad)) fails.push(b);
  await browser.close(); srv.close();
  console.log(fails.length ? 'FAILED:\n  ' + fails.join('\n  ') : 'Shadows passed.', `\nImages in ${OUT}`);
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
