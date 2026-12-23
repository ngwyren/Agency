/* The overview column: team list, KPIs, results by person, the compact strip. */
import { PILL, waitingCount } from '../agents/runner.js';
import { $, h, icon } from '../lib/dom.js';
import { REDUCE, dayMonth, dayStart } from '../lib/util.js';
import { A, S, Stage } from '../state.js';
import { ST, STAFF, TEAM, WHO } from '../team/team.js';
import { selectAgent } from './card.js';
import { renderHud } from './hud.js';

function avatar(id) {
  const t = WHO[id],
    a = h('span', { class: 'av', style: `--c:${t ? t.hue : '#5b6478'}`, 'aria-hidden': 'true' });
  if (id === 'You' || !t) a.append(icon('user', 16));
  else a.textContent = t.ab;
  return a;
}
const teamRows = {},
  stripBtns = {};
function buildTeamList() {
  const ul = $('#team'),
    strip = $('#strip');
  for (const t of TEAM) {
    const chip = h('span', { class: 'chip' }),
      bar = h('i'),
      barWrap = h('span', { class: 'bar', hidden: true }, bar),
      note = h('span');
    const btn = h(
      'button',
      {
        class: 'row',
        type: 'button',
        style: `--c:${t.hue}`,
        onclick: () => {
          selectAgent(t.id);
          Stage.focus(t.id);
        },
      },
      avatar(t.id),
      h('span', { class: 'who' }, h('b', { text: t.id }), note),
      chip,
      barWrap,
    );
    ul.append(h('li', null, btn));
    teamRows[t.id] = { btn, chip, bar, barWrap, note };
    const sb = h(
      'button',
      {
        class: 'sav',
        type: 'button',
        role: 'listitem',
        'aria-label': `${t.id}, ${t.vi}`,
        onclick: () => {
          selectAgent(t.id);
          Stage.focus(t.id);
        },
      },
      avatar(t.id),
      h('i'),
    );
    strip.append(sb);
    stripBtns[t.id] = sb;
  }
}
function renderTeamRow(id) {
  const r = teamRows[id],
    a = A[id];
  if (!r) return;
  r.chip.dataset.st = a.st;
  r.chip.textContent = a.st === 'work' && a.prog != null ? `${Math.round(a.prog * 100)}%` : ST[a.st] || '';
  r.note.textContent = a.st !== 'idle' && a.note ? a.note : WHO[id].role;
  r.barWrap.hidden = a.st !== 'work';
  r.bar.style.width = ((a.prog || 0) * 100).toFixed(0) + '%';
  r.btn.setAttribute('aria-current', String(S.sel === id));
  stripBtns[id].dataset.st = a.st;
  renderHud();
}
function doneCount() {
  const n = {};
  for (const t of S.history)
    if (t.plan) for (const s of t.plan.steps) if (s.status === 'done') n[s.agent] = (n[s.agent] || 0) + 1;
  return n;
}
let lastK = null;
function renderOverview() {
  const d0 = dayStart(),
    all = S.history;
  const running = S.run && S.run.plan ? S.run.plan.steps.filter(s => s.status === 'working').length : 0;
  const waiting = waitingCount(),
    approved = all.filter(t => t.status === 'approved');
  const K = [
    { n: all.length, label: 'Việc đã giao', sub: `${all.filter(t => t.createdAt >= d0).length} hôm nay` },
    { n: running, label: 'Đang xử lý', sub: S.run ? (PILL[S.run.status] || [''])[0] : 'Không có việc chạy' },
    { n: waiting, label: 'Chờ duyệt', sub: waiting ? 'Đang chờ bạn' : 'Không có' },
    { n: approved.length, label: 'Đã duyệt', sub: `${approved.filter(t => (t.approvedAt || 0) >= d0).length} hôm nay` },
  ];
  $('#k-date').textContent = dayMonth(new Date());
  $('#kpis').replaceChildren(
    ...K.map((k, i) => {
      const el = h(
        'div',
        { class: 'k' },
        h('b', { text: String(k.n) }),
        h('span', { text: k.label }),
        h('small', { text: k.sub }),
      );
      if (lastK && lastK[i] !== k.n && !REDUCE) {
        el.classList.add('flash');
        setTimeout(() => el.classList.remove('flash'), 900);
      }
      return el;
    }),
  );
  lastK = K.map(k => k.n);
  Stage.boards(K.map(k => ({ n: k.n, sub: k.sub })));
  const dn = doneCount(),
    max = Math.max(1, ...STAFF.map(id => dn[id] || 0)),
    total = STAFF.reduce((s, id) => s + (dn[id] || 0), 0);
  $('#dist-title').replaceChildren('Phân bổ kết quả', h('small', { text: total ? `${total} bản đã nộp` : '' }));
  $('#dist').replaceChildren(
    total
      ? h(
          'div',
          null,
          STAFF.map(id =>
            h(
              'div',
              { class: 'drow', title: `${id}: ${dn[id] || 0} kết quả đã nộp` },
              h('span', { text: id }),
              h(
                'span',
                { class: 'dbar' },
                h('i', { style: `--c:${WHO[id].hue};width:${(((dn[id] || 0) / max) * 100).toFixed(1)}%` }),
              ),
              h('span', { class: 'dval', text: String(dn[id] || 0) }),
            ),
          ),
        )
      : h('p', { class: 'empty', text: 'Chưa có kết quả nào. Sau mỗi việc, phần đóng góp của từng người hiện ở đây.' }),
  );
  renderBadges();
}
function renderBadges() {
  const n = waitingCount(),
    b = $('#n-wait');
  b.hidden = !n;
  b.textContent = String(n);
  renderHud();
}

export { avatar, buildTeamList, doneCount, renderBadges, renderOverview, renderTeamRow };
