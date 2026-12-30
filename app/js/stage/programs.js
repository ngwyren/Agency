/* The programs and web sites people have open while they work, each drawn as it looks: Photoshop as Photoshop, Pinterest as
   Pinterest. What is in them is what is really there: the record of the work (data/chat.js) names the program, the file or
   address, and carries the pictures themselves (assets of this artifact). Nothing is filled in: a picture that has not come
   yet is an empty frame with its own title. `app` is a key of PROGRAMS; `pic` a url of this artifact's assets.
     shot      { app, steps: [{ url, title, pic, y, stay, s }] }   the browser as it really was, capture by capture (made by
               tools/web.cjs): a new one at every scroll and every page. y: how far down the page; stay: what keeps its place
               while the page scrolls, [[x, y, width, height]]; s: the seconds it was looked at
               { app, url, pic }                          one capture, of the window or of the page at that address
     gallery   { app, url, q, items: [{ t, by, pic, r }], pick }   a site's results: pins, videos, stock pictures (r: height / width)
     canvas    { app, file, tool, pic, r, layers, props }  an editor with the picture being made in it, the step under way
     page      { app, url, title, by, pic, text: [] }      a page being read
     terminal  { title, lines: [] }                        commands and what they printed
   Everything is drawn in a space of W by H, as in screen-apps.js; `turn` counts how often the reader has moved on a page. */
import { H, W, arr, block, fit, font, picture, put, say, typist, wrap } from './screen-apps.js';

// badge: the letters of its icon, on, in. menu: its own menu bar. dark or light, and where its panels are
const ADOBE = { bar: '#323232', pane: '#2a2a2a', stage: '#1b1b1b', ink: '#e4e4e4', dim: '#9a9a9a', line: '#141414' },
  LIGHT = { bar: '#ffffff', pane: '#ffffff', stage: '#f0f1f5', ink: '#1f2430', dim: '#7b8194', line: '#dfe2ea' },
  FILM = { ...ADOBE, bar: '#1f1f1f', pane: '#232323', stage: '#111111' };
