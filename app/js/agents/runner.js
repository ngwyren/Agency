/* Running a task: plan, meeting, steps, review, approval, revisions; each person's state. */
import { grewFrom, grow } from './growth.js';
import { holdMeeting } from './meeting.js';
import { planPrompt, reviewPrompt, stepPrompt } from './prompts.js';
import { mine, renamed, save } from '../data/store.js';
import { say, toast } from '../lib/dom.js';
import { REDUCE, SAY_MAX, readMs, sleep, str, untilAbort } from '../lib/util.js';
import { A, S, Stage } from '../state.js';
import { STAFF, TEAM, WHO } from '../team/team.js';
import { renderCard } from '../ui/card.js';
import { samplingOff } from '../ui/dock.js';
import { renderBadges, renderOverview, renderTeamRow } from '../ui/overview.js';
import { buildTaskUI, pbody, renderAll, renderMeet, renderReport, renderStep, renderStepBody } from '../ui/panel.js';

const ERR = {
  not_granted: 'Bạn chưa cho phép app dùng Claude. Mở lại app và chọn cho phép để team làm việc.',
  sampling_disabled: 'Tài khoản này chưa dùng được Claude trong app.',
  not_declared: 'App chưa được cấp quyền gọi Claude.',
  capability_disabled: 'Chế độ xem này chưa gọi được Claude. Hãy mở app trong Claude.',
  capability_removed: 'Chế độ xem này chưa gọi được Claude. Hãy cập nhật app Claude.',
  rate_limited: 'Claude đang bận hoặc bạn đã chạm giới hạn sử dụng. Hãy thử lại sau ít phút.',
  session_expired: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại Claude rồi bấm Thử lại.',
  refused: 'Claude từ chối yêu cầu này. Hãy diễn đạt lại việc cần giao.',
  invalid_json: 'Michael trả về kế hoạch chưa đúng định dạng. Bấm Thử lại.',
  prompt_too_large: 'Nội dung quá dài. Hãy rút gọn kho kiến thức hoặc yêu cầu.',
  empty_completion: 'Claude không trả về nội dung. Hãy thử một yêu cầu ngắn hơn.',
  blocked: 'Kế hoạch có bước chưa chạy được. Bấm Thử lại.',
  upstream_error: 'Kết nối tới Claude bị gián đoạn. Bấm Thử lại.',
  unavailable: 'App chưa gọi được Claude ở chế độ xem này. Hãy mở app ngay trong Claude để giao việc.',
};
const OFF_CODES = new Set([
  'not_granted',
  'sampling_disabled',
  'not_declared',
  'capability_disabled',
  'capability_removed',
  'unavailable',
]);
const LIVE = new Set(['planning', 'meeting', 'working', 'reviewing']);
const PHASES = [
  ['planning', 'Nhận việc'],
  ['meeting', 'Họp'],
  ['working', 'Xử lý'],
  ['reviewing', 'Rà soát'],
  ['review', 'Chờ duyệt'],
];
const PILL = {
  planning: ['Michael đang lập kế hoạch', ''],
  meeting: ['Đang họp', ''],
  working: ['Đang xử lý', ''],
  reviewing: ['Michael đang rà soát', ''],
  review: ['Chờ bạn duyệt', 'warn'],
  approved: ['Đã duyệt', 'ok'],
  stopped: ['Đã dừng', 'mute'],
  error: ['Có lỗi', 'bad'],
};

