/* The office on the WebGPU backend, which is what a current Chrome, Edge or Safari runs (the other tests run on WebGL 2,
 * the fallback). A headless browser loses its WebGPU device as soon as a frame is shown on a canvas, so the page gets a
 * stand-in canvas context: three.js draws into an ordinary texture, nothing is shown, and each frame waits for the GPU to
 * finish the one before, as a display would make it. At each graphics level: the backend really is WebGPU, nothing reaches
 * the console as an error or a warning (WebGPU reports an invalid pipeline or render pass there), the frame is neither blank
 * nor black, and a picture of the office (people hidden) is saved as test/out/webgpu-<level>.png. On a software GPU a frame
 * takes a second or two.
 * Low has a scene pass of its own and each level gives back the GPU memory of the pass it does not draw, so the run ends by
 * going from Low back up to Medium: the pass that was let go must draw again.
 *   node test/webgpu-test.cjs          LEVELS=1,2,0,1 by default; FRAMES=8 drawn before each picture
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const et = require('./engine-test.cjs');
const APP = path.join(__dirname, '..');
const OUT = path.resolve(process.env.OUT || path.join(__dirname, 'out'));
const LEVELS = (process.env.LEVELS || '1,2,0,1').split(',').map(Number);
const FRAMES = +process.env.FRAMES || 8;
const NAME = ['low', 'medium', 'high'];

// runs in the page before the app: the stand-in canvas context, frame pacing, and a way to copy the finished frame out
const SHIM = `(() => {
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, opts) {
    if (type !== 'webgpu') return orig.call(this, type, opts);
    if (this.__standIn) return this.__standIn;
    const canvas = this;
    let cfg = null, tex = null;
    const ctx = {
      canvas,
      configure(c) { cfg = c; if (tex) tex.destroy(); tex = null; },
      unconfigure() { cfg = null; },
      getConfiguration() { return cfg; },
      getCurrentTexture() {
        if (!tex || tex.width !== canvas.width || tex.height !== canvas.height) {
          if (tex) tex.destroy();
          tex = cfg.device.createTexture({
            size: [Math.max(1, canvas.width), Math.max(1, canvas.height)],
            format: cfg.format,
            usage: (cfg.usage || 0) | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
            viewFormats: cfg.viewFormats || [],
          });
        }
        return tex;
      },
    };
    // nothing is shown, so nothing would pace the page: it would queue frames faster than a software GPU draws them
    const raf = window.requestAnimationFrame.bind(window);
    let gate = Promise.resolve();
    window.requestAnimationFrame = cb =>
      raf(() => gate.then(() => {
        cb(performance.now());
        if (cfg && cfg.device) gate = cfg.device.queue.onSubmittedWorkDone().catch(() => {});
      }));
    // the finished frame, over white as the page shows it (the canvas is see-through around the room): a PNG and two shares
    window.__frameOut = async () => {
      const d = cfg.device, w = tex.width, h = tex.height, bpr = Math.ceil((w * 4) / 256) * 256;
      const buf = d.createBuffer({ size: bpr * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const enc = d.createCommandEncoder();
      enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: bpr }, [w, h]);
      d.queue.submit([enc.finish()]);
      await buf.mapAsync(GPUMapMode.READ);
      const src = new Uint8Array(buf.getMappedRange()), bgra = /^bgra/.test(cfg.format);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d'), im = g.createImageData(w, h), o = im.data;
      let black = 0, drawn = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * bpr + x * 4, j = (y * w + x) * 4, a = src[i + 3] / 255, pad = 255 * (1 - a);
          const r = Math.min(255, src[i + (bgra ? 2 : 0)] + pad), gr = Math.min(255, src[i + 1] + pad), b = Math.min(255, src[i + (bgra ? 0 : 2)] + pad);
          o[j] = r; o[j + 1] = gr; o[j + 2] = b; o[j + 3] = 255;
          if (a > 0.5) drawn++;
          if (Math.max(r, gr, b) < 12) black++;
        }
      buf.unmap(); buf.destroy();
      g.putImageData(im, 0, 0);
      return { w, h, png: c.toDataURL('image/png').split(',')[1], blackPct: (100 * black) / (w * h), drawnPct: (100 * drawn) / (w * h) };
    };
    return (this.__standIn = ctx);
  };
})();`;

(async () => {
  const missing = et.preflight();
  if (missing) {
    console.log('skipped: ' + missing);
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await et.serve(null),
    url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch({
    args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
  const said = [];
  page.on('pageerror', e => said.push('uncaught ' + e.message));
  // expected: files that only the live app has, and Chrome on Windows not using powerPreference yet (crbug.com/369219127)
  const expected = /status of 404|powerPreference option is currently ignored/;
  page.on('console', m => {
    if ((m.type() === 'error' || m.type() === 'warning') && !expected.test(m.text()))
      said.push(m.type() + ' ' + m.text().slice(0, 300));
  });
  await page.addInitScript(
    `window.__debug = { level: ${LEVELS[0]} };\n${SHIM}\n` + fs.readFileSync(APP + '/test/mock-runtime.js', 'utf8'),
  );
  await page.goto(url + 'index.html');
  await page.waitForFunction(
    () => {
      const d = window.__debug;
      return (
        document.getElementById('stage-note').hidden &&
        d.api &&
        d.api.info().stream &&
        !d.api.info().stream.loading &&
        Object.values(d.chars).filter(c => c.face).length >= 7
      );
    },
    null,
    { timeout: 900000 },
  );
  const fails = [];
  const backend = await page.evaluate(() => window.__debug.api.backend);
  if (backend !== 'WebGPU') {
    // no WebGPU adapter in this browser build: nothing to test, and not the app's fault
    console.log(
      `skipped: the page runs on ${backend}, this browser gave no WebGPU device` +
        (said.length ? '\n  ' + said.slice(0, 3).join('\n  ') : ''),
    );
    await browser.close();
    srv.close();
    return;
  }
  const frames = n =>
    page.evaluate(
      n =>
        new Promise(res => {
          const d = window.__debug,
            prev = d.beforeRender;
          let k = 0;
          d.beforeRender = (...a) => {
            if (prev) prev(...a);
            if (++k > n) {
              d.beforeRender = prev;
              res();
            }
          };
          d.api.wake(600000);
        }),
      n,
    );
  for (const level of LEVELS) {
    const t0 = Date.now();
    await page.evaluate(l => (window.__debug.engine().level = l), level);
    await frames(FRAMES);
    // the saved picture is of the office alone: the people are drawn for the frames above, then hidden for two more
    await page.evaluate(() => Object.values(window.__debug.chars).forEach(c => (c.root.visible = false)));
    await frames(2);
    const f = await page.evaluate(() => window.__frameOut());
    await page.evaluate(() => Object.values(window.__debug.chars).forEach(c => (c.root.visible = true)));
    const png = path.join(OUT, `webgpu-${NAME[level]}.png`);
    fs.writeFileSync(png, Buffer.from(f.png, 'base64'));
    const now = await page.evaluate(() => window.__debug.engine().level);
    console.log(
      `${NAME[level]}: ${f.w}x${f.h}, ${f.drawnPct.toFixed(0)}% of the frame drawn, ${f.blackPct.toFixed(2)}% black, ${FRAMES} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`,
    );
    if (now !== level) fails.push(`${NAME[level]}: the engine is on level ${now}`);
    if (f.drawnPct < 25) fails.push(`${NAME[level]}: only ${f.drawnPct.toFixed(1)}% of the frame is drawn (see ${png})`);
    if (f.blackPct > 2) fails.push(`${NAME[level]}: ${f.blackPct.toFixed(1)}% of the frame is black (see ${png})`);
  }
  for (const s of [...new Set(said)]) fails.push('console: ' + s);
  await browser.close();
  srv.close();
  if (fails.length) {
    console.log('FAILED\n  ' + fails.join('\n  '));
    process.exit(1);
  }
  console.log(`The office runs on WebGPU at ${LEVELS.map(l => NAME[l]).join(', then ')}: no console errors, pictures in ${OUT}`);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
