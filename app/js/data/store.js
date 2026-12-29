/* Saving, private to each person (window.claude db): tasks, knowledge, notes, the team's experience; loading them back. */
import { listenChat } from './chat.js';
import { LIVE, PILL, newTask, setAgent } from '../agents/runner.js';
import { isClean, toast } from '../lib/dom.js';
import { SAY_MAX, str } from '../lib/util.js';
import { S, Stage } from '../state.js';
import { LESSONS_MAX, cleanGrowth } from '../team/growth.js';
import { BRAIN_FIELDS } from '../team/knowledge.js';
import { STAFF, TEAM, WHO } from '../team/team.js';
import { renderOverview } from '../ui/overview.js';
import { FB_MAX, renderHistory, renderPanel } from '../ui/panel.js';

const mine = () => S.db.collection('data/users/' + S.uid);
const tasksCol = () => S.db.doc('data/users/' + S.uid + '/store').collection('tasks');
function pack(task, cap) {
  const cut = (t, n) => (t || '').slice(0, n);
  return {
    id: task.id,
    text: cut(task.text, 6000),
    title: cut(task.title, 120),
    direct: task.direct || null,
    createdAt: task.createdAt,
    updatedAt: Date.now(),
    status: task.status,
    met: !!task.met,
    report: cut(task.report, 16000),
    reportDone: !!task.reportDone,
    approvedAt: task.approvedAt || null,
    err: task.status === 'error' || task.status === 'stopped' ? cut(task.err, 400) || null : null,
    prevStatus: task.prevStatus || null,
    oldReport: !!task.oldReport,
    plan: task.plan
      ? {
          understanding: task.plan.understanding,
          questions: task.plan.questions,
          meeting: task.plan.meeting,
          steps: task.plan.steps.map(s => {
            const done = s.status === 'done',
              redo = !done && !!s.feedback; // a revision not finished yet keeps the earlier version and the feedback
            return {
              id: s.id,
              agent: s.agent,
              brief: s.brief,
              deliverable: s.deliverable,
              needs: s.needs,
              status: done ? 'done' : s.status === 'error' ? 'error' : 'pending',
              text: done ? cut(s.text, cap) : redo ? cut(s.prev, cap) : '',
              truncated: !!s.truncated,
              feedback: redo ? cut(s.feedback, FB_MAX) : null,
              fbs: (s.fbs || []).slice(-3).map(x => cut(x, 300)), // the changes asked for, for the lessons (agents/growth.js)
              err: done ? null : cut(s.err, 400) || null,
            };
          }),
        }
      : null,
  };
}
// experience earned before the saved record arrived (a task finished in the first seconds) is added to it, not lost
function mergeGrowth(saved, now) {
  if (!now) return saved;
  for (const k of ['xp', 'steps', 'approved', 'revised']) saved[k] += now[k] || 0;
  saved.lessons = [...saved.lessons, ...(now.lessons || [])].slice(-LESSONS_MAX);
  return saved;
}
// the team's experience, one record for all (small: a dozen short lessons each); only once the saved one was read
let growthQ = Promise.resolve();
function saveGrowth() {
  if (!S.db || !S.uid || !S.growthRead) return;
  growthQ = growthQ
    .then(() =>
      mine()
        .doc('growth')
        .set({ ...JSON.parse(JSON.stringify(S.growth)), updatedAt: Date.now() }),
    )
    .catch(() => {});
}
function save(task) {
  if (!S.db || !S.uid) return;
  task.saveQ = task.saveQ
    .then(async () => {
      let data = pack(task, 40000);
      for (const cap of [20000, 9000, 4000]) {
        if (new Blob([JSON.stringify(data)]).size < 230000) break;
        data = pack(task, cap);
      }
      await tasksCol().doc(task.id).set(data);
    })
    .catch(() => {});
}
// staff renamed on 9/12: records and notes saved earlier still use the old names
const OLD_NAME = {
    Daniel: 'Michael',
    Mia: 'Tommy',
    Olivia: 'Niko',
    Peter: 'Franklin',
    Lucia: 'Trevor',
    Leo: 'CJ',
    Lucas: 'Jason',
    Ava: 'Trevor',
  },
  renamed = n => OLD_NAME[n] || n;
