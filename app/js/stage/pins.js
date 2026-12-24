/* HTML tags pinned to 3D points: name tags (kept from covering each other) and zone tags. */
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
const layer = { el: pinsEl };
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
  agentPins.sort((a, b) => b.y - a.y); // keep name tags from sitting on top of each other
  const placed = [],
    k = small ? clamp(0.82 + camera.zoom * 0.09, 0.84, 1.13) : clamp(1 + (camera.zoom - 1) * 0.1, 1, 1.25),
    TW = (small ? 66 : compact ? 50 : 92) * k,
    TH = (small ? 23 : 31) * k;
  for (const p of agentPins) {
    let dy = 0;
    for (let tries = 0; tries < 8; tries++) {
      const hitp = placed.find(q => Math.abs(q.x - p.x) < TW && Math.abs(q.y - (p.y + dy)) < TH);
      if (!hitp) break;
      dy = hitp.y - p.y - TH;
    }
    placed.push({ x: p.x, y: p.y + dy });
    p.dy = p.dy === undefined || Math.abs(dy - p.dy) < 0.05 ? dy : p.dy + (dy - p.dy) * glide;
    put(p, '--dy', p.dy.toFixed(1) + 'px');
    put(p, 'transform', `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0)`);
    put(
      p,
      'z-index',
      String(
        (p.el.classList.contains('talk') ? 4000 : p.el.classList.contains('sel') ? 3000 : 500) + Math.round((1 - p.depth) * 200),
      ),
    );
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

export { placePins, placeZoneTags, zoneTags };
