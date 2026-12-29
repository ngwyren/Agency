/* The kick-off meeting of a task, held in real time. Nobody's lines are written for them beforehand: once Michael has opened
   it (his own words, from his plan), everyone with a part in the plan really thinks about it, each in a call to Claude of
   their own, and speaks when they are done, whoever is ready first. A colleague who is asked something thinks too, and
   answers. When everyone has spoken, each of them thinks once more, over all that was said, and comes to a conclusion of
   their own: nobody hears the others' first, and nobody draws it for them. Michael then says where they agree and what is
   left for the user to decide. So a meeting lasts as long as the thinking in it does, and it is over when nobody has
   anything left to work out.
   A person whose call fails passes: the work itself will tell what is wrong. */
import { meetPrompt } from './prompts.js';
import { SAY_MAX, str } from '../lib/util.js';

const AT_ONCE = 2; // as many calls at a time as the steps of a task get

/* task.plan.meeting holds the lines said so far, and grows as they are said. A line with `end` is that person's conclusion.
   say(line)       says a line that is already in there; resolves when it has been heard
   thinks(ids)     who is thinking now, whenever that changes
   signal          stops it: the calls under way are dropped and nothing more is said */
async function holdMeeting({ task, sample, signal, say, thinks }) {
  const plan = task.plan,
    lines = plan.meeting,
    opening = lines.splice(0), // Michael's
    staff = [...new Set(plan.steps.map(s => s.agent))],
    there = ['Michael', ...staff];
  // one at a time: a line waits until the ones before it have been heard
  let floor = Promise.resolve();
  const speak = line =>
    (floor = floor.then(async () => {
      if (signal.aborted) return;
      lines.push(line);
      await say(line);
    }));

  let free = AT_ONCE;
  const queue = [],
    thinking = new Set(),
    turns = {}; // each person thinks about one thing at a time
  const heardNow = () => [...opening, ...lines.filter(l => !opening.includes(l))];
  async function work(id, kind, asked, heard = null) {
    while (!free && !signal.aborted) await new Promise(next => queue.push(next));
    if (signal.aborted) return null;
    free--;
    thinking.add(id);
    thinks([...thinking]);
    let r = null;
    try {
      r = await sample.json(meetPrompt(task, id, kind, heard || heardNow(), asked), { signal, cache: false });
    } catch (_) {
      // passes
    }
    free++;
    thinking.delete(id);
    thinks([...thinking]);
    const next = queue.shift();
    if (next) next();
    const words = str(r && r.say, SAY_MAX);
    if (!words || signal.aborted) return null;
    if (kind === 'conclude') return { line: { who: id, to: null, say: words, end: true } };
    const to = r.to !== id && there.includes(r.to) ? r.to : null;
    return { line: { who: id, to: asked ? asked.who : to, say: words }, asks: kind === 'turn' && r.ask === true && to };
  }
  const think = (...a) => (turns[a[0]] = (turns[a[0]] || Promise.resolve()).then(() => work(...a)));

  async function turn(id) {
    const mine = await think(id, 'turn');
    if (!mine) return;
    await speak(mine.line);
    if (!mine.asks) return;
    const reply = await think(mine.asks, 'answer', mine.line);
    if (reply) await speak(reply.line);
  }
  const wakeAll = () => queue.splice(0).forEach(next => next());
  signal.addEventListener('abort', wakeAll, { once: true });
  if (opening.length) opening.forEach(speak);
  else {
    // his plan came without one: he thinks of it now
    const first = await think('Michael', 'open');
    if (first) speak(first.line);
  }
  await Promise.all(staff.map(turn));
  await floor;
  // everyone's own conclusion, from the same talk: what the others conclude is not in what they are given
  const talk = heardNow();
  await Promise.all(
    staff.map(async id => {
      const mine = await think(id, 'conclude', null, talk);
      if (mine) await speak(mine.line);
    }),
  );
  await floor;
  const end = await think('Michael', 'close');
  if (end) await speak(end.line);
  signal.removeEventListener('abort', wakeAll);
}

export { holdMeeting };
