/* The work panel: tabs, task list and task detail (plan, meeting, steps, report), team and knowledge tabs. */
import { forget } from '../agents/growth.js';
import { ERR, LIVE, PILL, advance, approve, keepOld, learn, revise, stopByClick } from '../agents/runner.js';
import { mine } from '../data/store.js';
import { $, app, h, icon, put, toast } from '../lib/dom.js';
import { REDUCE, when } from '../lib/util.js';
import { A, S, Stage } from '../state.js';
import { TITLES, freshGrowth, levelOf, toNext } from '../team/growth.js';
import { BRAIN_FIELDS } from '../team/knowledge.js';
import { ST, TEAM, WHO } from '../team/team.js';
import { assignTo, renderCard, selectAgent } from './card.js';
import { layoutChrome } from './chrome.js';
import { renderDock } from './dock.js';
import { md } from './markdown.js';
import { avatar, doneCount, renderOverview } from './overview.js';

const pbody = $('#p-body');
function openTab(tab) {
  S.tab = tab;
  document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  renderPanel();
}
function renderPanel() {
  const open = S.tab !== 'office';
  $('#panel').classList.toggle('open', open);
  app.classList.toggle('panel-open', open);
  $('#p-back').hidden = !(S.tab === 'work' && S.view === 'detail');
  if (S.tab === 'work') {
    if (S.view === 'detail' && S.shown) showTaskInPanel(S.shown);
    else renderHistory();
  } else if (S.tab === 'team') renderTeamPanel();
  else if (S.tab === 'brain') renderBrainPanel();
  layoutChrome();
}
function setHead(title, pill, cls) {
  $('#p-title').textContent = title;
  const p = $('#p-pill');
  p.textContent = pill || '';
  p.className = 'pill ' + (cls || '');
}
function showTask(task) {
  S.shown = task;
  S.view = 'detail';
  if (!task.ui) buildTaskUI(task);
  if (S.tab !== 'work') openTab('work');
  else renderPanel();
}
function showTaskInPanel(task) {
  if (!task.ui) buildTaskUI(task);
  pbody.replaceChildren(task.ui.root);
  renderAll(task);
}
function buildTaskUI(task) {
  const old = task.ui && task.ui.root;
  const ui = (task.ui = {});
  ui.plan = h('section', { class: 't-sec' });
  ui.meet = h('section', { class: 't-sec' });
  ui.report = h('section', { class: 't-sec' });
  ui.foot = h('div', { class: 't-foot' });
  ui.root = h('div', { class: 't' }, h('p', { class: 't-req', text: task.text }), ui.report, ui.plan, ui.meet, ui.foot);
  if (old && old.isConnected) old.replaceWith(ui.root);
  if (task.plan)
    task.plan.steps.forEach(s => {
      s.ui = null;
    });
  renderPlan(task);
}
function renderAll(task) {
  if (!task.ui) buildTaskUI(task);
  renderPlan(task, true);
  renderMeet(task);
  renderReport(task);
  renderFoot(task);
  renderDock();
  renderOverview();
  if (S.shown === task && S.tab === 'work' && S.view === 'detail') {
    const [label, cls] = PILL[task.status] || ['', ''];
    setHead(task.title || 'Việc mới', label, cls);
  }
  if (S.sel) renderCard();
}
function renderPlan(task, light) {
  const el = task.ui.plan;
  if (!task.plan) {
    el.replaceChildren(
      h('h3', { text: 'Kế hoạch của Michael' }),
      task.status === 'error' || task.status === 'stopped'
        ? h('p', { text: 'Chưa có kế hoạch.' })
        : h('p', { class: 'dots', text: 'Michael đang đọc yêu cầu và chia việc' }),
    );
    return;
  }
  if (light && task.plan.steps.every(s => s.ui)) {
    task.plan.steps.forEach(s => renderStep(task, s));
    return;
  }
  const p = task.plan;
  put(
    el,
    h('h3', { text: task.direct ? `Giao thẳng cho ${task.direct}` : 'Kế hoạch của Michael' }),
    p.understanding ? h('p', { text: p.understanding }) : null,
    p.questions.length
      ? h(
          'div',
          { class: 'callout' },
          h('b', { text: 'Michael cần bạn bổ sung' }),
          h(
            'ul',
            null,
            p.questions.map(q => h('li', { text: q })),
          ),
          h('span', { text: 'Bạn có thể thêm vào Kho kiến thức rồi yêu cầu sửa từng phần.' }),
        )
      : null,
  );
  for (const s of p.steps) {
    const u = (s.ui = {});
    u.pill = h('span', { class: 'pill mute' });
    u.body = h('div');
    u.note = h('div');
    u.act = h('div', { class: 'st-act' });
    u.fb = h('div');
    u.det = h(
      'details',
      { class: 'st' },
      h(
        'summary',
        null,
        avatar(s.agent),
        h('span', { class: 'st-who' }, h('b', { text: s.agent }), h('span', { text: s.deliverable })),
        u.pill,
      ),
      h(
        'div',
        { class: 'st-body' },
        task.direct ? null : h('p', { class: 'st-brief', text: s.brief }),
        u.note,
        u.body,
        u.act,
        u.fb,
      ),
    );
    el.append(u.det);
    renderStep(task, s);
  }
}
const STEP_PILL = { pending: ['Chờ', 'mute'], working: ['Đang làm', ''], done: ['Xong', 'ok'], error: ['Lỗi', 'bad'] };
const FB_MAX = 8000; // one limit for the feedback box, the saved record and loading it back
function renderStepBody(s) {
  if (s.ui) s.ui.body.replaceChildren(s.text ? md(s.text) : '');
}
function renderStep(task, s, focus) {
  const u = s.ui;
  if (!u) return;
  const [label, cls] = STEP_PILL[s.status];
  u.pill.textContent = label;
  u.pill.className = 'pill ' + cls;
  if (focus) {
    u.det.open = true;
    if (S.shown === task && S.tab === 'work') u.det.scrollIntoView({ block: 'nearest', behavior: REDUCE ? 'auto' : 'smooth' });
  }
  renderStepBody(s);
  put(
    u.note,
    s.status === 'error' ? h('div', { class: 'callout bad', text: s.err || ERR.upstream_error }) : null,
    s.feedback && s.status !== 'done'
      ? h('div', {
          class: 'callout',
          text:
            (s.status === 'working'
              ? `${s.agent} đang sửa theo góp ý của bạn: `
              : 'Bên dưới là bản trước khi sửa. Góp ý của bạn: ') + `“${s.feedback}”`,
        })
      : null,
    s.status === 'done' && s.truncated
      ? h('div', { class: 'callout', text: 'Phần này bị cắt vì quá dài. Hãy yêu cầu sửa và chia nhỏ việc.' })
      : null,
  );
  const halted = !task.running && ['review', 'approved', 'stopped', 'error'].includes(task.status);
  const pendingFix = !!s.feedback && s.status !== 'done' && halted && (task.status === 'stopped' || task.status === 'error');
  const canRevise = (s.status === 'done' || pendingFix) && halted;
  u.act.replaceChildren();
  if (!(canRevise && u.fb.firstChild)) u.fb.replaceChildren();
  if (s.status !== 'done' && !pendingFix) return;
  if (s.text) u.act.append(copyBtn(() => s.text, 'Sao chép'));
  if (!canRevise) return;
  if (pendingFix)
    u.act.append(h('button', { class: 'btn sm', type: 'button', text: 'Giữ bản cũ', onclick: () => keepOld(task, s) }));
  u.act.append(
    h('button', {
      class: 'btn sm',
      type: 'button',
      text: pendingFix ? 'Sửa góp ý' : 'Yêu cầu sửa',
      onclick: () => {
        if (u.fb.firstChild) {
          u.fb.replaceChildren();
          return;
        }
        const ta = h('textarea', {
          id: 'fb-' + task.id + '-' + s.id,
          'aria-label': 'Góp ý cho ' + s.agent,
          placeholder: `Bạn muốn ${s.agent} sửa gì?`,
          maxlength: FB_MAX,
        });
        if (pendingFix) ta.value = s.feedback;
        const keep = h('input', { type: 'checkbox', id: 'keep-' + task.id + '-' + s.id, checked: true });
        u.fb.append(
          h(
            'div',
            { class: 'fb' },
            ta,
            h('label', { class: 'keep', for: keep.id }, keep, `Ghi nhớ góp ý này cho các việc sau của ${s.agent}`),
            h(
              'div',
              { class: 'st-act', style: 'margin-top:0' },
              h('button', {
                class: 'btn sm pri',
                type: 'button',
                text: `Gửi cho ${s.agent}`,
                disabled: !!S.off,
                onclick: () => {
                  const v = ta.value.trim();
                  if (!v) {
                    ta.focus();
                    return;
                  }
                  if (S.run) {
                    toast('Team đang làm một việc khác. Hãy đợi việc đó xong.');
                    return;
                  }
                  if (keep.checked) {
                    learn(s.agent, v);
                    toast(`${s.agent} sẽ nhớ góp ý này cho các việc sau.`);
                  }
                  revise(task, s, v);
                },
              }),
            ),
          ),
        );
        ta.focus();
      },
    }),
  );
}
function renderMeet(task) {
  const el = task.ui.meet,
    p = task.plan;
  if (!p || !task.said || task.direct) {
    el.replaceChildren();
    return;
  }
  el.replaceChildren(
    h('h3', { text: 'Biên bản họp' }),
    h(
      'ul',
      { class: 'meet' },
      p.meeting
        .slice(0, task.said)
        .map(m => h('li', null, avatar(m.who), h('span', null, h('b', { text: m.who + ': ' }), m.say))),
    ),
  );
}
function renderReport(task) {
  const el = task.ui.report;
  if (!task.report) {
    el.replaceChildren();
    return;
  }
  const partial = !task.reportDone && task.status !== 'reviewing';
  const note = task.oldReport
    ? 'Báo cáo này viết trước khi bạn yêu cầu sửa. Khi phần sửa xong, Michael sẽ viết lại.'
    : 'Michael chưa viết xong báo cáo này. Khi team làm tiếp, Michael sẽ viết lại từ đầu.';
  put(el, h('h3', { text: 'Báo cáo của Michael' }), partial ? h('div', { class: 'callout', text: note }) : null, md(task.report));
}
function allText(task) {
  const parts = [`# ${task.title || 'Việc'}`, `Yêu cầu: ${task.text}`];
  if (task.report)
    parts.push(
      task.reportDone
        ? '## Báo cáo của Michael'
        : task.oldReport
          ? '## Báo cáo của Michael (trước khi sửa)'
          : '## Báo cáo của Michael (chưa viết xong)',
      task.report,
    );
  if (task.plan)
    for (const s of task.plan.steps)
      if (s.text)
        parts.push(
          `---\n## ${s.agent}: ${s.deliverable}${s.feedback && s.status !== 'done' ? ' (bản trước khi sửa)' : ''}`,
          s.text,
        );
  return parts.join('\n\n');
}
function copyBtn(get, label) {
  const b = h('button', { class: 'btn sm', type: 'button', text: label });
  b.addEventListener('click', async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(get());
      ok = true;
    } catch (_) {}
    b.textContent = ok ? 'Đã sao chép' : 'Không sao chép được';
    setTimeout(() => {
      b.textContent = label;
    }, 1800);
  });
  return b;
}
function renderFoot(task) {
  const el = task.ui.foot,
    st = task.status,
    row = h('div', { class: 'row2' });
  el.replaceChildren();
  if (LIVE.has(st) && task.running) {
    if (st === 'meeting')
      row.append(
        h('button', {
          class: 'btn sm',
          type: 'button',
          text: 'Bỏ qua phần họp',
          onclick: () => {
            task.skip = true;
          },
        }),
      );
    row.append(h('button', { class: 'btn sm', type: 'button', text: 'Dừng', onclick: e => stopByClick(e, task) }));
    el.append(row);
  } else if (st === 'review') {
    row.append(
      h('button', { class: 'btn pri', type: 'button', text: 'Duyệt kết quả', onclick: () => approve(task) }),
      copyBtn(() => allText(task), 'Sao chép tất cả'),
    );
    el.append(
      h('small', { text: 'Chưa có gì được gửi ra ngoài. Email, báo giá và chứng từ đều là bản nháp để bạn tự gửi.' }),
      row,
    );
  } else if (st === 'approved') {
    row.append(copyBtn(() => allText(task), 'Sao chép tất cả'));
    el.append(
      h('small', { text: 'Bạn đã duyệt lúc ' + when(task.approvedAt) + '. Việc gửi email hay báo giá vẫn do bạn thực hiện.' }),
      row,
    );
  } else if (st === 'stopped' || st === 'error') {
    if (task.err) el.append(h('div', { class: 'callout bad', text: task.err }));
    if (!S.off)
      row.append(
        h('button', {
          class: 'btn pri sm',
          type: 'button',
          text: st === 'error' ? 'Thử lại' : 'Tiếp tục',
          onclick: () => {
            if (S.run && S.run !== task) {
              toast('Team đang làm một việc khác. Hãy đợi việc đó xong.');
              return;
            }
            advance(task);
          },
        }),
      );
    if (task.plan && task.plan.steps.some(s => s.text)) row.append(copyBtn(() => allText(task), 'Sao chép phần đã có'));
    el.append(row);
  }
}
function renderHistory() {
  setHead('Công việc', S.history.length ? `${S.history.length} việc` : '', 'mute');
  const list = h('ul', { class: 'hist' });
  for (const t of S.history) {
    const [label, cls] = PILL[t.status] || ['', 'mute'];
    const faces = h(
      'span',
      { class: 'faces' },
      (t.plan ? [...new Set(t.plan.steps.map(s => s.agent))] : []).slice(0, 4).map(id => avatar(id)),
    );
    list.append(
      h(
        'li',
        null,
        h(
          'button',
          { type: 'button', onclick: () => showTask(t) },
          h(
            'span',
            { class: 'h-t' },
            h('b', { text: t.title || t.text }),
            h('span', { text: t.direct ? `Giao thẳng cho ${t.direct}, ${when(t.createdAt)}` : when(t.createdAt) }),
          ),
          faces,
          h('span', { class: 'pill ' + cls, text: label }),
        ),
      ),
    );
  }
  pbody.replaceChildren(
    S.history.length
      ? list
      : h('p', {
          class: 'lead',
          text:
            S.histRead || !S.db
              ? 'Chưa có việc nào. Gõ việc cần làm ở thanh bên dưới, hoặc chọn một gợi ý.'
              : 'Đang đọc lịch sử…',
        }),
    h(
      'div',
      { class: 'st-act', style: 'margin-top:14px' },
      h('button', {
        class: 'btn',
        type: 'button',
        text: 'Giao việc mới',
        onclick: () => {
          openTab('office');
          $('#task').focus();
        },
      }),
    ),
  );
}
// a person's level, how far to the next, and the lessons they drew themselves (agents/growth.js), each one deletable
function growthBlock(id) {
  const g = S.growth[id] || freshGrowth(),
    lv = levelOf(g.xp),
    pct = Math.round(toNext(g.xp) * 100),
    list = h('ul', { class: 'lessons', 'aria-label': `Kinh nghiệm của ${id}` }),
    hint = h('small');
  const draw = () => {
    const ls = (S.growth[id] && S.growth[id].lessons) || [];
    list.replaceChildren(
      ...ls
        .slice()
        .reverse()
        .map(l =>
          h(
            'li',
            null,
            h('span', { text: l.t }),
            h(
              'button',
              {
                class: 'ib flat',
                type: 'button',
                title: 'Xoá kinh nghiệm này',
                'aria-label': 'Xoá kinh nghiệm này',
                onclick: () => {
                  forget(id, l.at);
                  draw();
                },
              },
              icon('x'),
            ),
          ),
        ),
    );
    list.hidden = !ls.length;
    hint.textContent = ls.length
      ? `${id} tự rút ra sau các việc bạn đã duyệt và dùng cho các việc sau. Thấy không đúng thì bấm × để xoá.`
      : `Mỗi lần bạn duyệt một việc có phần của ${id}, ${id} sẽ tự rút một kinh nghiệm cho lần sau.`;
  };
  draw();
  return h(
    'div',
    { class: 'grow', style: `--c:${WHO[id].hue}` },
    h(
      'div',
      { class: 'grow-h' },
      h('b', { text: `Cấp ${lv + 1} · ${TITLES[lv]}` }),
      h('span', { text: `${g.xp} điểm kinh nghiệm · ${g.approved} phần được duyệt` }),
    ),
    h(
      'span',
      {
        class: 'bar',
        role: 'meter',
        'aria-label': 'Kinh nghiệm tới cấp sau',
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-valuenow': String(pct),
      },
      h('i', { style: `width:${pct}%` }),
    ),
    hint,
    list,
  );
}
function renderTeamPanel() {
  setHead('Đội ngũ', '7 người', 'mute');
  const can = S.db && S.uid,
    dn = doneCount();
  const cards = TEAM.map(t => {
    const ta = h('textarea', {
      id: 'note-' + t.id,
      placeholder:
        t.id === 'Niko'
          ? 'Ví dụ: luôn ký tên tôi cuối email, giọng thân thiện hơn'
          : t.id === 'Franklin'
            ? 'Ví dụ: báo giá mặc định theo FOB Busan'
            : 'Ví dụ: ưu tiên thị trường GCC, trả lời thật ngắn',
    });
    ta.value = S.notes[t.id] || '';
    const msg = h('span', { class: 'msg', text: can ? '' : 'Chưa kết nối nơi lưu: chỉ giữ đến khi đóng app.' });
    const saveB = h('button', {
      class: 'btn sm pri',
      type: 'button',
      text: 'Lưu hướng dẫn',
      onclick: async () => {
        S.notes[t.id] = ta.value.slice(0, 6000);
        if (can && S.notesRead) {
          saveB.disabled = true;
          msg.textContent = 'Đang lưu…';
          try {
            await mine()
              .doc('notes')
              .set({ ...S.notes, updatedAt: Date.now() });
            msg.textContent = `Đã lưu. ${t.id} làm theo từ việc tiếp theo.`;
          } catch (_) {
            msg.textContent = 'Chưa lưu được, vẫn dùng cho lần mở này.';
          }
          saveB.disabled = false;
        } else
          msg.textContent = can
            ? 'Chưa đọc xong bản đã lưu nên chưa ghi đè. Vẫn dùng cho lần mở này.'
            : 'Đã áp dụng cho lần mở này.';
      },
    });
    return h(
      'div',
      { class: 'acard' },
      h(
        'div',
        { class: 'acard-h' },
        avatar(t.id),
        h('div', { class: 'who' }, h('b', { text: t.id }), h('span', { text: `${t.vi} (${t.role})` })),
        h('span', { class: 'chip', 'data-st': A[t.id].st, text: ST[A[t.id].st] }),
      ),
      h('p', { text: t.does + (t.id !== 'Michael' ? ` Đã nộp ${dn[t.id] || 0} kết quả.` : '') }),
      t.persona ? h('p', { class: 'persona', text: `Tính cách: ${t.persona} Bàn làm việc: ${t.desk}` }) : null,
      growthBlock(t.id),
      h(
        'div',
        { class: 'field' },
        h('label', { for: 'note-' + t.id, text: `Huấn luyện ${t.id}` }),
        ta,
        h('small', { text: `${t.id} đọc phần này mỗi lần nhận việc. Góp ý khi bạn yêu cầu sửa cũng được ghi vào đây.` }),
      ),
      h(
        'div',
        { class: 'row2' },
        saveB,
        h('button', {
          class: 'btn sm',
          type: 'button',
          text: t.id === 'Michael' ? 'Giao việc cho cả team' : `Giao việc riêng`,
          onclick: () => assignTo(t.id),
        }),
        h('button', {
          class: 'btn sm',
          type: 'button',
          text: 'Xem trong văn phòng',
          onclick: () => {
            openTab('office');
            selectAgent(t.id);
            Stage.focus(t.id);
          },
        }),
        msg,
      ),
    );
  });
  pbody.replaceChildren(
    h('p', {
      class: 'lead',
      text: 'Mỗi nhân viên là một vai do Claude đảm nhận. Phần huấn luyện giúp bạn chỉnh cách từng người làm việc.',
    }),
    h('div', { class: 'stack' }, cards),
  );
}
function renderBrainPanel() {
  setHead('Kho kiến thức', S.brainRead ? 'Đã lưu riêng' : '', 'mute');
  const fields = BRAIN_FIELDS.map(([k, label, help]) => {
    const ta = h('textarea', { id: 'brain-' + k, placeholder: help || null });
    ta.value = S.brain[k] || '';
    return [
      k,
      ta,
      h('div', { class: 'field' }, h('label', { for: 'brain-' + k, text: label }), ta, help ? h('small', { text: help }) : null),
    ];
  });
  const can = S.db && S.uid;
  const msg = h('span', {
    class: 'msg',
    text: !can
      ? 'Chưa kết nối được nơi lưu. Thay đổi chỉ giữ đến khi bạn đóng app.'
      : !S.brainRead
        ? 'Đang đọc bản đã lưu…'
        : 'Chỉ mình bạn thấy nội dung này.',
  });
  const saveB = h('button', {
    class: 'btn pri',
    type: 'button',
    text: 'Lưu kho kiến thức',
    onclick: async () => {
      for (const [k, ta] of fields) S.brain[k] = ta.value.slice(0, 40000);
      if (can && S.brainRead) {
        saveB.disabled = true;
        msg.textContent = 'Đang lưu…';
        try {
          await mine()
            .doc('brain')
            .set({ ...S.brain, updatedAt: Date.now() });
          msg.textContent = 'Đã lưu.';
        } catch (_) {
          msg.textContent = 'Chưa lưu được. Nội dung vẫn dùng cho lần mở này.';
        }
        saveB.disabled = false;
      } else
        msg.textContent = can
          ? 'Chưa đọc xong bản đã lưu nên chưa ghi đè. Nội dung vẫn dùng cho lần mở này.'
          : 'Đã áp dụng cho lần mở này.';
    },
  });
  pbody.replaceChildren(
    h('p', {
      class: 'lead',
      text: 'Cả team chỉ dùng dữ liệu ở đây và trong yêu cầu của bạn. Chỗ nào trống, nhân viên ghi [CẦN XÁC MINH] thay vì tự điền.',
    }),
    h(
      'div',
      { class: 'stack' },
      fields.map(f => f[2]),
    ),
    h('div', { class: 'st-act', style: 'margin-top:12px;align-items:center' }, saveB, msg),
  );
}
$('#p-back').append(icon('back'));
$('#p-close').append(icon('x'));
$('#p-back').addEventListener('click', () => {
  S.view = 'list';
  renderPanel();
});
$('#p-close').addEventListener('click', () => openTab('office'));
document.querySelectorAll('.tab').forEach(b =>
  b.addEventListener('click', () => {
    if (b.dataset.tab === 'work' && S.tab !== 'work' && !S.run) S.view = 'list';
    openTab(b.dataset.tab);
  }),
);
$('.tabs').addEventListener('keydown', e => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const tabs = [...document.querySelectorAll('.tab')],
    i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
  n.focus();
  n.click();
  e.preventDefault();
});

export {
  FB_MAX,
  buildTaskUI,
  openTab,
  pbody,
  renderAll,
  renderHistory,
  renderMeet,
  renderPanel,
  renderReport,
  renderStep,
  renderStepBody,
  showTask,
};
