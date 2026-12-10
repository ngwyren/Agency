/* Layout of the interface around the office: the free rectangle the camera frames. */
import { $, app } from '../lib/dom.js';
import { Stage } from '../state.js';
import { positionCard } from './card.js';

function freeRect() {
  const W = app.clientWidth,
    H = app.clientHeight,
    phone = W < 720,
    hud = !app.classList.contains('hud-off');
  const topEl = $('.top'),
    stripEl = $('#strip'),
    left = $('#left'),
    panel = $('#panel'),
    dock = $('#dock');
  const ar = app.getBoundingClientRect(),
    below = el => el.getBoundingClientRect().bottom - ar.top + 4;
  const shown = el => el.getClientRects().length > 0; // false when the element or a parent is hidden (clean base, H key)
  let top = shown(topEl) && !app.classList.contains('clean') ? below(topEl) : 12;
  if (hud) for (const el of [$('.tabs'), stripEl]) if (shown(el)) top = Math.max(top, below(el));
  const lw = hud && shown(left) ? left.offsetLeft + left.offsetWidth + 8 : 0;
  const open = panel.classList.contains('open') && shown(panel);
  let rw = open && !phone ? W - panel.offsetLeft + 8 : 0,
    bottom = shown(dock) ? dock.offsetHeight + 24 : 12;
  if (open && phone) bottom = H - panel.offsetTop + 8;
  if (rw > W * 0.62) rw = 0;
  return { x: lw, y: top, w: Math.max(160, W - lw - rw), h: Math.max(140, H - top - bottom) };
}
function layoutChrome() {
  const f = freeRect(),
    W = app.clientWidth;
  app.style.setProperty('--fl', f.x + 'px');
  app.style.setProperty('--fr', Math.max(0, W - f.x - f.w) + 'px');
  Stage.layout();
  positionCard();
}

export { freeRect, layoutChrome };
