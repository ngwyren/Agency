/* Learning on the job, as data: the experience each kind of work earns, the levels and their titles, how skilled that makes
   someone (0 to 1: the office reads it, stage/life.js and stage/feelings.js), and how many lessons each person keeps.
   The lessons themselves are written after each approved task (agents/growth.js) and go into that person's next prompts. */

// experience for: a part handed in, a part the user approved, approved without asking for changes, a change asked for
// (feedback is how one learns most), a lesson drawn
const XP = { step: 2, approved: 3, clean: 2, revised: 1, lesson: 1 };
// the experience each level starts at, and what it is called
const LEVELS = [0, 6, 16, 32, 56, 90, 140, 210, 300];
const TITLES = ['Tập sự', 'Nhân viên mới', 'Nhân viên', 'Thạo việc', 'Giỏi', 'Rất giỏi', 'Chuyên gia', 'Cao thủ', 'Bậc thầy'];
const LESSONS_MAX = 12; // the newest kept; the user may delete any
const LESSON_LEN = 220;

const freshGrowth = () => ({ xp: 0, steps: 0, approved: 0, revised: 0, lessons: [] });
// a stored record, made safe to use (anything missing or of the wrong kind starts fresh)
function cleanGrowth(o) {
  const g = freshGrowth();
  if (!o || typeof o !== 'object') return g;
  for (const k of ['xp', 'steps', 'approved', 'revised']) if (Number.isFinite(o[k]) && o[k] >= 0) g[k] = Math.floor(o[k]);
  if (Array.isArray(o.lessons))
    g.lessons = o.lessons
      .filter(l => l && typeof l.t === 'string' && l.t.trim())
      .map(l => ({
        t: l.t.trim().slice(0, LESSON_LEN),
        at: Number.isFinite(l.at) ? l.at : 0,
        from: l.from === 'fb' ? 'fb' : 'self',
      }))
      .slice(-LESSONS_MAX);
  return g;
}
// level (0 the first) for an amount of experience, and how far it is to the next (0..1)
function levelOf(xp) {
  let l = 0;
  while (l + 1 < LEVELS.length && xp >= LEVELS[l + 1]) l++;
  return l;
}
function toNext(xp) {
  const l = levelOf(xp);
  return l + 1 >= LEVELS.length ? 1 : (xp - LEVELS[l]) / (LEVELS[l + 1] - LEVELS[l]);
}
// 0 for someone new, nearing 1 with experience: steady, never quite there
const skillOf = g => (g && g.xp > 0 ? 1 - Math.exp(-g.xp / 90) : 0);

export { LESSONS_MAX, LESSON_LEN, TITLES, XP, cleanGrowth, freshGrowth, levelOf, skillOf, toNext };