function unpack(o) {
  const t = newTask(str(o.text, 6000), STAFF.includes(renamed(o.direct)) ? renamed(o.direct) : null);
  t.id = str(o.id, 40) || t.id;
  t.title = str(o.title, 120);
  t.createdAt = +o.createdAt || Date.now();
  t.report = str(o.report, 16000);
  t.approvedAt = o.approvedAt || null;
  t.met = !!o.met;
  t.status = LIVE.has(o.status) ? 'stopped' : PILL[o.status] ? o.status : 'stopped';
  // older records have no reportDone: only a report that reached review or approval is complete
  t.err = t.status === 'error' || t.status === 'stopped' ? str(o.err, 400) || null : null;
  t.prevStatus = o.prevStatus === 'review' || o.prevStatus === 'approved' ? o.prevStatus : null;
  t.oldReport = !!o.oldReport && !!t.prevStatus;
  t.reportDone =
    typeof o.reportDone === 'boolean' ? o.reportDone : !!t.report && (o.status === 'review' || o.status === 'approved');
  if (o.plan && Array.isArray(o.plan.steps)) {
    t.plan = {
      understanding: str(o.plan.understanding, 600),
      questions: (o.plan.questions || []).map(q => str(q, 260)),
      meeting: (o.plan.meeting || [])
        .filter(m => m && WHO[renamed(m.who)])
        .map(m => ({ who: renamed(m.who), to: WHO[renamed(m.to)] ? renamed(m.to) : null, say: str(m.say, SAY_MAX) })),
      steps: o.plan.steps
        .filter(s => s && STAFF.includes(renamed(s.agent)))
        .map(s => {
          const done = s.status === 'done',
            text = str(s.text, 40000),
            feedback = done ? null : str(s.feedback, FB_MAX) || null,
            err = done ? null : str(s.err, 400) || null;
          return {
            id: str(s.id, 12),
            agent: renamed(s.agent),
            brief: str(s.brief, 700),
            deliverable: str(s.deliverable, 90),
            needs: (s.needs || []).map(n => str(n, 12)),
            status: done ? 'done' : err ? 'error' : 'pending',
            text,
            truncated: !!s.truncated,
            err,
            feedback,
            prev: feedback ? text : null,
            fbs: (Array.isArray(s.fbs) ? s.fbs : [])
              .map(x => str(x, 300))
              .filter(Boolean)
              .slice(-3),
            ui: null,
          };
        }),
    };
    t.said = t.met ? t.plan.meeting.length : 0;
    if (!t.plan.steps.length) t.plan = null;
  }
  return t;
}
async function connectStore() {
  if (!window.claude || typeof window.claude.use !== 'function') {
    S.histRead = true;
    return;
  }
  let db, user;
  try {
    [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
  } catch (_) {
    S.histRead = true;
    return;
  }
  if (!db || !user) {
    S.histRead = true;
    return;
  }
  let uid = null;
  try {
    uid = await user.id();
  } catch (_) {}
  if (!uid) {
    S.histRead = true;
    return;
  }
  S.db = db;
  S.uid = uid;
  listenChat();
  const timer = setTimeout(() => {
    S.histRead = true;
    if (S.tab === 'work' && S.view === 'list') renderHistory();
  }, 10000);
  try {
    const [b, n, g] = await Promise.all([mine().doc('brain').get(), mine().doc('notes').get(), mine().doc('growth').get()]);
    if (b.exists) {
      const d = b.data() || {};
      for (const [k] of BRAIN_FIELDS) if (typeof d[k] === 'string') S.brain[k] = d[k];
    }
    if (n.exists) {
      const d = n.data() || {};
      for (const t of TEAM) if (typeof d[t.id] === 'string') S.notes[t.id] = d[t.id];
      for (const [o, n] of Object.entries(OLD_NAME)) if (typeof d[o] === 'string' && !S.notes[n]) S.notes[n] = d[o];
    }
    S.brainRead = !(b.metadata && b.metadata.fromCache && !b.exists);
    S.notesRead = !(n.metadata && n.metadata.fromCache && !n.exists);
    if (g.exists) {
      const d = g.data() || {};
      for (const t of TEAM) if (d[t.id]) S.growth[t.id] = mergeGrowth(cleanGrowth(d[t.id]), S.growth[t.id]);
    }
    S.growthRead = !(g.metadata && g.metadata.fromCache && !g.exists);
  } catch (_) {}
  try {
    const q = await tasksCol().orderBy('createdAt', 'desc').limit(30).get();
    const live = new Set(S.history.map(t => t.id));
    for (const d of q.docs) {
      const o = d.data();
      if (o && !live.has(o.id)) S.history.push(unpack(JSON.parse(JSON.stringify(o))));
    }
    S.history.sort((a, b) => b.createdAt - a.createdAt);
  } catch (_) {}
  clearTimeout(timer);
  S.histRead = true;
  renderOverview();
  if (S.tab !== 'office') renderPanel();
  const waiting = S.history.filter(t => t.status === 'review');
  if (waiting.length && !S.run) {
    setAgent('You', { st: 'wait', note: waiting[0].title });
    Stage.inbox(waiting.length);
    if (!S.shown) S.shown = waiting[0];
    if (!isClean()) toast(`Có ${waiting.length} việc đang chờ bạn duyệt trong tab Công việc.`, 5000);
  }
}

export { connectStore, mine, renamed, save, saveGrowth };
