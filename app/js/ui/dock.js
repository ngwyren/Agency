/* The task bar: assignee, suggestions, the task box, and the running task's track. */
import { PHASES, advance, newTask, setAgent, stopByClick } from '../agents/runner.js';
import { $, h, isClean, toast } from '../lib/dom.js';
import { A, S } from '../state.js';
import { SUGGEST } from '../team/knowledge.js';
import { STAFF, TEAM } from '../team/team.js';
import { layoutChrome } from './chrome.js';
import { renderHud } from './hud.js';
import { renderOverview } from './overview.js';
import { showTask } from './panel.js';

const taskBox = $('#task');
$('#assignee').append(
  ...TEAM.map(t => h('option', { value: t.id, text: t.id === 'Michael' ? 'Cả team (Michael)' : `${t.id} (${t.role})` })),
);
function updateHint() {
  if (S.off) return;
  const who = $('#assignee').value,
    note = $('#dock-note');
  note.classList.remove('bad');
  taskBox.placeholder = who === 'Michael' ? 'Gõ việc cần giao cho cả team' : `Gõ việc cần giao cho ${who}`;
  note.textContent =
    who === 'Michael'
      ? 'Michael sẽ lập kế hoạch, họp với team rồi chia việc. Trong app, nhân viên chưa tra cứu web; chỗ thiếu dữ liệu sẽ ghi [CẦN XÁC MINH].'
      : `Giao thẳng cho ${who}, bắt đầu ngay, không họp. ${who} chưa tra cứu web; chỗ thiếu dữ liệu sẽ ghi [CẦN XÁC MINH].`;
}
$('#assignee').addEventListener('change', updateHint);
function renderDock() {
  const run = S.run;
  $('#dock-idle').hidden = !!run;
  $('#dock-run').hidden = !run;
  if (run) {
    $('#run-title').textContent = run.title || run.text;
    const phases = run.direct ? PHASES.filter(p => p[0] !== 'meeting' && p[0] !== 'reviewing') : PHASES,
      at = phases.findIndex(p => p[0] === run.status);
    $('#track').replaceChildren(
      ...phases.map(([, label], i) => h('li', { class: i < at ? 'done' : i === at ? 'now' : null, text: label })),
    );
  }
  if (S.off) {
    const n = $('#dock-note');
    n.textContent = S.off;
    n.classList.add('bad');
  }
  $('#send').disabled = !!S.off;
  renderHud();
  requestAnimationFrame(layoutChrome);
}
function samplingOff(msg) {
  S.off = msg;
  renderDock();
}
SUGGEST.forEach(t =>
  $('#chips').append(
    h('button', {
      class: 'sug',
      type: 'button',
      text: t,
      onclick: () => {
        taskBox.value = t;
        grow();
        taskBox.focus();
      },
    }),
  ),
);
function grow() {
  taskBox.style.height = 'auto';
  taskBox.style.height = Math.min(140, taskBox.scrollHeight + 2) + 'px';
}
taskBox.addEventListener('input', grow);
taskBox.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('#dock').requestSubmit();
  }
});
$('#dock').addEventListener('submit', e => {
  e.preventDefault();
  const text = taskBox.value.trim(),
    who = $('#assignee').value;
  if (!text) {
    taskBox.focus();
    return;
  }
  if (S.run) {
    toast('Team đang làm một việc. Hãy đợi việc này xong hoặc bấm Dừng.');
    return;
  }
  if (S.off) return;
  taskBox.value = '';
  grow();
  for (const id of STAFF) if (A[id].st === 'done' || A[id].st === 'error') setAgent(id, { st: 'idle', prog: null, note: '' });
  const task = newTask(text, who === 'Michael' ? null : who);
  S.history.unshift(task);
  renderOverview();
  if (!isClean()) showTask(task); // on the clean base the office and the HUD show the work; the result opens when it is ready
  advance(task);
});
$('#run-view').addEventListener('click', () => {
  if (S.run) showTask(S.run);
});
$('#run-stop').addEventListener('click', e => stopByClick(e, S.run));

export { grow, renderDock, samplingOff, taskBox, updateHint };