const PROGRAMS = {
  photoshop: {
    name: 'Photoshop',
    badge: ['Ps', '#001e36', '#31a8ff'],
    menu: ['File', 'Edit', 'Image', 'Layer', 'Type', 'Select', 'Filter', 'View'],
    look: ADOBE,
    list: 'Layers',
  },
  illustrator: {
    name: 'Illustrator',
    badge: ['Ai', '#330000', '#ff9a00'],
    menu: ['File', 'Edit', 'Object', 'Type', 'Select', 'Effect', 'View'],
    look: ADOBE,
    list: 'Layers',
  },
  indesign: {
    name: 'InDesign',
    badge: ['Id', '#49021f', '#ff3366'],
    menu: ['File', 'Edit', 'Layout', 'Type', 'Object', 'Table', 'View'],
    look: ADOBE,
    list: 'Pages',
  },
  lightroom: {
    name: 'Lightroom',
    badge: ['Lr', '#001e36', '#31a8ff'],
    menu: ['File', 'Edit', 'Photo', 'View'],
    look: ADOBE,
    list: 'Edit',
  },
  premiere: {
    name: 'Premiere Pro',
    badge: ['Pr', '#00005b', '#9999ff'],
    menu: ['File', 'Edit', 'Clip', 'Sequence', 'Markers', 'Graphics', 'View', 'Window'],
    look: FILM,
  },
  aftereffects: {
    name: 'After Effects',
    badge: ['Ae', '#00005b', '#9999ff'],
    menu: ['File', 'Edit', 'Composition', 'Layer', 'Effect', 'Animation', 'View'],
    look: FILM,
  },
  audition: { name: 'Audition', badge: ['Au', '#00005b', '#9999ff'], look: FILM },
  firefly: { name: 'Adobe Firefly', badge: ['Ff', '#eb1000', '#ffffff'], menu: [], look: ADOBE, list: 'Settings', site: true },
  express: {
    name: 'Adobe Express',
    badge: ['Ex', '#0b0b0b', '#ff6ad5'],
    menu: ['File', 'Resize'],
    look: LIGHT,
    list: 'Layers',
    left: true,
    site: true,
  },
  acrobat: { name: 'Acrobat', badge: ['A', '#b30b00', '#ffffff'], menu: ['File', 'Edit', 'View'], look: LIGHT, list: 'Pages' },
  canva: {
    name: 'Canva',
    badge: ['C', '#00b6c9', '#ffffff'],
    menu: ['File', 'Resize', 'Editing'],
    look: LIGHT,
    band: ['#00c4cc', '#7d2ae8'],
    list: 'Uploads',
    left: true,
    site: true,
  },
  figma: { name: 'Figma', badge: ['F', '#1e1e1e', '#a259ff'], menu: [], look: LIGHT, list: 'Layers', left: true },
  blender: {
    name: 'Blender',
    badge: ['B', '#e87d0d', '#ffffff'],
    menu: ['File', 'Edit', 'Render', 'Window'],
    look: { ...ADOBE, bar: '#2b2b2b', pane: '#303030', stage: '#393939' },
    list: 'Scene',
  },
  capcut: { name: 'CapCut', badge: ['C', '#0b0b0b', '#ffffff'], look: FILM },
  remotion: { name: 'Remotion Studio', badge: ['R', '#0b84f3', '#ffffff'], look: FILM },
  // sites. cols: columns of results; shape: height / width of every picture there (none: each its own); lines: of the title
  pinterest: { name: 'Pinterest', badge: ['P', '#e60023', '#ffffff'], host: 'pinterest.com', cols: 5, lines: 1, round: 5 },
  youtube: {
    name: 'YouTube',
    badge: ['▶', '#ff0033', '#ffffff'],
    host: 'youtube.com',
    cols: 3,
    shape: 9 / 16,
    lines: 2,
    round: 4,
  },
  tiktok: {
    name: 'TikTok',
    badge: ['♪', '#0b0b0b', '#25f4ee'],
    host: 'tiktok.com',
    cols: 5,
    shape: 16 / 9,
    lines: 1,
    round: 3,
  },
  instagram: {
    name: 'Instagram',
    badge: ['I', '#d62976', '#ffffff'],
    host: 'instagram.com',
    cols: 4,
    shape: 1,
    lines: 0,
    round: 0,
  },
  behance: { name: 'Behance', badge: ['Bē', '#0057ff', '#ffffff'], host: 'behance.net', cols: 4, shape: 0.8, lines: 1, round: 3 },
  stock: { name: 'Adobe Stock', badge: ['St', '#0d1a26', '#ffffff'], host: 'stock.adobe.com', cols: 4, lines: 0, round: 0 },
  google: { name: 'Google', badge: ['G', '#4285f4', '#ffffff'], host: 'google.com', cols: 4, lines: 1, round: 3 },
  web: { name: '', badge: ['◦', '#5f6b85', '#ffffff'], host: '', cols: 4, lines: 1, round: 3 },
};
const programOf = v => (v && Object.hasOwn(PROGRAMS, v.app) ? PROGRAMS[v.app] : null);
const siteOf = v => {
  const P = programOf(v);
  return P && (P.host || P.site) ? P : PROGRAMS.web;
};
const PAPER = '#ffffff',
  WORDS = '#1f2430',
  GREY = '#6b7280';

function badge(g, P, x, y, s) {
  const [t, on, ink] = P.badge;
  block(g, x, y, s, s, on, s * 0.22);
  font(g, s * (t.length > 1 ? 0.52 : 0.68), 700);
  g.textAlign = 'center';
  put(g, t, x + s / 2, y + s * 0.71, ink);
  g.textAlign = 'start';
}
// a picture filling a box, cut to it (cover) or whole inside it; false while there is none
function fill(g, url, x, y, w, h, r = 0, whole = false) {
  const img = picture(url);
  if (!img) return false;
  const iw = img.naturalWidth,
    ih = img.naturalHeight,
    k = whole ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih),
    dw = iw * k,
    dh = ih * k;
  g.save();
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.clip();
  g.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  g.restore();
  return true;
}
// down a page and up again, a step at every turn
function scrolled(turn, step, max) {
  if (max <= 0) return 0;
  const n = Math.ceil(max / step),
    k = turn % (2 * n);
  return Math.min(max, (k <= n ? k : 2 * n - k) * step);
}
const lights = (g, x, y) => ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => block(g, x + i * 6.5, y, 4, 4, c, 2));

