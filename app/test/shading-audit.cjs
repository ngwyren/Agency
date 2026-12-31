/* Shading audit: a graphics tester for the office, next to engine-test.cjs (which covers loading, levels, physics).
 *
 * For each graphics level (Low, Medium, High) and three views (whole office, desks up close, kitchen or printer close-up) it hides
 * the people, holds the camera still and takes four screenshots 1.5 s apart. With nothing moving, any change between them
 * is the renderer itself: anti-aliasing that never settles, noise that crawls, shadows that shimmer. It reports:
 *   flickOver4 / flickOver12  % of pixels whose brightness changes by more than 4 / 12 levels (of 255) between shots
 *   grain                     mean difference of a pixel to its 4 neighbours (edges count too: compare runs, not views)
 *   blackPct                  % of near-black pixels (the old TRAA smear was 33 %)
 * and writes each first shot plus a flicker map (red: over 12 levels, yellow: over 4) to OUT.
 *
 * It fails on: a script error; a console error or warning about shaders, NaN, or the removed PCFSoftShadowMap; any black
 * area over 3 %; or a still view where over 1 % of pixels flicker by more than 12 levels (typical: 0.1-0.4 %, on thin
 * edges at the overview).
 *
 *   node app/test/shading-audit.cjs                  all levels and views (about 40 min in a headless WebGL 2 browser)
 *   LEVELS=2 VIEWS=desks node app/test/shading-audit.cjs
 *   INDEX=/path/to/changed/index.html TAG=try node app/test/shading-audit.cjs     an experiment against the same scene
 */
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path'), os = require('os');
const et = require('./engine-test.cjs');
const OUT = process.env.OUT || path.join(os.tmpdir(), 'dmc-shading'), TAG = process.env.TAG || 'run';
const LEVELS = (process.env.LEVELS || '0,1,2').split(',').map(Number);
const VIEWS = (process.env.VIEWS || 'overview,desks,kitchen').split(',');
const FLICKER_MAX = 1, BLACK_MAX = 3;
const BAD_CONSOLE = /shader|NaN|PCFSoftShadowMap|uniform|compile|link error/i;
fs.mkdirSync(OUT, { recursive: true });

// decoded and measured in the browser (no image library needed)
async function stats(browser, pngs) {
  const p = await browser.newPage();
  const r = await p.evaluate(async b64s => {
    const imgs = []; let W = 0;
    for (const b of b64s) { const im = new Image(); im.src = 'data:image/png;base64,' + b; await im.decode(); const c = document.createElement('canvas'); c.width = W = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); imgs.push(x.getImageData(0, 0, c.width, c.height).data); }
    const n = imgs[0].length / 4, H = n / W, luma = d => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = .2126 * d[i * 4] + .7152 * d[i * 4 + 1] + .0722 * d[i * 4 + 2]; return o; };
    const ls = imgs.map(luma), a = ls[0];
    let flick = 0, over4 = 0, over12 = 0, cnt = 0;
    for (let k = 1; k < ls.length; k++) for (let i = 0; i < n; i++) { const d = Math.abs(ls[k][i] - ls[k - 1][i]); flick += d; cnt++; if (d > 4) over4++; if (d > 12) over12++; }
    let black = 0; for (let i = 0; i < n; i++) if (a[i] < 20) black++;
    let grain = 0, gc = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; grain += Math.abs(a[i] - (a[i - 1] + a[i + 1] + a[i - W] + a[i + W]) / 4); gc++; }
    const hc = document.createElement('canvas'); hc.width = W; hc.height = H; const hx = hc.getContext('2d'), hd = hx.createImageData(W, H);
    for (let i = 0; i < n; i++) {
      let m = 0; for (let k = 1; k < ls.length; k++) m = Math.max(m, Math.abs(ls[k][i] - ls[k - 1][i]));
      const g = a[i] * .35 + 150;
      hd.data[i * 4] = m > 4 ? 255 : g; hd.data[i * 4 + 1] = m > 12 ? 0 : m > 4 ? 200 : g; hd.data[i * 4 + 2] = m > 4 ? 0 : g; hd.data[i * 4 + 3] = 255;
    }
    hx.putImageData(hd, 0, 0);
    return { heat: hc.toDataURL('image/png'), flickMean: +(flick / cnt).toFixed(3), flickOver4: +(100 * over4 / cnt).toFixed(3), flickOver12: +(100 * over12 / cnt).toFixed(3), grain: +(grain / gc).toFixed(3), blackPct: +(100 * black / n).toFixed(2) };
  }, pngs.map(b => b.toString('base64')));
  await p.close();
  r.heat = Buffer.from(r.heat.split(',')[1], 'base64');
  return r;
}

