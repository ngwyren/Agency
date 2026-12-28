/* Work given in the chat with Claude, shown in the office. Claude keeps one private record up to date while the team works there
   (document "chat" beside the person's other records); this module listens to it and passes it on to the people and the HUD.
     { id, title, at: ms, status: planning | meeting | working | reviewing | review | done,
       people: { CJ: { st: idle | work | done | error, prog: 0..1, text, view } },
         text: what they are writing, view: the program on their screen and what is in it (stage/screen-apps.js)
       meeting: [{ who, to, say }] }
   "meeting" brings Michael and those people to the meeting room, where the lines are said in turn, each to the one it is for;
   they go back to their desks once the lines are over and the status has moved on. "review" waits for approval, "done" clears
   the HUD. A task inside the app (S.run) goes first. */
import { setAgent } from '../agents/runner.js';
import { clamp, sleep, str } from '../lib/util.js';
import { A, S, Stage } from '../state.js';
import { STAFF } from '../team/team.js';
import { renderHud } from '../ui/hud.js';

const LIVE = new Set(['planning', 'meeting', 'working', 'reviewing']),
  STALE = 45 * 60e3; // no word from the chat for this long: the work there has stopped
let timer = 0,
  inRoom = false,
  task = null, // the task whose meeting is followed, and how many of its lines were said
  said = 0;

function read(d) {
  if (!d || !(LIVE.has(d.status) || d.status === 'review')) return null;
  if (LIVE.has(d.status) && !(Date.now() - d.at < STALE)) return null;
  const people = {},
    who = ['Michael', ...STAFF];
  for (const id of STAFF) {
    const p = d.people && d.people[id];
    if (p && ['idle', 'work', 'done', 'error'].includes(p.st))
      people[id] = { st: p.st, prog: clamp(+p.prog || 0, 0, 1), text: str(p.text, 900), view: viewOf(p.view) };
  }
  const lines = (Array.isArray(d.meeting) ? d.meeting : [])
    .filter(m => m && who.includes(m.who) && str(m.say, 9))
    .slice(0, 40)
    .map(m => ({ who: m.who, to: who.includes(m.to) ? m.to : null, say: str(m.say, 240) }));
  return { id: str(d.id, 60), status: d.status, title: str(d.title, 120), people, lines };
}
const viewOf = v => (v && typeof v === 'object' && JSON.stringify(v).length < 12000 ? v : null);
function put(id, st, prog, note) {
  if (A[id].st !== st || A[id].prog !== prog) setAgent(id, { st, prog, note, tail: '' });
}
function show(d) {
  if (S.run) return;
  const was = S.chat,
    now = (S.chat = read(d));
  window.clearTimeout(timer);
  if (!was && !now) return;
  if (now && now.id !== task) {
    task = now.id;
    said = now.status === 'meeting' ? 0 : now.lines.length; // the app opened after the meeting: it is not held again
  }
  Stage.busy = !!now && now.status !== 'review';
  if (now && !inRoom && now.status === 'meeting') meet(now);
  else apply();
  if (Stage.busy) timer = window.setTimeout(() => show(d), Math.max(1000, d.at + STALE - Date.now() + 1000));
}
// everyone's state as the record has it; while they are in the meeting room, meet() has the say
function apply() {
  const now = S.chat;
  if (!inRoom) {
    put('Michael', (now && { planning: 'plan', reviewing: 'review' }[now.status]) || 'idle', null, now ? now.title : '');
    for (const id of STAFF) {
      const p = now && now.people[id];
      if (p) {
        put(id, p.st, p.st === 'work' ? p.prog : p.st === 'done' ? 1 : null, now.title);
        if (p.st === 'work' || p.st === 'done') {
          if (p.view) Stage.screenApp(id, p.view);
          if (p.text) Stage.screenText(id, p.text);
        }
      } else put(id, 'idle', null, '');
    }
  }
  renderHud();
}
async function meet(first) {
  inRoom = true;
  const here = () => S.chat && S.chat.id === first.id && !S.run,
    who = ['Michael', ...STAFF.filter(id => first.people[id] || first.lines.some(l => l.who === id))];
  try {
    renderHud();
    for (let i = 0; i < 120 && Stage.ok && !Stage.screenPos('Michael'); i++) await sleep(500); // the office is still opening
    who.forEach(id => put(id, 'walk', null, 'Đi họp'));
    Stage.tv(first.title);
    await Stage.gather(who);
    who.forEach(id => put(id, 'meet', null, first.title));
    while (here() && (said < S.chat.lines.length || S.chat.status === 'meeting')) {
      const l = S.chat.lines[said];
      if (!l) {
        await sleep(500);
        continue;
      }
      said++;
      const ms = clamp(1300 + l.say.length * 45, 2000, 5600);
      Stage.say(l.who, l.say, 'say', ms, l.to);
      await sleep(ms + 250);
    }
    Stage.tv(null);
    who.forEach(id => Stage.say(id, null));
    if (!S.run) {
      who.forEach(id => put(id, 'walk', null, 'Về bàn'));
      await Stage.disperse(who);
    }
  } finally {
    inRoom = false;
    if (!S.run) {
      if (S.chat && S.chat.status === 'meeting')
        meet(S.chat); // another task's meeting began meanwhile
      else apply();
    }
  }
}
function listenChat() {
  S.db
    .collection('data/users/' + S.uid)
    .doc('chat')
    .onSnapshot(
      snap => show(snap.exists ? snap.data() : null),
      () => {},
    );
}

export { listenChat };
