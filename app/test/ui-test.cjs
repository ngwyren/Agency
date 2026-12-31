/* UI test: the team at work, end to end, against the fake window.claude in mock-runtime.js (no real Claude calls).
 *
 * With the interface shown (the app starts in its clean, office-only look), it gives the whole team a task and follows it:
 * Michael plans, the team meets, each step is written, Michael reviews, it waits for you. Then it asks Niko to redo a step
 * with feedback, approves, gives CJ a task of their own, opens the info card, the team and knowledge tabs and the 3D scene
 * sheet, uses the keyboard on the office, and reloads to check that both tasks were saved. It fails on any script error,
 * an unexpected console error, or a step that does not happen.
 *
 *   node app/test/ui-test.cjs              (about 3 minutes in a headless WebGL 2 browser)
 */
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path'), os = require('os');
const et = require('./engine-test.cjs');
const OUT = process.env.OUT || path.join(os.tmpdir(), 'dmc-ui');
const EXPECTED = /\/_blob\/|Failed to load resource|uv" not found|WebGPU is not available|No available adapters|GPU stall|GL Driver|powerPreference option is currently ignored/;   // the last: Chrome on Windows, crbug.com/369219127
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const srv = await et.serve(process.env.INDEX || null), url = `http://127.0.0.1:${srv.address().port}/`;
  const mock = fs.readFileSync(path.join(__dirname, 'mock-runtime.js'), 'utf8');
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 0.5 })   // same layout, a quarter of the pixels to draw;
  const fails = [], errors = [], t0 = Date.now();
  const log = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s `, ...a);
  const check = (ok, what) => { if (!ok) fails.push(what); log(ok ? 'ok  ' : 'FAIL', what); };
  page.on('pageerror', e => errors.push('script error: ' + e.message));
  page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !EXPECTED.test(m.text())) errors.push(m.type() + ': ' + m.text().slice(0, 300)); });
  await page.addInitScript('window.__debug = { level: 0 };\n' + mock);   // Low: the 3D office is not what this test is about
  const open = async () => {
    await page.goto(url + 'index.html');
    await page.waitForFunction(() => document.getElementById('stage-note').hidden && window.__debug.api, null, { timeout: 600000 });
    await page.evaluate(() => { document.getElementById('app').classList.remove('clean'); window.dispatchEvent(new Event('resize')); });
    // the first frame of the office can take most of a minute here, and until it is drawn no click gets through (it waits for
    // the button to hold still over two frames, 30 s at most): wait for frames, not the clock
    await page.evaluate(() => new Promise(done => { let n = 3; const f = () => (n-- > 0 ? requestAnimationFrame(f) : done()); f(); }));
    await page.waitForTimeout(800);
  };
  const pill = () => page.$eval('#p-pill', e => e.textContent);
  const until = (text, ms = 120000) => page.waitForFunction(t => document.getElementById('p-pill').textContent === t, text, { timeout: ms, polling: 200 });

  await open();
  log('office ready');
  // every text the task's status pill shows, in order: a slow machine can skip past a poll, never past this
  await page.evaluate(() => {
    const el = document.getElementById('p-pill'), seen = window.__pills = [el.textContent];
    new MutationObserver(() => { if (seen[seen.length - 1] !== el.textContent) seen.push(el.textContent); }).observe(el, { childList: true, characterData: true, subtree: true });
  });

  /* a task for the whole team. The steps start after the meeting, and the mock answers each in about a second. They are held
     until the work phase shows, then let go: the order below holds whatever the machine's speed. */
  await page.evaluate(() => { window.__hold = new Promise(r => { window.__release = r; }); });
  await page.fill('#task', 'Soạn chuỗi 4 email chào hàng BLACK ROUGE cho nhà phân phối ở UAE');
  await page.click('#send');
  await page.waitForFunction(() => /Đang họp|Đang xử lý/.test(document.getElementById('p-pill').textContent), null, { timeout: 60000, polling: 100 }).catch(() => {});
  check(!(await page.$eval('#p-body', e => /\bnull\b|undefined/.test(e.textContent))), 'no "null" or "undefined" in the panel');
  await until('Đang xử lý', 600000).catch(() => {});
  await page.evaluate(() => { window.__hold = null; window.__release(); });
  await until('Chờ bạn duyệt', 600000).then(() => check(true, 'the result waits for you'), async () => check(false, 'the result waits for you (pill: ' + await pill() + ')'));
  const seq = await page.evaluate(() => window.__pills);
  const at = label => seq.indexOf(label);
  check(at('Đang họp') > 0 && at('Đang họp') < at('Đang xử lý') && at('Đang xử lý') < at('Michael đang rà soát') && at('Michael đang rà soát') < at('Chờ bạn duyệt'),
    'plan, meeting, work, review, waiting, in that order (' + seq.filter(Boolean).join(' > ') + ')');
  await page.waitForTimeout(1500);
  const r1 = await page.evaluate(() => ({
    steps: document.querySelectorAll('.st').length, meet: document.querySelectorAll('.meet li').length,
    badge: document.getElementById('n-wait').hidden ? '' : document.getElementById('n-wait').textContent,
    tables: document.querySelectorAll('.md table').length, unknown: [...document.querySelectorAll('.meet li')].some(l => /Lucas/.test(l.textContent)),
  }));
  check(r1.steps >= 3, `the plan has steps (${r1.steps})`);
  check(r1.meet >= 3, `the meeting has lines (${r1.meet})`);
  // everyone in the meeting speaks for themselves, told their own character and nobody else's
  const voices = await page.evaluate(async () => {
    const { TEAM } = await import('/js/team/team.js'), staff = TEAM.filter(t => t.voice);
    const turns = (window.__prompts || []).filter(x => x.includes('BẠN ĐANG NGỒI TRONG CUỘC HỌP'));
    return { staff: staff.length, turns: turns.length, ok: turns.every(x => { const who = staff.filter(t => x.includes(t.voice)); return who.length === 1 && x.startsWith('Bạn là ' + who[0].id) && x.includes(who[0].persona); }) };
  });
  check(voices.staff === 7 && voices.turns >= 3 && voices.ok, `each turn in the meeting is asked of that person, in their own voice (${voices.turns} turns)`);
  check(!r1.unknown, 'a meeting line from someone not in the plan is left out');
  check(r1.badge === '1', `the Công việc tab shows 1 waiting (${r1.badge || 'none'})`);
  check(r1.tables >= 1, 'Markdown tables render');
  await page.screenshot({ path: path.join(OUT, '1-review.png') });

  /* redo Niko's step with feedback, remembered for next time */
  const niko = '.st:has(.st-who b:text-is("Niko"))';
  await page.click(niko + ' summary');
  await page.click(niko + ' >> text=Yêu cầu sửa');
  await page.fill(niko + ' .fb textarea', 'Viết ngắn hơn, ký tên Michael');
  await page.click(niko + ' >> text=Gửi cho Niko');
  await page.waitForTimeout(500);
  await until('Chờ bạn duyệt', 90000).then(() => check(true, 'the redone step comes back for review'), () => check(false, 'the redone step comes back for review'));
  const prompt = await page.evaluate(() => (window.__prompts || []).filter(x => x.startsWith('Bạn là Niko')).pop() || '');
  check(prompt.includes('Viết ngắn hơn'), "Niko's new prompt carries the feedback");

  /* approve */
  await page.click('text=Duyệt kết quả');
  await page.waitForTimeout(1200);
  check(await page.$eval('#n-wait', e => e.hidden), 'after approval nothing waits');

  /* a task for CJ alone: no meeting */
  await page.click('#p-close');
  await page.selectOption('#assignee', 'CJ');
  await page.fill('#task', 'Lập tiêu chí chấm điểm lead cho nhà phân phối ở Saudi Arabia');
  await page.press('#task', 'Enter');
  await until('Chờ bạn duyệt', 120000).then(() => check(true, "CJ's own task reaches review"), () => check(false, "CJ's own task reaches review"));
  const r2 = await page.evaluate(() => ({ steps: document.querySelectorAll('.st').length, meet: document.querySelectorAll('.meet li').length }));
  check(r2.steps === 1 && r2.meet === 0, `a direct task has one step and no meeting (${r2.steps} steps, ${r2.meet} meeting lines)`);
  await page.click('text=Duyệt kết quả');
  await page.waitForTimeout(800);

  /* the rest of the interface */
  await page.click('#p-close');
  // someone walking by can pass their tag over Tommy's for a moment (the nearer one is on top): wait until his is clear
  await page
    .waitForFunction(() => {
      const tags = [...document.querySelectorAll('.pin .tag')].filter(e => e.offsetParent),
        t = tags.find(e => e.matches('.pin.agent .tag') && (e.querySelector('b') || {}).textContent === 'Tommy');
      if (!t) return false;
      const a = t.getBoundingClientRect();
      return tags.every(e => { const b = e.getBoundingClientRect(); return e === t || a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top; });
    }, null, { timeout: 20000 })
    .catch(() => log("Tommy's tag stayed under another one for 20 s"));
  // force: a name tag breathes with its mascot (a fraction of a pixel every frame), so it is never "stable" to Playwright
  await page.click('.pin.agent:has(.tag b:text-is("Tommy")) .tag', { timeout: 10000, force: true }).catch(e => log('click:', e.message.split('\n')[0]));
  await page.waitForTimeout(1200);
  const card = await page.$eval('#card', e => (e.hidden ? 'hidden' : e.textContent.trim().slice(0, 50)));
  check(/Tommy/.test(card), `clicking Tommy's tag opens the info card (card: ${card})`);
  await page.click('#gl', { position: { x: 900, y: 140 } });
  for (const k of ['e', '+', 'h', 'h', 'Home']) { await page.keyboard.press(k); await page.waitForTimeout(400); }
  await page.click('#tab-team'); await page.waitForTimeout(400);
  check(await page.$eval('#p-body', e => /Tommy/.test(e.textContent) && /CJ/.test(e.textContent)), 'the team tab lists the team');
  const grown = await page.$eval('#p-body', e => ({ text: e.textContent, lessons: e.querySelectorAll('.lessons li').length }));
  check(/ngắn gọn/.test(grown.text) && !/USD/.test(grown.text) && !/Lucas/.test(grown.text), `the lesson Niko learnt shows in the team tab, the priced and unknown ones do not (${grown.lessons} lessons)`);
  check(/Cấp \d/.test(grown.text), 'the team tab shows each level');
  await page.click('#tab-brain'); await page.waitForTimeout(400);
  check(await page.$eval('#p-body', e => e.querySelectorAll('textarea').length >= 3), 'the knowledge tab has its fields');
  await page.click('#p-close');
  await page.click('#b-scene'); await page.waitForTimeout(400);
  check(await page.$eval('#sheet-wrap', e => !e.hidden), 'the 3D scene sheet opens');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check(await page.$eval('#sheet-wrap', e => e.hidden), 'Escape closes it');
  await page.screenshot({ path: path.join(OUT, '2-after.png') });

  /* saved: both tasks are there after a reload */
  await open();
  await page.click('#tab-work'); await page.waitForTimeout(800);
  const saved = await page.$$eval('#p-body .hist, #p-body li, #p-body .task', els => els.map(e => e.textContent).join(' | '));
  check(/UAE/.test(saved) && /Saudi/.test(saved), 'both tasks are still there after a reload');

  for (const e of new Set(errors)) fails.push(e);
  await browser.close(); srv.close();
  console.log(fails.length ? 'FAILED:\n  ' + fails.join('\n  ') : 'The interface passed.', `\nScreenshots in ${OUT}`);
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