/* A browser: the tab, the address; the page starts at y = TOP and has 1280 by 636 points, the window of tools/web.cjs. Drawn
   in units of four points. */
const TOP = 31.5;
function browser(g, v, title) {
  const P = siteOf(v),
    line = (...p) => {
      g.beginPath();
      p.forEach(([x, y], i) => (i && x !== null ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    };
  g.fillStyle = PAPER;
  g.fillRect(0, 0, W, H);
  g.save();
  g.scale(W / 320, W / 320);
  g.fillStyle = '#d9dee8';
  g.fillRect(0, 0, 320, 10);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => block(g, 4 + i * 5, 3.5, 3, 3, c, 1.5));
  block(g, 22, 1.8, 64, 12, '#f7f8fa', 2.4);
  g.fillStyle = '#f7f8fa';
  g.fillRect(0, 10, 320, 11);
  badge(g, P, 25, 3.9, 4);
  font(g, 3.3, 600);
  put(g, fit(g, title || P.name, 47), 31, 7.1, WORDS);
  g.strokeStyle = '#6d7587';
  g.lineWidth = 0.45;
  line([81, 4.9], [83, 6.9]);
  line([83, 4.9], [81, 6.9]);
  line([90, 5.9], [93, 5.9]);
  line([91.5, 4.4], [91.5, 7.4]);
  line([8.6, 15.5], [4.6, 15.5]);
  line([6.4, 13.7], [4.6, 15.5], [6.4, 17.3]);
  line([13.4, 15.5], [17.4, 15.5]);
  line([15.6, 13.7], [17.4, 15.5], [15.6, 17.3]);
  g.beginPath();
  g.arc(24.4, 15.5, 1.8, 0.7, 5.7);
  g.stroke();
  line([24.9, 14.5], [26.2, 14.5], [26.2, 13.2]);
  block(g, 31, 12, 276, 7, '#e6e9ef', 3.5);
  font(g, 3.5);
  put(g, fit(g, say(v.url).replace(/^https?:\/\/(www\.)?/, '') || P.host, 264), 35, 16.7, '#2b3346');
  g.fillStyle = '#e2e6ed';
  g.fillRect(0, 20.7, 320, 0.3);
  g.restore();
}

// steps: `turn` is the capture being looked at, `now` the time since it came up. A scroll glides from the one to the other
const GLIDE = 420; // ms
function shot(g, v, n, hue, now, turn) {
  const steps = arr(v.steps),
    o = steps.length ? { app: v.app, ...steps[turn] } : v,
    top = o.url ? TOP : 0,
    img = picture(o.pic);
  if (o.url) browser(g, o, say(o.title));
  else {
    g.fillStyle = '#1b1b1b';
    g.fillRect(0, 0, W, H);
  }
  if (!img) return;
  const h = (img.naturalHeight / img.naturalWidth) * W,
    room = H - top,
    k = W / img.naturalWidth,
    was = steps[turn - 1],
    from = was && was.url === o.url ? picture(was.pic) : null,
    way = from ? ((+o.y || 0) - (+was.y || 0)) * k : 0;
  g.save();
  g.imageSmoothingQuality = 'high';
  g.beginPath();
  g.rect(0, top, W, room);
  g.clip();
  // the capture of a window is about as tall as the screen: whole. That of a page is read down
  if (steps.length || h < room * 1.25) fill(g, o.pic, 0, top, W, room, 0, true);
  else g.drawImage(img, 0, top - scrolled(turn, room * 0.6, h - room), W, h);
  if (way && Math.abs(way) < room && now < GLIDE) {
    const left = (1 - now / GLIDE) ** 3; // of the way still to go: quick at first, then settling
    // the page they come from lies over the one they go to, or under it going up: neither one's own bar crosses the screen
    const both = [
      [img, way * left],
      [from, way * (left - 1)],
    ];
    if (way < 0) both.reverse();
    for (const [i, y] of both) g.drawImage(i, 0, top + y, W, h);
    for (const box of arr(o.stay).slice(0, 6)) {
      const [x, y, w, hh] = arr(box).map(Number);
      if (w > 0 && hh > 0) g.drawImage(img, x, y, w, hh, x * k, top + y * k, w * k, hh * k);
    }
  }
  g.restore();
}

function gallery(g, v, n, hue, now, turn) {
  const P = siteOf(v),
    take = typist(n),
    q = say(v.q),
    asked = take(q),
    items = arr(v.items).slice(0, 30),
    picks = [].concat(v.pick ?? []);
  browser(g, v, q ? `${q} · ${P.name}` : P.name);
  const y0 = TOP + 15,
    gap = 4,
    cols = P.cols || 4,
    w = (W - 12 - gap * (cols - 1)) / cols,
    text = P.lines ? 3 + P.lines * 6.6 + (P.lines > 1 ? 6 : 0) : 0,
    ends = Array(cols).fill(0);
  // each result under the shortest column, as those sites lay them
  const at = items.map(o => {
    const img = picture(o && o.pic),
      r = P.shape || (img ? img.naturalHeight / img.naturalWidth : +(o && o.r) || 1),
      h = w * Math.min(2.2, Math.max(0.45, r)),
      c = ends.indexOf(Math.min(...ends)),
      y = ends[c];
    ends[c] += h + text + gap;
    return { x: 6 + c * (w + gap), y, h };
  });
  const up = scrolled(turn, 62, Math.max(0, ...ends) - (H - y0));
  if (asked.length === q.length)
    items.forEach((o, i) => {
      if (!o || n < q.length + 4 + i * 5) return; // they come in one after another
      const { x, h } = at[i],
        y = y0 + at[i].y - up;
      if (y > H || y + h + text < TOP) return;
      const t = say(o.t);
      if (!fill(g, o.pic, x, y, w, h, P.round)) {
        block(g, x, y, w, h, '#e6e9ef', P.round);
        font(g, 6, 600);
        wrap(g, t, w - 8, Math.max(1, Math.floor((h - 6) / 7))).forEach((l, k) => put(g, l, x + 4, y + 9 + k * 7, GREY));
      }
      if (picks.includes(i)) {
        g.strokeStyle = P.badge[1];
        g.lineWidth = 1.6;
        g.beginPath();
        g.roundRect(x + 0.8, y + 0.8, w - 1.6, h - 1.6, P.round);
        g.stroke();
        badge(g, { badge: ['✓', P.badge[1], '#ffffff'] }, x + w - 12, y + 3, 9);
      }
      if (P.lines && t) {
        font(g, 5.8, 600);
        const ls = P.lines > 1 ? wrap(g, t, w - 2, P.lines) : [fit(g, t, w - 2)];
        ls.forEach((l, k) => put(g, l, x + 1, y + h + 7 + k * 6.6, WORDS));
        if (P.lines > 1) {
          font(g, 5.2);
          put(g, fit(g, say(o.by), w - 2), x + 1, y + h + 7 + ls.length * 6.6, GREY);
        }
      }
    });
  // the site's own bar stays on top
  g.fillStyle = PAPER;
  g.fillRect(0, TOP, W, 13);
  badge(g, P, 6, TOP + 2, 9);
  block(g, 19, TOP + 1.8, W - 40, 9.4, '#eceef2', 4.7);
  font(g, 6.6);
  put(g, fit(g, asked, W - 60), 26, TOP + 8.8, WORDS);
}

function page(g, v, n, hue, now, turn) {
  browser(g, v, say(v.title));
  const X = 92,
    w = W - 2 * X,
    lines = [];
  let y = TOP + 20;
  font(g, 11, 700);
  for (const l of wrap(g, say(v.title), w, 2)) {
    lines.push([l, y, 11, 700, WORDS]);
    y += 13;
  }
  if (v.by) {
    lines.push([say(v.by), y - 2, 6.5, 500, GREY]);
    y += 9;
  }
  const img = picture(v.pic),
    ph = img ? Math.min(130, (w * img.naturalHeight) / img.naturalWidth) : 0,
    py = y - 3;
  y += ph + (ph ? 9 : 2);
  font(g, 7.6);
  for (const p of arr(v.text).slice(0, 14)) {
    for (const l of wrap(g, say(p), w, 8)) {
      lines.push([l, y, 7.6, 500, '#323a4d']);
      y += 10;
    }
    y += 5;
  }
  const up = scrolled(turn, 70, y - H);
  g.save();
  g.beginPath();
  g.rect(0, TOP, W, H - TOP);
  g.clip();
  if (ph) fill(g, v.pic, X, py - up, w, ph, 2);
  for (const [t, at, px, weight, c] of lines) {
    if (at - up < TOP - 2 || at - up > H + 8) continue;
    font(g, px, weight);
    put(g, fit(g, t, w), X, at - up, c);
  }
  g.restore();
}

// the tool strip's icons: a move arrow, a marquee, a lasso, a crop, a brush, a letter, a shape, a hand
const TOOLS = [
  c => (c.moveTo(-2.4, -2.6), c.lineTo(2.4, 0.2), c.lineTo(0.2, 0.6), c.lineTo(-0.6, 2.8), c.closePath()),
  c => c.rect(-2.4, -2, 4.8, 4),
  c => c.ellipse(0, -0.4, 2.6, 1.8, 0.3, 0, 7),
  c => (
    c.moveTo(-1.6, -2.8),
    c.lineTo(-1.6, 1.8),
    c.lineTo(2.8, 1.8),
    c.moveTo(-2.8, -1.6),
    c.lineTo(1.6, -1.6),
    c.lineTo(1.6, 2.8)
  ),
  c => (c.moveTo(2.6, -2.6), c.lineTo(-0.6, 0.8), c.moveTo(-0.6, 0.8), c.arc(-1.5, 1.6, 1.1, 0, 7)),
  c => (c.moveTo(-2.2, -2.2), c.lineTo(2.2, -2.2), c.moveTo(0, -2.2), c.lineTo(0, 2.6)),
  c => c.roundRect(-2.4, -2.4, 4.8, 4.8, 1.4),
  c => (c.moveTo(-2.4, 2.4), c.lineTo(2.4, -2.4)),
];
// a program's own bar: its icon and menus
function menuBar(g, P) {
  const k = P.look;
  g.fillStyle = k.bar;
  g.fillRect(0, 0, W, 13);
  if (P.band) {
    const b = g.createLinearGradient(0, 0, W, 0);
    P.band.forEach((c, i) => b.addColorStop(i, c));
    g.fillStyle = b;
    g.fillRect(0, 0, W, 13);
  }
  lights(g, 5, 4.5);
  badge(g, P, 28, 2.2, 8.6);
  let x = 41;
  font(g, 6.4, 500);
  for (const m of P.menu || []) {
    put(g, m, x, 8.9, P.band ? '#ffffff' : k.ink);
    x += g.measureText(m).width + 7;
  }
  font(g, 6.4, 600);
  g.textAlign = 'end';
  put(g, P.name, W - 6, 8.9, P.band ? '#ffffff' : k.dim);
  g.textAlign = 'start';
}
// the window of a program around one of the sheets of screen-apps.js: its bar, and the file it has open
function programWindow(g, P, file) {
  const k = P.look;
  g.fillStyle = k.stage;
  g.fillRect(0, 0, W, H);
  menuBar(g, P);
  g.fillStyle = k.pane;
  g.fillRect(0, 13, W, 10);
  font(g, 6.4, 600);
  put(g, fit(g, say(file), W - 20), 10, 20.4, k.ink);
}
function canvas(g, v, n) {
  const own = programOf(v),
    P = own && own.look ? own : PROGRAMS.photoshop,
    k = P.look,
    side = 84,
    file = say(v.file);
  menuBar(g, P);
  // the step under way, as the program names it, and the file's tab
  g.fillStyle = k.pane;
  g.fillRect(0, 13, W, 12);
  const step = say(v.tool);
  if (step) {
    font(g, 6.6, 600);
    block(g, 18, 14.8, g.measureText(step).width + 10, 8.4, P.badge[1] === '#0b0b0b' ? P.badge[2] : P.badge[1], 2.5);
    put(g, step, 23, 21, '#ffffff');
  }
  const left = P.left ? side : 15,
    right = P.left ? 0 : side,
    top = 34;
  g.fillStyle = k.stage;
  g.fillRect(left, 25, W - left - right, H - 25);
  font(g, 6.2, 500);
  block(g, left, 25, Math.min(W - left - right, g.measureText(file).width + 14), 9, k.bar, 0);
  put(g, fit(g, file, W - left - right - 14), left + 6, 31.2, k.ink);
  // the picture itself, on its sheet
  const img = picture(v.pic),
    r = img ? img.naturalHeight / img.naturalWidth : +v.r || 0.5625,
    room = [W - left - right - 16, H - top - 12],
    pw = Math.min(room[0], room[1] / r),
    ph = pw * r,
    px = left + (W - left - right - pw) / 2,
    py = top + (H - top - ph) / 2;
  block(g, px - 0.5, py - 0.5, pw + 1, ph + 1, k.line, 0);
  block(g, px, py, pw, ph, '#ffffff', 0);
  if (img && v.cut) {
    // see-through: the squares every editor shows behind it
    g.save();
    g.beginPath();
    g.rect(px, py, pw, ph);
    g.clip();
    g.fillStyle = '#d5d7dc';
    for (let i = 0; i * 5 < pw; i++) for (let j = i % 2; j * 5 < ph; j += 2) g.fillRect(px + i * 5, py + j * 5, 5, 5);
    g.restore();
  }
  fill(g, v.pic, px, py, pw, ph);
  // tools, then the panel: what it is made of, and the values set
  if (!P.left) {
    g.fillStyle = k.pane;
    g.fillRect(0, 25, 15, H - 25);
    g.strokeStyle = k.dim;
    g.lineWidth = 0.9;
    TOOLS.forEach((draw, i) => {
      g.save();
      g.translate(7.5, 34 + i * 12);
      g.beginPath();
      draw(g);
      g.stroke();
      g.restore();
    });
  }
  const X = P.left ? 0 : W - side;
  g.fillStyle = k.pane;
  g.fillRect(X, 25, side, H - 25);
  g.fillStyle = k.line;
  g.fillRect(P.left ? side - 0.6 : X, 25, 0.6, H - 25);
  const take = typist(n);
  let y = 34;
  const props = arr(v.props).slice(0, 7);
  if (props.length) {
    font(g, 6.4, 700);
    put(g, 'Properties', X + 6, y, k.ink);
    y += 10;
    for (const p of props) {
      const [name, value] = arr(p).map(say);
      if (!take(name || '')) break;
      font(g, 5.8);
      put(g, fit(g, name || '', 40), X + 6, y, k.dim);
      g.textAlign = 'end';
      put(g, fit(g, value || '', 34), X + side - 5, y, k.ink);
      g.textAlign = 'start';
      y += 8.6;
    }
    y += 5;
  }
  const layers = arr(v.layers).slice(0, 12);
  if (!layers.length) return;
  font(g, 6.4, 700);
  put(g, P.list || 'Layers', X + 6, y, k.ink);
  y += 5;
  layers.forEach((name, i) => {
    const t = take(say(name));
    if (!t || y + 11 > H) return;
    if (!i) block(g, X + 3, y, side - 6, 11, k === LIGHT ? '#e8ecff' : '#474747', 2);
    block(g, X + 6, y + 2, 9, 7, k === LIGHT ? '#cfd5e4' : '#5c5c5c', 1);
    font(g, 5.8);
    put(g, fit(g, t, side - 26), X + 18, y + 7.6, k.ink);
    y += 12.5;
  });
}

const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';
function terminal(g, v, n, hue, now) {
  const take = typist(n);
  g.fillStyle = '#0c1018';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#1d2330';
  g.fillRect(0, 0, W, 13);
  lights(g, 5, 4.5);
  font(g, 6.6, 600);
  put(g, fit(g, say(v.title), W - 60), 32, 8.9, '#b9c3d8');
  g.font = `500 6.4px ${MONO}`;
  const out = [];
  for (const line of arr(v.lines).slice(-40)) {
    // what a command prints comes at once; the command itself is typed
    const l = say(line),
      typed = l.startsWith('$') ? take(l) : take(l) && l;
    if (!typed) break;
    out.push(fit(g, typed, W - 14));
    if (typed.length < l.length) break;
  }
  const seen = out.slice(-26);
  seen.forEach((l, i) => put(g, l, 7, 24 + i * 9.2, l.startsWith('$') ? '#8fe3a8' : '#d3dbea'));
  const last = seen[seen.length - 1] || '';
  if (now % 1060 < 530) g.fillRect(8 + g.measureText(last).width, 24 + Math.max(0, seen.length - 1) * 9.2 - 5.2, 3.4, 6.6);
}

const VIEWS = { shot, gallery, canvas, page, terminal };

export { GLIDE, VIEWS, badge, programOf, programWindow };
