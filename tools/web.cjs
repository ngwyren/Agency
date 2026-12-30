#!/usr/bin/env node
/* Browse the web as one of the team, with a capture of the page at every step, for that person's screen in the 3D office.
     node tools/web.cjs <who> open <url>        a page
     node tools/web.cjs <who> scroll [px]       down the page (a negative number: up); without a number, most of a window
     node tools/web.cjs <who> click <text|n>    the link or button with that text, or the n-th link of the list printed
     node tools/web.cjs <who> back
     node tools/web.cjs <who> new               a new piece of work: earlier captures are deleted
     node tools/web.cjs stop                    closes the browser (it closes by itself after 20 minutes without work)
   Each step prints where they are and what can be read there, and adds to workspace/.web/<who>/steps.json:
     { url, title, file, y, stay, s }           as "shot" wants it in app/js/stage/programs.js, with `file` to be uploaded for `pic`
   The browser is a fresh one with nobody signed in, and it stays so: there is no way to type here. Where a site asks for a
   login the step says so and nothing is captured: go to a page that is open to all. */
const fs = require('fs'),
  http = require('http'),
  path = require('path'),
  { spawn } = require('child_process');

const DIR = path.join(__dirname, '../workspace/.web'),
  PORT = path.join(DIR, 'port'),
  WINDOW = { width: 1280, height: 636 }, // the page on their screens: 1280 by 720 points less the browser's bar
  IDLE = 20 * 60e3,
  KEEP = 40; // captures kept per person
const [, , who, what = '', ...rest] = process.argv;

// both run in the page. What can be pressed in the window, with its words
function pressable() {
  const seen = e => {
      const r = e.getBoundingClientRect();
      return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(e).visibility !== 'hidden';
    },
    words = e =>
      (e.innerText || e.getAttribute('aria-label') || (e.querySelector('img') || {}).alt || '').trim().replace(/\s+/g, ' ');
  return {
    seen,
    all: [...document.querySelectorAll('a[href], button')].filter(e => seen(e) && words(e)).map(e => ({ e, words: words(e) })),
  };
}
// what is on the page now, as its reader sees it
function look({ seen, all }) {
  const text = [],
    walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n && text.join(' ').length < 1500; n = walk.nextNode()) {
    const t = n.data.trim().replace(/\s+/g, ' ');
    if (t && n.parentElement && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(n.parentElement.tagName) && seen(n.parentElement)) text.push(t);
  }
  // what stays put while the page scrolls: bars, boxes over it
  const stay = [];
  for (const e of document.body.querySelectorAll('*')) {
    const c = getComputedStyle(e);
    if (c.position !== 'fixed' && c.position !== 'sticky') continue;
    const r = e.getBoundingClientRect();
    if (!seen(e) || (r.width > innerWidth * 0.95 && r.height > innerHeight * 0.9)) continue;
    if (c.position === 'sticky' && !(Math.abs(r.top - parseFloat(c.top)) < 2 && scrollY > 4)) continue;
    if (stay.length < 6 && !stay.some(s => s.e.contains(e)))
      stay.push({ e, box: [r.left, r.top, r.width, r.height].map(Math.round) });
  }
  return {
    url: location.href,
    title: document.title,
    y: Math.round(scrollY),
    end: Math.round(scrollY + innerHeight) >= document.documentElement.scrollHeight - 4,
    login: [...document.querySelectorAll('input[type=password]')].some(seen),
    stay: stay.map(s => s.box),
    links: all.slice(0, 40).map(o => o.words.slice(0, 70)),
    text: text.join(' ').slice(0, 1500),
  };
}

