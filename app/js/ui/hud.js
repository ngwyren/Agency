/* The progress HUD: a glass card over the office with each staff member's share of the running task, in per cent, and the whole
   task's. It moves only while a real task runs; otherwise it stands at 0% and says there is no task. */
import { $, app, h, icon } from '../lib/dom.js';
import { clamp } from '../lib/util.js';
import { A, S } from '../state.js';
import { ST, STAFF, WHO } from '../team/team.js';

const STEPS = { planning: 'Nhận việc', meeting: 'Họp', working: 'Xử lý', reviewing: 'Rà soát', review: 'Chờ duyệt' };
const rows = {};
let el = null;

const pct = p => Math.round(clamp(p, 0, 1) * 100);
function bar(cls) {
  const fill = h('i');
  return { el: h('div', { class: cls, role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill), fill };
}
function setBar(b, p) {
  b.fill.style.width = (p * 100).toFixed(1) + '%';
  b.el.setAttribute('aria-valuenow', String(pct(p)));
}

function buildHud() {
  const total = bar('hb big'),
    list = h('ul', { class: 'hl' }),
    fold = h(
      'button',
      {
        class: 'hf',
        type: 'button',
        'aria-expanded': 'true',
        'aria-controls': 'hud-list',
        'aria-label': 'Thu gọn',
        title: 'Thu gọn',
      },
      icon('chev', 16),
    );
  list.id = 'hud-list';
  for (const id of STAFF) {
    const b = bar('hb'),
      val = h('span', { class: 'hv' });
    b.el.setAttribute('aria-label', `Tiến độ của ${id}`);
    const li = h(
      'li',
      { 'data-st': 'idle', style: `--c:${WHO[id].hue}` },
      h('i', { class: 'dot' }),
      h('b', { text: id }),
      b.el,
      val,
    );
    rows[id] = { li, b, val };
    list.append(li);
  }
  total.el.setAttribute('aria-label', 'Tiến độ cả việc');
  el = h(
    'section',
    { class: 'hud', id: 'hud', 'aria-label': 'Tiến độ công việc' },
    h('header', null, h('b', { text: 'Tiến độ' }), h('span', { class: 'hp' }), fold),
    h('div', { class: 'htot' }, h('strong', { class: 'hn' }), total.el),
    list,
  );
  el._total = total;
  fold.addEventListener('click', () => {
    const open = el.classList.toggle('folded');
    fold.setAttribute('aria-expanded', String(!open));
    fold.setAttribute('aria-label', open ? 'Mở rộng' : 'Thu gọn');
    fold.title = open ? 'Mở rộng' : 'Thu gọn';
  });
  if (app.clientWidth < 720) fold.click(); // a phone shows the total alone until opened
  app.append(el);
  renderHud();
}

// whether someone is in the running task
function inTask(id, a) {
  const plan = S.run && S.run.plan;
  if (plan && plan.steps) return plan.steps.some(s => s.agent === id);
  if (S.run && S.run.direct) return S.run.direct === id;
  return a.st !== 'idle';
}
function share(a) {
  if (a.st === 'done') return 1;
  if (a.st === 'work') return a.prog || 0;
  return 0;
}
function renderHud() {
  if (!el) return;
  let sum = 0,
    n = 0;
  for (const id of STAFF) {
    const a = A[id],
      r = rows[id],
      p = share(a),
      on = inTask(id, a);
    r.li.dataset.st = a.st;
    r.li.classList.toggle('off', !on);
    setBar(r.b, p);
    r.val.textContent = a.st === 'work' ? `${pct(p)}%` : a.st === 'done' ? '100%' : ST[a.st] || '';
    if (on) {
      sum += p;
      n++;
    }
  }
  const busy = !!S.run,
    step = busy ? STEPS[S.run.status] || '' : '',
    total = n ? sum / n : 0;
  el.classList.toggle('busy', busy);
  $('.hp', el).textContent = busy ? step : 'Chưa có việc';
  $('.hn', el).textContent = `${pct(busy ? total : 0)}%`;
  setBar(el._total, busy ? total : 0);
}

export { buildHud, renderHud };
