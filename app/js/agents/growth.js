/* Learning on the job: experience for work handed in and approved, levels and their titles (team/growth.js), and after each
   approved task the lesson each person draws from it. Michael writes the lessons in one short call; they are about how to
   work for this user (structure, length, tone, what matters to them), never facts, prices or names that could be wrong next
   time. They go into that person's next prompts (agents/prompts.js); the user reads and deletes them in the Team tab. */
import { lessonPrompt } from './prompts.js';
import { renamed, saveGrowth } from '../data/store.js';
import { toast } from '../lib/dom.js';
import { A, S, Stage } from '../state.js';
import { LESSONS_MAX, LESSON_LEN, TITLES, XP, freshGrowth, levelOf } from '../team/growth.js';
import { TEAM } from '../team/team.js';
import { renderCard } from '../ui/card.js';
import { renderTeamRow } from '../ui/overview.js';

const TEAM_IDS = new Set(TEAM.map(t => t.id));
const growthOf = id => S.growth[id] || (S.growth[id] = freshGrowth());

// experience for one kind of work (XP); a new level is shown in the office and said in a toast. `later`: the caller saves
function grow(id, kind, later) {
  if (!TEAM_IDS.has(id) || !XP[kind]) return;
  const g = growthOf(id),
    was = levelOf(g.xp);
  g.xp += XP[kind];
  if (kind === 'step') g.steps++;
  else if (kind === 'approved') g.approved++;
  else if (kind === 'revised') g.revised++;
  const lv = levelOf(g.xp);
  if (lv > was) {
    Stage.levelUp(id, lv + 1, TITLES[lv]);
    toast(`${id} lên cấp ${lv + 1}: ${TITLES[lv]}`, 3500);
  }
  if (!later) saveGrowth();
  renderTeamRow(id);
  if (S.sel === id) renderCard();
}
// approved: experience for everyone who worked on it, more for a part that needed no changes; then the lessons
function grewFrom(task) {
  if (!task.plan) return;
  for (const s of task.plan.steps) {
    grow(s.agent, 'approved', true);
    if (!(s.fbs && s.fbs.length)) grow(s.agent, 'clean', true);
  }
  if (!task.direct) grow('Michael', 'approved', true);
  saveGrowth();
  reflect(task);
}

// two lessons that say much the same thing: most of their words shared
const words = t =>
  new Set(
    t
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(w => w.length > 1),
  );
function similar(a, b) {
  const A_ = words(a),
    B = words(b);
  let n = 0;
  for (const w of A_) if (B.has(w)) n++;
  return n / Math.max(1, Math.min(A_.size, B.size)) > 0.7;
}
// a lesson that names money is a fact, not a way of working: not kept
const MONEY = /[$€£₩¥]|\b(usd|vnd|krw|eur|fob|cif|exw)\b/i;
async function reflect(task) {
  const sample = await S.ready;
  if (!sample || S.off || !task.plan) return;
  let raw;
  try {
    raw = await sample.json(lessonPrompt(task), { cache: false });
  } catch (_) {
    return; // no lesson this time: nothing else depends on it
  }
  const got = [];
  for (const l of raw && Array.isArray(raw.lessons) ? raw.lessons.slice(0, 8) : []) {
    const id = l && typeof l.who === 'string' ? renamed(l.who.trim()) : '',
      t = l && typeof l.lesson === 'string' ? l.lesson.replace(/\s+/g, ' ').trim().slice(0, LESSON_LEN) : '';
    if (!TEAM_IDS.has(id) || t.length < 8 || MONEY.test(t) || got.some(x => x.id === id)) continue;
    const g = growthOf(id);
    if (g.lessons.some(x => similar(x.t, t))) continue;
    g.lessons = [...g.lessons, { t, at: Date.now(), from: 'self' }].slice(-LESSONS_MAX);
    got.push({ id, t });
    grow(id, 'lesson', true);
  }
  if (!got.length) return;
  saveGrowth();
  got.forEach(({ id }, k) =>
    setTimeout(() => {
      if (A[id].st === 'idle' || A[id].st === 'done') Stage.say(id, 'Rút kinh nghiệm cho lần sau', 'say', 2400);
    }, 700 * k),
  );
  toast(`Team vừa rút ra ${got.length} kinh nghiệm mới. Xem ở tab Team.`, 4500);
}
// the user deletes one lesson (Team tab)
function forget(id, at) {
  const g = S.growth[id];
  if (!g) return;
  g.lessons = g.lessons.filter(l => l.at !== at);
  saveGrowth();
  if (S.sel === id) renderCard();
}

export { forget, grow, grewFrom };