// the browser, kept open between the steps
async function serve() {
  const { chromium } = require('playwright'),
    browser = await chromium.launch(),
    pages = {};
  let timer = 0;
  const quit = async () => {
      fs.rmSync(PORT, { force: true });
      await browser.close().catch(() => {});
      process.exit(0);
    },
    awake = () => {
      clearTimeout(timer);
      timer = setTimeout(quit, IDLE);
    };
  async function step(name, does, args) {
    const dir = path.join(DIR, name),
      list = path.join(dir, 'steps.json');
    let steps = fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, 'utf8')) : [];
    if (does === 'new') {
      steps.forEach(s => fs.rmSync(path.join(dir, s.file), { force: true }));
      fs.rmSync(list, { force: true });
      if (pages[name]) await pages[name].context().close();
      delete pages[name];
      return { done: 'new' };
    }
    if (!pages[name]) {
      const c = await browser.newContext({ viewport: WINDOW, locale: 'en-US' });
      pages[name] = await c.newPage();
      c.on('page', p => p !== pages[name] && ((pages[name] = p), 0)); // a link that opens a new tab: they read on there
    }
    let page = pages[name];
    const before = await page.evaluate(() => scrollY).catch(() => 0);
    if (does === 'open') {
      const url = /^https?:\/\//.test(args[0]) ? args[0] : 'https://' + args[0];
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
    } else if (does === 'scroll') {
      await page.mouse.move(WINDOW.width / 2, WINDOW.height / 2);
      await page.mouse.wheel(0, Number(args[0]) || Math.round(WINDOW.height * 0.75));
    } else if (does === 'back') await page.goBack({ waitUntil: 'domcontentloaded', timeout: 25000 });
    else if (does === 'click') {
      const h = await page.evaluateHandle(`(({ all }, t) => {
        const low = t.toLowerCase(), o = +t >= 1 ? all[t - 1] : all.find(o => o.words.toLowerCase() === low) || all.find(o => o.words.toLowerCase().includes(low));
        return o && o.e;
      })((${pressable})(), ${JSON.stringify(args.join(' '))})`);
      if (!h.asElement()) throw new Error('nothing to press here says: ' + args.join(' '));
      await h.asElement().click({ timeout: 6000 });
    } else throw new Error('no such step: ' + does);
    // the page as it settles: its pictures in the window are there, or four seconds have gone by
    await page.waitForTimeout(900);
    page = pages[name];
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
    await page
      .waitForFunction(
        () =>
          [...document.images].every(i => {
            const r = i.getBoundingClientRect();
            return (i.complete && i.naturalWidth) || r.bottom < 0 || r.top > innerHeight || r.width < 40;
          }),
        null,
        { timeout: 4000 },
      )
      .catch(() => {});
    await page.waitForTimeout(does === 'scroll' ? 300 : 1500); // a site that wants a login asks for it by now
    const at = await page.evaluate(`(${look})((${pressable})())`);
    if (at.login) return { ...at, captured: false };
    if (does === 'scroll' && at.y === before) return { ...at, captured: false, still: true };
    fs.mkdirSync(dir, { recursive: true });
    const now = Date.now(),
      file = now.toString(36) + '.jpg',
      last = steps[steps.length - 1];
    await page.screenshot({ path: path.join(dir, file), type: 'jpeg', quality: 80 });
    if (last) last.s = Math.round((now - last.at) / 100) / 10;
    steps.push({ url: at.url.slice(0, 160), title: at.title.slice(0, 90), file, y: at.y, stay: at.stay, at: now });
    steps.slice(0, -KEEP).forEach(s => fs.rmSync(path.join(dir, s.file), { force: true }));
    steps = steps.slice(-KEEP);
    fs.writeFileSync(list, JSON.stringify(steps, null, 1));
    return { ...at, captured: path.join(dir, file) };
  }
  const queue = {}; // one step at a time for each person
  const server = http.createServer((q, r) => {
    let body = '';
    q.on('data', d => (body += d));
    q.on('end', () => {
      awake();
      const { name, does, args } = JSON.parse(body);
      const answer = o => r.end(JSON.stringify(o));
      if (does === 'stop') return (answer({ done: 'stop' }), quit());
      queue[name] = (queue[name] || Promise.resolve()).then(() =>
        step(name, does, args).then(answer, e => answer({ error: e.message.split('\n')[0] })),
      );
    });
  });
  server.listen(0, '127.0.0.1', () => {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(PORT, String(server.address().port));
    awake();
  });
}

const ask = (port, o) =>
  new Promise((yes, no) => {
    const q = http.request({ host: '127.0.0.1', port, method: 'POST' }, r => {
      let body = '';
      r.on('data', d => (body += d));
      r.on('end', () => yes(JSON.parse(body)));
    });
    q.on('error', no);
    q.end(JSON.stringify(o));
  });
async function main() {
  const o = { name: who, does: who === 'stop' ? 'stop' : what, args: rest },
    port = () => (fs.existsSync(PORT) ? +fs.readFileSync(PORT, 'utf8') : 0);
  let a = port() && (await ask(port(), o).catch(() => null)); // null: that browser is gone
  if (!a) {
    if (o.does === 'stop') return;
    fs.rmSync(PORT, { force: true });
    spawn(process.execPath, [__filename, '--serve'], { detached: true, stdio: 'ignore' }).unref();
    for (let i = 0; i < 100 && !port(); i++) await new Promise(r => setTimeout(r, 100));
    a = await ask(port(), o);
  }
  if (a.error) {
    console.log('Không được:', a.error);
    process.exitCode = 1;
  } else if (a.done) console.log('Xong:', a.done);
  else {
    console.log(`${a.title}\n${a.url}\nđã cuộn ${a.y} px${a.end ? ', hết trang' : ''}`);
    if (a.login) console.log('TRANG ĐÒI ĐĂNG NHẬP: không chụp, không đi tiếp ở đây. Chọn trang công khai khác.');
    else if (a.still) console.log('Trang không cuộn thêm được.');
    else console.log('ảnh:', a.captured);
    console.log('\nĐọc được:', a.text, '\n\nBấm được:', a.links.map((t, i) => `[${i + 1}] ${t}`).join('  '));
  }
}
if (who === '--serve') serve();
else if (!/^[A-Za-z]+$/.test(who || '') || (who !== 'stop' && !/^(open|scroll|click|back|new)$/.test(what))) {
  console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].split('/*')[1]);
  process.exitCode = 1;
} else main();