(async () => {
  const srv = await et.serve(process.env.INDEX || null), url = `http://127.0.0.1:${srv.address().port}/`;
  const mock = fs.readFileSync(path.join(__dirname, 'mock-runtime.js'), 'utf8');
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const report = {}, fails = [];
  for (const level of LEVELS) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    const bad = [];
    page.on('pageerror', e => bad.push('script error: ' + e.message));
    page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && BAD_CONSOLE.test(m.text())) bad.push(m.type() + ': ' + m.text().slice(0, 300)); });
    await page.addInitScript(`window.__debug = { level: ${level} };\n` + mock);
    await page.goto(url + 'index.html');
    await page.waitForFunction(() => document.getElementById('stage-note').hidden && window.__debug.api && window.__debug.api.info().stream && !window.__debug.api.info().stream.loading, null, { timeout: 900000 });
    // nothing may move but the renderer: no wandering, people hidden
    await page.evaluate(() => { const d = window.__debug, G = d.G(); G.ambient = false; for (const id in d.chars) d.chars[id].root.visible = false; document.getElementById('pins').hidden = true; });
    const studio = await page.evaluate(() => !!window.__debug.G().cobalt);
    for (const view of VIEWS.map(v => studio && v === 'kitchen' ? 'printer' : v)) {
      await page.evaluate(v => {
        const d = window.__debug, G = d.G(), c = d.camera(), ctl = d.controls();
        const poi = G.pois.find(p => /coffee|kitchen/i.test(p.key));
        const at = v === 'desks' ? (G.anchors.SEAT_Tommy || G.center)
          : v === 'printer' ? { x: -3.3, z: -3.25 }
          : v === 'kitchen' ? (poi || G.center) : G.center;
        G.follow = null; const dx = at.x - ctl.target.x, dz = at.z - ctl.target.z;
        ctl.target.x += dx; ctl.target.z += dz; c.position.x += dx; c.position.z += dz;
        c.zoom = v === 'overview' ? 1 : v === 'desks' ? 2.6 : 5; c.updateProjectionMatrix(); ctl.update(); d.api.wake(60000);
      }, view);
      await page.waitForTimeout(9000);
      // the first frame can take most of a minute on the CPU renderer, a screenshot waits 30 s for one, and a view asks for its
      // files only when it is drawn: wait for four frames, not the clock, then keep the office drawing while it is measured
      await page.evaluate(() => new Promise(done => { let n = 4; const f = () => (n-- > 0 ? requestAnimationFrame(f) : done()); f(); }));
      await page.waitForFunction(() => !window.__debug.api.info().stream.loading, null, { timeout: 300000 });
      await page.evaluate(() => window.__debug.api.wake(60000));
      await page.waitForTimeout(4000);   // anti-aliasing history settles
      const shots = [];
      for (let k = 0; k < 4; k++) { shots.push(await page.screenshot()); await page.waitForTimeout(1500); }
      const tag = `L${level}-${view}`, s = await stats(browser, shots);
      fs.writeFileSync(path.join(OUT, `${TAG}-${tag}.png`), shots[0]);
      fs.writeFileSync(path.join(OUT, `${TAG}-${tag}-flicker.png`), s.heat); delete s.heat;
      report[tag] = s;
      console.log(tag.padEnd(12), `flicker >4: ${s.flickOver4} %  >12: ${s.flickOver12} %  grain ${s.grain}  black ${s.blackPct} %`);
      if (s.flickOver12 > FLICKER_MAX) fails.push(`${tag}: ${s.flickOver12} % of a still picture flickers by more than 12 levels (see ${TAG}-${tag}-flicker.png)`);
      if (s.blackPct > BLACK_MAX) fails.push(`${tag}: ${s.blackPct} % of the picture is black`);
    }
    for (const b of new Set(bad)) fails.push(`Level ${level}: ${b}`);
    await page.close();
  }
  fs.writeFileSync(path.join(OUT, `${TAG}.json`), JSON.stringify(report, null, 1));
  await browser.close(); srv.close();
  console.log(fails.length ? 'FAILED:\n  ' + fails.join('\n  ') : `All ${Object.keys(report).length} views passed.`, `\nShots and flicker maps in ${OUT}`);
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
