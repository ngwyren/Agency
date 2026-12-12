/* The info card for the selected person: state, work, and how they feel (energy, stress, social: stage/life.js). */
import { $, app, h, icon, toast } from '../lib/dom.js';
import { clamp } from '../lib/util.js';
import { A, S, Stage } from '../state.js';
import { TITLES, freshGrowth, levelOf, toNext } from '../team/growth.js';
import { ST, TEAM, WHO } from '../team/team.js';
import { freeRect } from './chrome.js';
import { updateHint } from './dock.js';
import { avatar, renderTeamRow } from './overview.js';
import { openTab, showTask } from './panel.js';

const card = $('#card');
let cardFor = null;
const CE = {};
function cardStep(id) {
  const task = S.run || S.shown;
  const step = task && task.plan ? task.plan.steps.find(s => s.agent === id && (s.status === 'working' || s.text)) : null;
  return { task, step };
}
function selectAgent(id) {
  S.sel = id || null;
  Stage.select(S.sel);
  for (const t of TEAM) renderTeamRow(t.id);
  renderCard();
}
function renderCard() {
  const id = S.sel;
  if (!id || id === 'You') {
    card.hidden = true;
    cardFor = null;
    return;
  }
  const t = WHO[id],
    a = A[id];
  if (cardFor !== id) {
    cardFor = id;
    CE.chip = h('span', { class: 'chip' });
    CE.note = h('span', { class: 'line' });
    CE.fill = h('i');
    CE.bar = h('span', { class: 'bar', style: `--c:${t.hue}` }, CE.fill);
    CE.tail = h('p', { class: 'tail' });
    CE.does = h('p', { class: 'line', text: t.does });
    CE.persona = h('p', { class: 'line persona', text: t.persona || '' });
    CE.doing = h('p', { class: 'line doing' });
    CE.needs = h('div', { class: 'needs', style: `--c:${t.hue}` });
    CE.lv = h('span', { class: 'lv' });
    CE.lvFill = h('i');
    CE.lvBar = h('span', { class: 'bar xp', style: `--c:${t.hue}`, 'aria-hidden': 'true' }, CE.lvFill);
    CE.meters = {};
    CE.view = h('button', {
      class: 'btn sm',
      type: 'button',
      text: id === 'Michael' ? 'Xem việc' : 'Xem kết quả',
      onclick: () => {
        const { task, step } = cardStep(id);
        if (!task) return;
        showTask(task);
        if (step && step.ui) {
          step.ui.det.open = true;
          step.ui.det.scrollIntoView({ block: 'nearest' });
        }
      },
    });
    card.replaceChildren(
      h(
        'div',
        { class: 'info-h' },
        avatar(id),
        h('div', { class: 'who' }, h('b', { text: id }), h('span', { text: t.vi })),
        h('button', { class: 'ib flat', type: 'button', 'aria-label': 'Đóng', onclick: () => selectAgent(null) }, icon('x')),
      ),
      h('div', { class: 'grow-line' }, CE.lv, CE.lvBar),
      h('div', { class: 'row2', style: 'align-items:center' }, CE.chip, CE.note),
      CE.bar,
      CE.tail,
      CE.does,
      CE.persona,
      CE.doing,
      CE.needs,
      h(
        'div',
        { class: 'row2' },
        CE.view,
        h('button', {
          class: 'btn sm pri',
          type: 'button',
          text: id === 'Michael' ? 'Giao việc' : 'Giao việc riêng',
          onclick: () => assignTo(id),
        }),
        h('button', {
          class: 'btn sm',
          type: 'button',
          text: 'Huấn luyện',
          onclick: () => {
            openTab('team');
            setTimeout(() => {
              const ta = $('#note-' + id);
              if (ta) {
                ta.scrollIntoView({ block: 'center' });
                ta.focus();
              }
            }, 60);
          },
        }),
      ),
    );
  }
  CE.chip.dataset.st = a.st;
  CE.chip.textContent = a.st === 'work' && a.prog != null ? `${ST.work} ${Math.round(a.prog * 100)}%` : ST[a.st] || '';
  CE.note.textContent = a.st !== 'idle' && a.note ? a.note : '';
  CE.note.hidden = !CE.note.textContent;
  CE.bar.hidden = a.st !== 'work';
  CE.fill.style.width = ((a.prog || 0) * 100).toFixed(0) + '%';
  CE.tail.textContent = a.st === 'work' ? a.tail || '' : '';
  CE.tail.hidden = !CE.tail.textContent;
  // experience (agents/growth.js): level, title, lessons drawn
  const g = S.growth[id] || freshGrowth(),
    lv = levelOf(g.xp),
    n = g.lessons.length;
  CE.lv.textContent = `Cấp ${lv + 1} · ${TITLES[lv]}${n ? ` · ${n} kinh nghiệm` : ''}`;
  CE.lvFill.style.width = Math.round(toNext(g.xp) * 100) + '%';
  const { task, step } = cardStep(id);
  CE.does.hidden = a.st !== 'idle' || !!step;
  CE.persona.hidden = CE.does.hidden || !t.persona;
  CE.view.hidden = !(step || (id === 'Michael' && task));
  renderLife();
  card.hidden = false;
  positionCard();
}
// what they are up to between tasks, and their needs as three meters; kept current while the card is open
function renderLife() {
  const L = cardFor && Stage.life ? Stage.life(cardFor) : null;
  CE.needs.hidden = !L;
  CE.doing.hidden = !L || !L.doing || A[cardFor].st !== 'idle';
  if (!L) return;
  CE.doing.textContent = L.doing ? 'Đang: ' + L.doing : '';
  for (const [k, n] of Object.entries(L.needs)) {
    let m = CE.meters[k];
    if (!m) {
      m = CE.meters[k] = { fill: h('i') };
      m.bar = h(
        'span',
        { class: 'bar', role: 'meter', 'aria-label': n.label, 'aria-valuemin': '0', 'aria-valuemax': '100' },
        m.fill,
      );
      CE.needs.append(h('span', { text: n.label }), m.bar);
    }
    const pct = Math.round(n.v * 100);
    m.fill.style.width = pct + '%';
    m.bar.setAttribute('aria-valuenow', String(pct));
    m.bar.title = `${n.label}: ${pct}%`;
  }
}
window.setInterval(() => {
  if (!card.hidden && cardFor) renderLife();
}, 1000);
function positionCard() {
  if (card.hidden || !S.sel) return;
  const p = Stage.screenPos(S.sel),
    f = freeRect(),
    W = app.clientWidth,
    cw = card.offsetWidth || 300,
    ch = card.offsetHeight || 160;
  let x, y;
  if (!p || p.hidden || W < 720) {
    x = f.x + 12;
    y = f.y + 8;
  } else {
    x = p.x + 28;
    y = p.y - ch / 2;
    if (x + cw > f.x + f.w - 8) x = p.x - 28 - cw;
  }
  x = clamp(x, f.x + 8, Math.max(f.x + 8, f.x + f.w - cw - 8));
  y = clamp(y, f.y + 4, Math.max(f.y + 4, f.y + f.h - ch - 4));
  card.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
}
function assignTo(id) {
  $('#assignee').value = id;
  updateHint();
  openTab('office');
  if (S.run) toast('Team đang làm một việc. Việc mới giao được khi việc này xong.');
  setTimeout(() => $('#task').focus(), 30);
}

export { assignTo, positionCard, renderCard, selectAgent };