function setAgent(id, patch) {
  Object.assign(A[id], patch);
  Stage.agent(id, A[id]);
  renderTeamRow(id);
  if (S.sel === id) renderCard();
}
const waitingCount = () => S.history.filter(t => t.status === 'review').length;
function newTask(text, direct) {
  return {
    id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    text,
    direct: direct || null,
    title: '',
    createdAt: Date.now(),
    status: 'planning',
    plan: null,
    met: false,
    said: 0,
    report: '',
    reportDone: false,
    prevStatus: null,
    oldReport: false,
    err: null,
    running: false,
    ctl: null,
    meetCtl: null, // stops the meeting alone ('Bỏ qua phần họp')
    ui: null,
    saveQ: Promise.resolve(),
    approvedAt: null,
  };
}
function directPlan(task, who) {
  return {
    understanding: '',
    questions: [],
    meeting: [],
    title: '',
    steps: [
      {
        id: 's1',
        agent: who,
        brief: task.text,
        deliverable: 'Kết quả cho yêu cầu của bạn',
        needs: [],
        status: 'pending',
        text: '',
        truncated: false,
        err: null,
        feedback: null,
        prev: null,
        ui: null,
      },
    ],
  };
}
function normPlan(p) {
  if (!p || typeof p !== 'object' || !Array.isArray(p.steps)) throw { code: 'invalid_json' };
  for (const r of p.steps) if (r && typeof r.agent === 'string') r.agent = renamed(r.agent.trim()); // a plan may still use an older name
  if (Array.isArray(p.meeting)) for (const m of p.meeting) if (m && typeof m.who === 'string') m.who = renamed(m.who.trim());
  const ids = new Set(),
    steps = [],
    count = {};
  for (const r of p.steps) {
    if (steps.length >= 5 || !r || !STAFF.includes(r.agent)) continue;
    count[r.agent] = (count[r.agent] || 0) + 1;
    if (count[r.agent] > 2) continue;
    let id = str(r.id, 12).replace(/[^\w-]/g, '') || 's' + (steps.length + 1);
    if (ids.has(id)) id = 's' + (steps.length + 1) + 'b';
    const needs = (Array.isArray(r.needs) ? r.needs : []).map(n => str(n, 12)).filter(n => ids.has(n));
    ids.add(id);
    steps.push({
      id,
      agent: r.agent,
      brief: str(r.brief, 700) || 'Làm phần việc của bạn cho yêu cầu này.',
      deliverable: str(r.deliverable, 90) || 'Kết quả',
      needs,
      status: 'pending',
      text: '',
      truncated: false,
      err: null,
      feedback: null,
      prev: null,
      ui: null,
    });
  }
  if (!steps.length) throw { code: 'invalid_json' };
  // Michael's opening; everyone else thinks and speaks for themselves once the meeting is on (meeting.js)
  const there = new Set(steps.map(s => s.agent));
  const meeting = (Array.isArray(p.meeting) ? p.meeting : [])
    .filter(m => m && m.who === 'Michael' && str(m.say, 9))
    .slice(0, 3)
    .map(m => ({ who: m.who, to: there.has(renamed(m.to)) ? renamed(m.to) : null, say: str(m.say, SAY_MAX) }));
  return {
    understanding: str(p.understanding, 600),
    steps,
    meeting,
    questions: (Array.isArray(p.questions) ? p.questions : [])
      .map(q => str(q, 260))
      .filter(Boolean)
      .slice(0, 3),
    title: str(p.title, 80),
  };
}
const tail = text => {
  const ls = text
    .split('\n')
    .map(l =>
      l
        .replace(/[#*`>|_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean);
  return (ls[ls.length - 1] || '').slice(-80);
};
/* What someone says when they hand in their work: the sentence it opens with, word for word (the prompts ask each piece to
   open with one). Headings and tables are not speech; only the marks of Markdown are left out. */
const opening = text => {
  const ls = String(text || '')
    .split('\n')
    .filter(l => !/^\s*(#|\||[-*_]{3,}\s*$|```)/.test(l))
    .map(l =>
      l
        .replace(/^\s*(?:>|[-*+]|\d+[.)])\s+/, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/\*\*|__|`/g, '')
        .trim(),
    )
    .filter(Boolean);
  // "Hi Michael," on a line of its own belongs to the next one
  const l = ls.length > 1 && ls[0].length < 30 && /[,!.:]$/.test(ls[0]) ? `${ls[0]} ${ls[1]}` : ls[0] || '';
  const end = /^.{30,}?[.!?…](?=\s|$)/.exec(l);
  return (end ? end[0] : l).slice(0, SAY_MAX);
};
// said aloud, if there is something to say
const sayOpening = (id, text) => {
  const words = opening(text);
  if (words) Stage.say(id, words, 'say', readMs(words));
  else Stage.say(id, null);
};
const stepOf = (task, id) => task.plan.steps.find(x => x.id === id);
const progressOf = len => Math.min(0.95, 1 - Math.exp(-len / 2600));

async function advance(task) {
  if (task.running || (S.run && S.run !== task)) return;
  // Claim the team before the first await, so a second submit, retry or double click cannot start a parallel run.
  task.running = true;
  task.err = null;
  task.ctl = new AbortController();
  S.run = task;
  task.claimedAt = performance.now();
  task.status = task.plan ? (task.met ? 'working' : 'meeting') : 'planning';
  const sig = task.ctl.signal;
  renderAll(task);
  if (task.plan) save(task); // a reload during the run keeps the revision request and the earlier version
  const sample = await untilAbort(S.ready, sig);
  if (sig.aborted || !sample) {
    // never started: leave the office as it is
    if (sig.aborted) {
      if (!undoRevision(task)) task.status = 'stopped';
    } else {
      task.status = 'error';
      task.err = ERR.unavailable;
      samplingOff(task.err);
    }
    task.running = false;
    if (S.run === task) S.run = null;
    if (A.You.st === 'wait' && !S.history.some(t => t.status === 'review')) setAgent('You', { st: 'idle', note: '' });
    Stage.inbox(waitingCount());
    renderAll(task);
    renderBadges();
    save(task);
    return;
  }
  Stage.busy = true;
  Stage.callHome();
  Stage.release();
  if (['deliver', 'done', 'walk'].includes(A.Michael.st)) setAgent('Michael', { st: 'idle', note: '' });
  if (A.You.st === 'wait' && !S.history.some(t => t !== task && t.status === 'review')) setAgent('You', { st: 'idle', note: '' });
  Stage.inbox(waitingCount());
  renderAll(task);
  try {
    if (!task.plan) {
      if (task.direct) {
        task.plan = directPlan(task, task.direct);
        task.met = true;
        task.title = task.text.slice(0, 60);
        await Stage.fly('You', task.direct, '#5b6478');
      } else {
        Stage.fly('You', 'Michael', '#5b6478');
        setAgent('Michael', { st: 'plan', note: 'Đọc yêu cầu và chia việc' });
        Stage.say('Michael', 'Đang đọc yêu cầu và chia việc', 'work');
        const raw = await sample.json(planPrompt(task), { signal: sig, cache: false });
        const plan = normPlan(raw);
        task.title = plan.title || task.text.slice(0, 60);
        delete plan.title;
        task.plan = plan;
        setAgent('Michael', { st: 'idle', note: '' });
        Stage.say('Michael', null);
        say(`Michael đã lập kế hoạch: ${task.plan.steps.length} phần việc.`);
      }
      buildTaskUI(task);
      renderAll(task);
      save(task);
    }
    if (!task.met) await meeting(task, sample);
    if (sig.aborted) throw { code: 'cancelled' };
    if (task.plan.steps.some(s => s.status !== 'done')) {
      task.status = 'working';
      renderAll(task);
      renderOverview();
    }
    await runSteps(task, sample);
    if (!task.direct && !task.reportDone) {
      // a report cut short by Stop or an error is written again, never handed in
      task.status = 'reviewing';
      task.report = '';
      task.oldReport = false;
      task.plan.steps.forEach(s => {
        if (s.ui) s.ui.det.open = false;
      });
      renderAll(task);
      if (S.shown === task && S.tab === 'work') pbody.scrollTo({ top: 0, behavior: REDUCE ? 'auto' : 'smooth' });
      setAgent('Michael', { st: 'review', note: 'Rà soát kết quả của cả team' });
      Stage.say('Michael', 'Đang rà soát kết quả của cả team', 'work');
      let last = 0;
      const res = await sample(reviewPrompt(task), {
        signal: sig,
        cache: false,
        onText: ({ text }) => {
          task.report = text;
          const n = performance.now();
          if (n - last > 300) {
            last = n;
            renderReport(task);
            Stage.screenText('Michael', text, task.title);
          }
        },
      });
      task.report = res.text;
      task.reportDone = true;
      renderReport(task);
      grow('Michael', 'step'); // reviewing is work too
      setAgent('Michael', { st: 'idle', note: '' });
      Stage.say('Michael', null);
    }
    task.status = 'review';
    task.prevStatus = null;
    task.oldReport = false;
    renderAll(task);
    save(task);
    renderOverview();
    say('Kết quả đã sẵn sàng để bạn duyệt.');
    deliverReport(task);
  } catch (e) {
    const code = (e && e.code) || 'upstream_error';
    if (code === 'cancelled') task.status = 'stopped';
    else {
      task.status = 'error';
      task.err = ERR[code] || ERR.upstream_error;
      if (OFF_CODES.has(code)) samplingOff(task.err);
    }
    for (const t of TEAM) {
      Stage.say(t.id, null);
      if (!['idle', 'done', 'error'].includes(A[t.id].st)) setAgent(t.id, { st: 'idle', prog: null, note: '' });
    }
    if (task.plan)
      task.plan.steps.forEach(s => {
        if (s.status === 'working') {
          s.status = 'pending';
          renderStep(task, s);
        }
      });
    Stage.tv(null);
    Stage.disperse(['Michael', ...STAFF]);
  } finally {
    task.running = false;
    if (S.run === task) S.run = null;
    Stage.busy = false;
    renderAll(task);
    renderOverview();
    renderBadges();
    save(task);
  }
}
async function deliverReport(task) {
  if (task.direct) await Stage.fly(task.direct, 'You', WHO[task.direct].hue);
  else {
    setAgent('Michael', { st: 'walk', note: 'Mang báo cáo tới bàn duyệt' });
    const arrived = await Stage.deliver();
    if (A.Michael.st === 'walk' && !S.run) {
      if (arrived && task.status === 'review') {
        setAgent('Michael', { st: 'deliver', note: 'Chờ bạn duyệt' });
        sayOpening('Michael', task.report);
      } else {
        setAgent('Michael', { st: 'idle', note: '' });
        Stage.release();
      }
    }
  }
  if (task.status === 'review') setAgent('You', { st: 'wait', note: task.title });
  Stage.inbox(waitingCount());
}
async function meeting(task, sample) {
  const sig = task.ctl.signal,
    who = ['Michael', ...new Set(task.plan.steps.map(s => s.agent))],
    lines = task.plan.meeting;
  task.meetCtl = new AbortController();
  const now = task.meetCtl.signal,
    stop = () => task.meetCtl.abort();
  sig.addEventListener('abort', stop, { once: true });
  // a meeting stopped halfway is held again from Michael's opening
  const other = lines.findIndex(l => l.who !== 'Michael');
  if (other >= 0) lines.length = other;
  task.said = 0;
  task.status = 'meeting';
  renderAll(task);
  // the room's screen: this meeting, as it is at this moment
  let since = null,
    thinking = [];
  const screen = () =>
    Stage.tv({ title: task.title || task.text, since, who, thinking, lines: task.plan.meeting.slice(0, task.said) });
  screen();
  who.forEach(id => setAgent(id, { st: 'walk', note: 'Đi họp' }));
  await untilAbort(Stage.gather(who), now);
  if (!now.aborted) {
    who.forEach(id => {
      if (A[id].st === 'walk') setAgent(id, { st: 'meet', note: 'Họp khởi động' });
    });
    since = Date.now();
    await holdMeeting({
      task,
      sample,
      signal: now,
      say: async line => {
        const ms = readMs(line.say);
        Stage.say(line.who, line.say, 'say', ms, line.to);
        task.said = lines.length;
        renderMeet(task);
        screen();
        await sleep(ms + 220, now);
      },
      thinks: ids => {
        thinking = ids;
        screen();
      },
    });
  }
  sig.removeEventListener('abort', stop);
  who.forEach(id => Stage.say(id, null));
  Stage.tv(null);
  if (sig.aborted) return; // stopped: advance() sends everyone back, the meeting is not marked as held
  lines.length = task.said; // skipped: only what was said counts
  task.met = true;
  renderMeet(task);
  save(task);
  who.forEach(id => {
    if (A[id].st === 'meet') setAgent(id, { st: 'walk', note: 'Về bàn' });
  });
  await Stage.disperse(who);
  who.forEach(id => {
    if (A[id].st === 'walk') setAgent(id, { st: 'idle', note: '' });
  });
}
async function runSteps(task, sample) {
  const steps = task.plan.steps,
    sig = task.ctl.signal,
    running = new Map();
  for (;;) {
    if (sig.aborted) {
      await Promise.allSettled(running.values());
      throw { code: 'cancelled' };
    }
    const busy = new Set([...running.keys()].map(s => s.agent));
    for (const s of steps) {
      if (running.size >= 2) break;
      if (s.status === 'done' || running.has(s) || busy.has(s.agent)) continue;
      if (
        !s.needs.every(id => {
          const d = stepOf(task, id);
          return d && d.status === 'done';
        })
      )
        continue;
      running.set(
        s,
        doStep(task, s, sample).then(
          () => ({ s }),
          e => ({ s, e }),
        ),
      );
      busy.add(s.agent);
    }
    if (!running.size) break;
    const r = await Promise.race(running.values());
    running.delete(r.s);
    if (r.e) {
      await Promise.allSettled(running.values());
      throw r.e;
    }
  }
  if (!steps.every(s => s.status === 'done')) throw { code: 'blocked' };
}
async function doStep(task, s, sample) {
  const sig = task.ctl.signal;
  s.status = 'working';
  s.err = null;
  if (!s.feedback) s.text = '';
  renderStep(task, s, true);
  for (const id of s.needs) {
    const d = stepOf(task, id);
    if (d && d.agent !== s.agent) Stage.handoff(d.agent, s.agent, WHO[d.agent].hue);
  }
  setAgent(s.agent, { st: 'work', prog: 0, note: s.deliverable, tail: '' });
  Stage.say(s.agent, s.feedback ? 'Đang sửa theo góp ý của bạn' : 'Đang đọc việc được giao', 'work');
  Stage.screenText(s.agent, '', s.deliverable); // the page is open, and still empty
  let last = 0;
  try {
    const res = await sample(stepPrompt(task, s), {
      signal: sig,
      cache: false,
      onText: ({ text }) => {
        s.text = text;
        const n = performance.now();
        if (n - last > 260) {
          last = n;
          renderStepBody(s);
          setAgent(s.agent, { st: 'work', prog: progressOf(text.length), note: s.deliverable, tail: tail(text) });
          Stage.say(s.agent, tail(text), 'work');
          Stage.screenText(s.agent, text, s.deliverable);
        }
      },
    });
    s.text = res.text;
    s.truncated = !!res.truncated;
    s.status = 'done';
    s.feedback = null;
    s.prev = null;
    grow(s.agent, 'step'); // experience (agents/growth.js)
    setAgent(s.agent, { st: 'done', prog: 1, note: s.deliverable, tail: '' });
    sayOpening(s.agent, s.text);
    renderStep(task, s);
    save(task);
    renderOverview();
    if (!task.direct) Stage.handoff(s.agent, 'Michael', WHO[s.agent].hue);
  } catch (e) {
    const cancelled = e && e.code === 'cancelled';
    if (s.feedback)
      s.text = s.prev || ''; // an unfinished revision keeps the version it was meant to replace
    else if (e && e.text) s.text = e.text;
    s.status = cancelled ? 'pending' : 'error';
    s.err = cancelled ? null : ERR[e && e.code] || ERR.upstream_error;
    setAgent(s.agent, { st: cancelled ? 'idle' : 'error', prog: null, note: cancelled ? '' : s.deliverable, tail: '' });
    Stage.say(s.agent, null);
    renderStep(task, s);
    throw e;
  }
}
function stopTask(task) {
  if (task && task.ctl) task.ctl.abort();
}
// the second click of a double click on 'Giao việc' or 'Tiếp tục' lands on 'Dừng': ignore it
function stopByClick(e, task) {
  if (!task || (e && e.detail > 1) || performance.now() - (task.claimedAt || 0) < 450) return;
  stopTask(task);
}
// drop the revision requests that never ran and give back the earlier versions; true when the task is back as it was
function undoRevision(task) {
  if (!task.plan || !task.prevStatus) return false;
  const steps = task.plan.steps;
  if (steps.some(s => s.status !== 'done' && !s.feedback)) return false;
  steps.forEach(s => {
    if (s.feedback && s.status !== 'done') {
      s.text = s.prev || s.text;
      s.status = 'done';
      s.feedback = s.prev = s.err = null;
      renderStep(task, s);
    }
  });
  if (task.oldReport && task.report) {
    task.status = task.prevStatus;
    task.reportDone = true;
    task.prevStatus = null;
    task.oldReport = false;
    task.err = null;
    return true;
  }
  return false;
}
// a revision that failed or was stopped: keep the earlier version instead
function keepOld(task, s) {
  if (S.run || task.running) {
    toast('Team đang làm một việc khác. Hãy đợi việc đó xong.');
    return;
  }
  s.text = s.prev || s.text;
  s.status = 'done';
  s.feedback = s.prev = s.err = null;
  if (task.plan.steps.every(x => x.status === 'done') && undoRevision(task)) {
    renderAll(task);
    save(task);
    renderOverview();
    renderBadges();
    if (task.status === 'review') {
      setAgent('You', { st: 'wait', note: task.title });
      Stage.inbox(waitingCount());
    }
    return;
  }
  renderStep(task, s);
  save(task);
  if (!S.off) advance(task);
}
function approve(task) {
  task.status = 'approved';
  task.approvedAt = Date.now();
  const waiting = waitingCount();
  if (!waiting) {
    setAgent('You', { st: 'idle', note: '' });
    Stage.release();
    if (A.Michael.st === 'deliver') setAgent('Michael', { st: 'done', note: '' });
  }
  Stage.inbox(waiting);
  const ids = task.plan ? [...new Set(task.plan.steps.map(s => s.agent))] : [];
  ids.forEach(id => {
    if (A[id].st === 'idle' || A[id].st === 'done') setAgent(id, { st: 'done', prog: null });
  });
  Stage.cheer([...ids, 'Michael', 'You']);
  setTimeout(
    () =>
      [...ids, 'Michael'].forEach(id => {
        if (A[id].st === 'done' && !S.run) setAgent(id, { st: 'idle', prog: null, note: '' });
      }),
    3500,
  );
  renderAll(task);
  save(task);
  renderOverview();
  renderBadges();
  grewFrom(task); // experience for everyone on it, and the lessons they draw (agents/growth.js)
}
function revise(task, s, feedback) {
  if (S.run || task.running) return;
  // keep Michael's report and the task's state until the revised part is really written
  if (!task.prevStatus && (task.status === 'review' || task.status === 'approved')) {
    task.prevStatus = task.status;
    task.oldReport = !!task.reportDone;
  }
  s.feedback = feedback;
  s.fbs = [...(s.fbs || []), feedback].slice(-3); // what was asked for, to learn from once approved
  s.prev = s.text;
  grow(s.agent, 'revised');
  s.status = 'pending';
  s.err = null;
  task.reportDone = false;
  Stage.fly('You', s.agent, '#5b6478');
  advance(task);
}
async function learn(id, text) {
  const line = '- ' + text.replace(/\s+/g, ' ').trim().slice(0, 400);
  S.notes[id] = ((S.notes[id] || '').trim() + '\n' + line).trim().slice(-6000);
  if (S.db && S.uid && S.notesRead) {
    try {
      await mine()
        .doc('notes')
        .set({ ...S.notes, updatedAt: Date.now() });
    } catch (_) {}
  }
}

export { ERR, LIVE, PHASES, PILL, advance, approve, keepOld, learn, newTask, revise, setAgent, stopByClick, waitingCount };
