/* HTML tags pinned to 3D points: name tags and speech bubbles (kept from covering each other) and zone tags. */
import { h } from '../lib/dom.js';
import { REDUCE, clamp } from '../lib/util.js';
import { pins } from './characters.js';
import { G, camera, canvas, pinsEl, v3 } from './core.js';

// writes a style only when it says something new: an unchanged one still costs the browser a look at the tag, every frame
function put(p, name, value) {
  const was = p.css || (p.css = {});
  if (was[name] === value) return;
  was[name] = value;
  p.el.style.setProperty(name, value);
}
const GAP = 3, // left between two tags, and
  EDGE = 8, // between a tag and the edge of the picture (CSS pixels)
  TAIL = 17, // a bubble's tail keeps this far from its corners
  NOWHERE = { l: 0, r: 0, t: 0, b: 0 };
const layer = { el: pinsEl };

/* How big each tag is laid out (before --k), and where the progress card lies: told by the browser when they change, since
   asking for them every frame would cost a layout. */
const owners = new WeakMap();
let hud = NOWHERE;
const sizer = new ResizeObserver(seen => {
  for (const e of seen) {
    const p = owners.get(e.target),
      b = e.borderBoxSize[0];
    if (p) {
      if (!b.inlineSize) continue; // hidden just now: it comes back as it was
      p.tw = b.inlineSize;
      p.th = b.blockSize;
    } else if (!b.inlineSize) hud = NOWHERE;
    else {
      const r = e.target.getBoundingClientRect();
      hud = { l: r.left - GAP, r: r.right + GAP, t: r.top - GAP, b: r.bottom + GAP };
    }
  }
});
function measure(p) {
  const tag = p.el.querySelector('.tag');
  owners.set(tag, p);
  sizer.observe(tag);
  p.tw = p.th = 0;
  if (hud !== NOWHERE) return;
  const card = pinsEl.parentElement.querySelector('.hud');
  if (card) sizer.observe(card);
}
// a bubble as wide as its longest line: wrapped words alone leave the box at its full width, empty on the right
function fitWords(tx) {
  tx.style.width = '';
  const laid = tx.offsetWidth;
  if (!laid) return;
  const drawn = tx.getBoundingClientRect().width / laid, // the scale it is shown at (--k, and the bounce it opens with)
    words = document.createRange();
  words.selectNodeContents(tx);
  tx.style.width = Math.ceil(words.getBoundingClientRect().width / drawn) + 1 + 'px';
}

const boxOf = (p, dx, dy) => ({ l: p.x + dx - p.bw / 2, r: p.x + dx + p.bw / 2, t: p.y + dy - p.bh, b: p.y + dy });
const meet = (a, b) => a.l < b.r + GAP && b.l < a.r + GAP && a.t < b.b + GAP - 1 && b.t < a.b + GAP - 1;
const shared = (a, b) =>
  Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
// how far sideways a tag goes to stay whole in the picture, when the person under it is in it
const inside = (p, dx, w) => (p.x < 0 || p.x > w ? dx : clamp(dx, EDGE + p.bw / 2 - p.x, w - EDGE - p.bw / 2 - p.x));

/* A speech bubble goes where it covers least: over its own person, else slid to one side (the tail stays over the head) or
   raised. What it may cover, in square pixels: name tags, other bubbles and the progress card, and at a third of that the
   people themselves. It stays where it is unless somewhere else is clearly better. */
function placeBubble(p, placed, people, w, h) {
  const slide = Math.max(0, p.bw / 2 - TAIL),
    settled = 0.09 * p.bw * p.bh, // how much better another place must be before it moves there
    lifts = [0];
  for (const q of placed) {
    const up = q.t - GAP - p.y;
    if (up < 0 && up > -1.6 * p.bh) lifts.push(up);
  }
  let best = null,
    least = Infinity;
  for (const up of lifts) {
    const dy = p.y > 0 && p.y < h ? Math.max(up, EDGE + p.bh - p.y) : up;
    for (let s = -4; s <= 4; s++) {
      const dx = inside(p, (s / 4) * slide, w),
        box = boxOf(p, dx, dy);
      let cost = 3 * Math.abs(dx) + 12 * Math.abs(dy) + 2 * shared(box, hud);
      for (const q of placed) cost += shared(box, q);
      for (const q of people) if (q.p !== p) cost += shared(box, q) / 3;
      if (p.at && Math.abs(dx - p.at.dx) + Math.abs(dy - p.at.dy) > slide / 4 + 4) cost += settled;
      if (cost < least) {
        least = cost;
        best = { dx, dy };
      }
    }
  }
  return best;
}
/* On whole pixels of the screen while it rests, or the words on it are smeared over two; a slow sway of less than a pixel
   does not move it. In full motion it goes where it is, between pixels too. */
function settle(p, axis, v) {
  const s = p.rest[axis],
    step = 1 / (window.devicePixelRatio || 1),
    moving = Math.abs(v - s.v) > 0.6;
  s.v = v;
  if (moving) {
    s.at = null;
    return v;
  }
  if (s.at === null || Math.abs(v - s.at) > 0.8 * step) s.at = Math.round(v / step) * step;
  return s.at;
}

