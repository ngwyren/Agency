/* Work given in the chat with Claude, shown in the office. Claude keeps one private record up to date while the team works there
   (document "chat" beside the person's other records); this module listens to it and passes it on to the people and the HUD.
     { id, title, at: ms, status: planning | meeting | working | reviewing | review | done,
       people: { CJ: { st: idle | work | done | error, prog: 0..1, view, or text and file, verdict } },
         view: the program or web site they have open and what is in it (stage/programs.js, stage/screen-apps.js),
         text: what they are writing, in which file
         verdict: the conclusion they came to themselves, word for word: they say it when it comes in
       meeting: [{ who, to, say, end }],  the lines so far, word for word: each is added when that person has thought and
                                     answered; end: true when it is their own conclusion
       thinking: ['CJ'],             whose answer is being worked out at this moment
       since: ms }                   when the meeting began
   "meeting" brings Michael and those people to the meeting room. It runs in real time: a line is said when it comes in, in
   between the room waits with whoever is thinking, and the screen there shows just that (stage/tv.js). It lasts as long as
   the team in the chat takes: they go back to their desks once the status has moved on and the last line is said.
   "review" waits for approval, "done" clears the HUD. A task inside the app (S.run) goes first. */
import { setAgent } from '../agents/runner.js';
import { SAY_MAX, clamp, readMs, sleep, str } from '../lib/util.js';
import { A, S, Stage } from '../state.js';
import { STAFF } from '../team/team.js';
import { renderHud } from '../ui/hud.js';

const LIVE = new Set(['planning', 'meeting', 'working', 'reviewing']),
  STALE = 45 * 60e3; // no word from the chat for this long: the work there has stopped
let timer = 0,
  inRoom = false,
  away = new Set(), // who is at that meeting, or still on the way back from it: their desk waits for them
  task = null, // the task whose meeting is followed, and how many of its lines were said
  said = 0,
  told = {}, // the last conclusion heard from each one
  room = null; // the meeting going on in the office: who is in it, and since when

function read(d) {
  if (!d || !(LIVE.has(d.status) || d.status === 'review')) return null;
  if (LIVE.has(d.status) && !(Date.now() - d.at < STALE)) return null;
  const people = {},
    who = ['Michael', ...STAFF];
  for (const id of STAFF) {
    const p = d.people && d.people[id];
    if (p && ['idle', 'work', 'done', 'error'].includes(p.st))
      people[id] = {
        st: p.st,
        prog: clamp(+p.prog || 0, 0, 1),
        text: str(p.text, 900),
        file: str(p.file, 80),
        view: viewOf(p.view),
        verdict: str(p.verdict, SAY_MAX),
      };
  }
  const lines = (Array.isArray(d.meeting) ? d.meeting : [])
    .filter(m => m && who.includes(m.who) && str(m.say, 9))
    .slice(0, 80)
    .map(m => ({ who: m.who, to: who.includes(m.to) ? m.to : null, say: str(m.say, SAY_MAX), end: m.end === true }));
  const thinking = d.status === 'meeting' && Array.isArray(d.thinking) ? who.filter(id => d.thinking.includes(id)) : [];
  return { id: str(d.id, 60), status: d.status, title: str(d.title, 120), people, lines, thinking, since: +d.since || 0 };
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
    // the app opened after the meeting: it is not held again; opened during it: what was said is on the screen, and it goes
    // on from the last line
    said = now.status !== 'meeting' ? now.lines.length : was === undefined ? Math.max(0, now.lines.length - 1) : 0;
    told = {};
    if (was === undefined) for (const id of STAFF) told[id] = now.people[id] && now.people[id].verdict; // said before
  }
  Stage.busy = !!now && now.status !== 'review';
  if (now && !inRoom && now.status === 'meeting') meet(now);
  else apply();
  showRoom();
  if (Stage.busy) timer = window.setTimeout(() => show(d), Math.max(1000, d.at + STALE - Date.now() + 1000));
}
// everyone's state as the record has it; while someone is away at the meeting, meet() has the say
function apply() {
  const now = S.chat;
  if (!away.has('Michael'))
    put('Michael', (now && { planning: 'plan', reviewing: 'review' }[now.status]) || 'idle', null, now ? now.title : '');
  for (const id of STAFF) {
    if (away.has(id)) continue;
    const p = now && now.people[id];
    if (p) {
      put(id, p.st, p.st === 'work' ? p.prog : p.st === 'done' ? 1 : null, now.title);
      if (p.st === 'work' || p.st === 'done') {
        if (p.view) Stage.screenApp(id, p.view);
        else if (p.text) Stage.screenText(id, p.text, p.file);
      }
      if (p.verdict && p.verdict !== told[id]) {
        told[id] = p.verdict;
        Stage.say(id, p.verdict, 'say', readMs(p.verdict));
      }
    } else put(id, 'idle', null, '');
  }
  renderHud();
}
// the screen in the meeting room: the meeting as it is at this moment
function showRoom() {
  const d = S.chat;
  if (room && d && d.id === room.id && !S.run)
    Stage.tv({ title: room.title, since: room.since, who: room.who, thinking: d.thinking, lines: d.lines.slice(0, said) });
}
async function meet(first) {
  inRoom = true;
  const here = () => S.chat && S.chat.id === first.id && !S.run,
    who = [
      'Michael',
      ...STAFF.filter(id => first.people[id] || first.thinking.includes(id) || first.lines.some(l => l.who === id)),
    ];
  try {
    renderHud();
    for (let i = 0; i < 120 && Stage.ok && !Stage.screenPos('Michael'); i++) await sleep(500); // the office is still opening
    who.forEach(id => {
      away.add(id);
      put(id, 'walk', null, 'Đi họp');
    });
    room = { id: first.id, title: first.title, who, since: null };
    showRoom();
    await Stage.gather(who);
    who.forEach(id => put(id, 'meet', null, first.title));
    room.since = first.since || Date.now();
    showRoom();
    while (here() && (said < S.chat.lines.length || S.chat.status === 'meeting')) {
      const l = S.chat.lines[said];
      if (!l) {
        await sleep(250); // someone is thinking
        continue;
      }
      said++;
      if (l.end) told[l.who] = l.say;
      // long enough to read; shorter while others have already answered, so the room keeps up with the team
      const behind = S.chat.lines.length - said,
        ms = readMs(l.say) / (1 + 0.5 * Math.min(3, behind));
      Stage.say(l.who, l.say, 'say', ms, l.to);
      showRoom();
      await sleep(ms + 250);
    }
    room = null;
    Stage.tv(null);
    who.forEach(id => Stage.say(id, null));
    if (!S.run) {
      who.forEach(id => put(id, 'walk', null, 'Về bàn'));
      // each one's work comes on as they reach their desk, without waiting for the last one home
      await Stage.disperse(who, id => {
        away.delete(id);
        if (!S.run) apply();
      });
    }
  } finally {
    inRoom = false;
    away.clear();
    room = null;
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
