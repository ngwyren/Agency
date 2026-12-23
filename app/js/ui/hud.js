/* The progress HUD: a glass card over the office with each staff member's share of the running task, in per cent, and the whole
   task's. Until the first real task of the visit, and while no result waits for approval, a made-up run plays in the office over
   and over, marked "Mô phỏng". It never asks Claude and never touches the team's real state (A) or the saved tasks; a real task
   stops it at once and the office goes back to the real state. Tests (window.__debug) get it only with __debug.demo. */
import { $, app, h, icon, isClean } from '../lib/dom.js';
import { REDUCE, clamp } from '../lib/util.js';
import { A, S, Stage } from '../state.js';
import { ST, STAFF, WHO } from '../team/team.js';
import { openTab } from './panel.js';

const STEPS = { planning: 'Nhận việc', meeting: 'Họp', working: 'Xử lý', reviewing: 'Rà soát', review: 'Chờ duyệt' };
const rows = {},
  opened = Date.now();
const waiting = () => S.history.filter(t => t.status === 'review');
const real = () => !!S.run || S.history.some(t => t.status === 'review' || t.createdAt >= opened);
let el = null,
  demo = null; // the made-up run: { at, phase, who: { id: { st, prog } }, timer }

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
    ),
    count = h('span', { class: 'n', hidden: true }),
    tasks = h(
      'button',
      { class: 'hf tasks', type: 'button', 'aria-label': 'Các việc đã giao', title: 'Các việc đã giao' },
      icon('list', 14),
      count,
    ),
    loops = !window.__debug || !!window.__debug.demo;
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
    h('header', null, h('b', { text: 'Tiến độ' }), h('span', { class: 'hp' }), tasks, fold),
    h('div', { class: 'htot' }, h('strong', { class: 'hn' }), total.el),
    list,
  );
  el._total = total;
  el._count = count;
  tasks.addEventListener('click', () => {
    S.view = 'list';
    openTab(S.tab === 'work' ? 'office' : 'work');
  });
  fold.addEventListener('click', () => {
    const open = el.classList.toggle('folded');
    fold.setAttribute('aria-expanded', String(!open));
    fold.setAttribute('aria-label', open ? 'Mở rộng' : 'Thu gọn');
    fold.title = open ? 'Mở rộng' : 'Thu gọn';
  });
  if (app.clientWidth < 720) fold.click(); // a phone shows the total alone until opened
  app.append(el);
  if (loops)
    window.setInterval(() => {
      if (!demo && !real() && isClean()) startDemo();
    }, 1000);
  renderHud();
}

// who is in the running task, and each one's state: the made-up run's, else the team's
function people() {
  if (demo) return STAFF.map(id => [id, demo.who[id]]);
  return STAFF.map(id => [id, A[id]]);
}
function inTask(id, a) {
  if (demo) return true;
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
  for (const [id, a] of people()) {
    const r = rows[id],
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
  const ready = demo || S.run ? 0 : waiting().length,
    step = demo ? 'Mô phỏng: ' + demo.phase : S.run ? STEPS[S.run.status] || '' : ready ? STEPS.review : '',
    busy = !!(demo || S.run),
    total = ready ? 1 : busy && n ? sum / n : 0,
    finished = demo && demo.phase === 'Hoàn tất';
  el.classList.toggle('busy', busy && !finished);
  el.classList.toggle('demo', !!demo);
  $('.hp', el).textContent = step || 'Chưa có việc';
  $('.hn', el).textContent = `${pct(total)}%`;
  setBar(el._total, total);
  const open = waiting().length;
  el._count.hidden = !open;
  el._count.textContent = String(open);
}

/* The made-up run: Michael plans, the six work at their own pace, Michael reviews, then the office goes back to normal. */
const PACE = { Tommy: 15, CJ: 11, Niko: 13, Franklin: 17, Jason: 12, Trevor: 14 }; // seconds of work each
function show(id, a) {
  Stage.agent(id, a);
}
function startDemo() {
  if (real() || demo) return;
  demo = { at: performance.now(), phase: 'Nhận việc', who: {}, timer: 0, review: 0, end: 0 };
  for (const id of STAFF) demo.who[id] = { st: 'idle', prog: null, note: '' };
  show('Michael', { st: 'plan', prog: null, note: '' });
  demo.timer = window.setInterval(tickDemo, 200);
  renderHud();
}
function tickDemo() {
  if (real()) return endDemo(); // a real task took over
  const t = (performance.now() - demo.at) / 1000;
  if (t < 2.5) return;
  if (demo.phase === 'Nhận việc') {
    demo.phase = 'Xử lý';
    show('Michael', { st: 'idle', prog: null, note: '' });
    for (const id of STAFF) show(id, (demo.who[id] = { st: 'work', prog: 0, note: '' }));
  }
  if (demo.phase === 'Xử lý') {
    let left = 0;
    for (const id of STAFF) {
      const a = demo.who[id];
      if (a.st !== 'work') continue;
      // eased so it slows near the end, as a long answer does
      const x = clamp((t - 2.5) / PACE[id], 0, 1),
        p = REDUCE ? x : 1 - Math.pow(1 - x, 1.6);
      if (x >= 1) show(id, (demo.who[id] = { st: 'done', prog: 1, note: '' }));
      else {
        a.prog = p;
        show(id, a);
        left++;
      }
    }
    if (!left) {
      demo.phase = 'Rà soát';
      demo.review = t;
      show('Michael', { st: 'review', prog: null, note: '' });
    }
  } else if (demo.phase === 'Rà soát' && t - demo.review > 3) {
    demo.phase = 'Hoàn tất';
    demo.end = t;
    show('Michael', { st: 'idle', prog: null, note: '' });
  } else if (demo.phase === 'Hoàn tất' && t - demo.end > 3) {
    endDemo();
    return startDemo(); // straight into the next round
  }
  renderHud();
}
function endDemo() {
  if (!demo) return;
  window.clearInterval(demo.timer);
  demo = null;
  for (const id of ['Michael', ...STAFF]) Stage.agent(id, A[id]); // back to what the team is really doing
  renderHud();
}

export { buildHud, renderHud };