let lastPlaced = 0;
function placePins() {
  // a tag moved aside to clear another glides there (about 0.2 s) instead of jumping a tag's height in one frame
  const now = performance.now(),
    glide = REDUCE ? 1 : 1 - Math.exp(-clamp((now - lastPlaced) / 1000, 0, 0.1) * 14);
  lastPlaced = now;
  const w = G.view.w || canvas.clientWidth,
    hh = G.view.h || canvas.clientHeight,
    agentPins = [],
    compact = w < 560,
    small = pinsEl.parentElement.classList.contains('clean');
  pinsEl.classList.toggle('compact', compact);
  pinsEl.classList.toggle('tiny', !!G.fc && G.fc.h < 220);
  for (const p of pins) {
    p.pos(v3);
    v3.project(camera);
    const x = ((v3.x + 1) / 2) * w,
      y = ((1 - v3.y) / 2) * hh,
      out = x < -120 || x > w + 120 || y < -120 || y > hh + 160 || (compact && p.live && !p.live.textContent);
    if (p.el.hidden !== out) p.el.hidden = out;
    p.x = x;
    p.y = y;
    p.depth = v3.z;
    if (out) continue;
    if (p.z0 === 500) agentPins.push(p);
    else {
      put(p, 'transform', `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`);
      put(p, 'z-index', String(p.z0 + Math.round((1 - v3.z) * 200)));
    }
  }
  const k = small ? clamp(0.82 + camera.zoom * 0.09, 0.84, 1.13) : clamp(1 + (camera.zoom - 1) * 0.1, 1, 1.25),
    metre = (hh * camera.zoom) / (camera.top - camera.bottom),
    placed = [],
    people = [],
    talking = [];
  agentPins.sort((a, b) => b.y - a.y); // the people in front first: theirs stay put
  for (const p of agentPins) {
    if (p.tw === undefined) measure(p);
    p.bw = (p.tw || (small ? 56 : 92)) * k;
    p.bh = (p.th || (small ? 21 : 28)) * k;
    people.push({ p, l: p.x - 0.3 * metre, r: p.x + 0.3 * metre, t: p.y + 0.05 * metre, b: p.y + 0.8 * metre });
    if (small && p.el.classList.contains('talk')) {
      talking.push(p);
      continue;
    }
    // keep name tags from sitting on top of each other
    const at = { dx: inside(p, 0, w), dy: 0 };
    let box = boxOf(p, at.dx, 0);
    for (let tries = 0; tries < 8; tries++) {
      const under = placed.find(q => meet(box, q));
      if (!under) break;
      at.dy = under.t - GAP - p.y;
      box = boxOf(p, at.dx, at.dy);
    }
    placed.push(box);
    p.at = at;
    p.bubble = false;
  }
  for (const p of talking) {
    if (!p.bubble) p.at = null; // just begun: anywhere is as good
    p.bubble = true;
    p.at = placeBubble(p, placed, people, w, hh);
    placed.push(boxOf(p, p.at.dx, p.at.dy));
  }
  for (const p of agentPins) {
    const { dx, dy } = p.at;
    if (!p.rest) {
      p.rest = { x: { v: 0, at: null }, y: { v: 0, at: null } };
      p.dx = dx;
      p.dy = dy;
    }
    p.dx = Math.abs(dx - p.dx) < 0.05 ? dx : p.dx + (dx - p.dx) * glide;
    p.dy = Math.abs(dy - p.dy) < 0.05 ? dy : p.dy + (dy - p.dy) * glide;
    put(p, 'transform', `translate3d(${settle(p, 'x', p.x + p.dx).toFixed(2)}px,${settle(p, 'y', p.y + p.dy).toFixed(2)}px,0)`);
    if (p.bubble) put(p, '--tail', (-p.dx / k).toFixed(1) + 'px'); // the tail stays over the head
    put(p, 'z-index', String((p.bubble ? 4000 : p.el.classList.contains('sel') ? 3000 : 500) + Math.round((1 - p.depth) * 200)));
  }
  put(layer, '--k', k.toFixed(2)); // in steps of under a pixel: each new value has the browser draw every tag's text again
}
const zoneTags = [];
function placeZoneTags(list) {
  zoneTags.forEach(p => {
    p.el.remove();
    pins.splice(pins.indexOf(p), 1);
  });
  zoneTags.length = 0;
  for (const z of list) {
    const live = h('span', { class: 'live' });
    const el = h(
      'div',
      { class: 'pin zone' },
      h('div', { class: 'in' }, h('div', { class: 'ztag', style: `--zc:${z.color || '#2f5bff'}` }, h('i'), z.label, live)),
    );
    pinsEl.prepend(el);
    const p = { el, live, key: z.key, z0: 100, x: 0, y: 0, depth: 0, pos: out => out.set(z.x, z.y, z.z) };
    pins.push(p);
    zoneTags.push(p);
  }
}

export { fitWords, placePins, placeZoneTags, zoneTags };
