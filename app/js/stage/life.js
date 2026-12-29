/* Office life: how each person feels, and what they do when no task needs them, run the way games run lifelike people.
   - Needs (energy, stress, social; team/life.js) drift with what someone is doing: work tires and stresses, a meeting is
     company, a break restores. A failed step adds stress, a hand-in takes a little off. The face shows them (face.js).
   - When free, a person weighs every option by how much it would help right now (utility, as in The Sims) and picks one
     of the best two: research at the desk, a coffee, a rest on a sofa when stressed, a bite at the pantry, a browse at the
     shelf, or a word with a colleague at their desk. What was just done counts for less, so nobody loops on one thing.
   - Each option runs as a small state machine (go, at, back: a StateTree's states), claims its spot first (places.js:
     Smart Objects), and gives way at once when work arrives: a task's steps, meetings and hand-ins always win.
   - Now and then, with no task running, Michael calls a quick huddle in the meeting room.
   A few people at most are away at a time, and two never leave in the same instant. */
import { REDUCE, clamp } from '../lib/util.js';
import { chars } from './characters.js';
import { G, api } from './core.js';
import { goHome, goTo, homeOf, meetSpot, plan, seatOf } from './errands.js';
import { selId } from './input.js';
import { MECH } from './mechanics.js';
import { claim, kinds, release, sharing } from './places.js';
import { suits } from './seatfit.js';
import { talkWith, untalk } from './talk.js';
import { S, working } from '../state.js';
import { skillOf } from '../team/growth.js';
import { ACTIVITIES, CHAT, DRIFT, JOLT, NEEDS, SCORE, SCREENS } from '../team/life.js';
import { STAFF } from '../team/team.js';

const PEOPLE = ['Michael', ...STAFF];
const pick = a => a[Math.floor(Math.random() * a.length)];
const between = ([a, b]) => a + Math.random() * (b - a);
// one of the kinds of work on someone's screen, as words inside a sentence
const topicOf = id => {
  const t = pick((SCREENS[id] && SCREENS[id].topics) || ['việc đang làm']);
  return /^\p{Lu}\p{Ll}/u.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
};
const line = (list, id) => pick(list).replace('{t}', topicOf(id));
// the pause at the desk before thinking again (MECH.every: the rule "how often someone gets up")
const gap = () => MECH.every * 1000 * (0.15 + Math.random() * 0.3);

// a person's needs and plans, made on first use: needs start spread out, so the office does not move in step
function lifeOf(c) {
  if (!c.life) {
    c.life = { act: null, nextThink: performance.now() + 3000 + Math.random() * 9000, last: '' };
    c.needs = Object.fromEntries(
      NEEDS.map(([k, , v]) => [k, clamp(v + (Math.random() - 0.5) * (k === 'stress' ? 0.4 : 0.55), 0.05, 0.95)]),
    );
  }
  return c.life;
}

// what experience (team/growth.js) takes off the strain of work: up to 45% less tiring and 55% less stressful
function calmOf(id) {
  const s = skillOf(S.growth[id]);
  return { energy: 1 - 0.45 * s, stress: 1 - 0.55 * s };
}
// needs drift by what someone is doing; an activity under way gives what it gives, spread over its length
function drift(c, id, dt) {
  const n = c.needs,
    act = c.life.act;
  if (act && act.phase === 'at' && act.gives) {
    for (const k in act.gives) n[k] = clamp(n[k] + (act.gives[k] * dt) / act.dur, 0, 1);
    return;
  }
  const st = c.st,
    d = working(st) ? DRIFT.work : st === 'meet' || c.spot === 'meet' ? DRIFT.meet : c.path ? DRIFT.walk : DRIFT.desk,
    calm = calmOf(id); // the experienced tire and tense up less at the same work
  for (const k in d) {
    const f = k === 'stress' && d[k] > 0 ? calm.stress : k === 'energy' && d[k] < 0 ? calm.energy : 1;
    n[k] = clamp(n[k] + d[k] * dt * f, 0, 1);
  }
}
// a state change jolts the needs: an error stings, a hand-in is a relief (api.agent calls this)
function lifeState(id, prev, st) {
  const c = chars[id];
  if (!c || st === prev) return;
  lifeOf(c);
  const j = JOLT[st];
  if (j) for (const k in j) c.needs[k] = clamp(c.needs[k] + j[k] * (k === 'stress' && j[k] > 0 ? calmOf(id).stress : 1), 0, 1);
}

// free: at their desk, nothing assigned, not walking, not picked out by you (Michael only with no task running);
// orDesk: reading up or sitting at the desk counts as free too (a colleague or a huddle may take them from it)
const deskAct = act => act && (act.name === 'research' || act.name === 'stay');
function isFree(id, orDesk) {
  const c = chars[id];
  if (!c || !c.life || c.path || c.spot !== 'desk' || selId === id) return false;
  if (c.life.act && !(orDesk && deskAct(c.life.act))) return false;
  if (c.st !== 'idle' && c.st !== 'done') return false;
  return !(id === 'Michael' && api.busy);
}
// called away: their own work, a meeting or a hand-in; Michael, any task at all
const calledAway = id => {
  const st = chars[id].st;
  return working(st) || st === 'meet' || st === 'deliver' || st === 'walk' || st === 'wait' || (id === 'Michael' && api.busy);
};

// stop what someone is doing; home: walk back, unless someone else has already sent them elsewhere
function stop(id, home) {
  const c = chars[id],
    act = c && c.life && c.life.act;
  if (!act) return;
  c.life.act = null;
  c.deskWork = false;
  c.life.nextThink = performance.now() + gap();
  release(id);
  untalk(id); // a talk cut short: both turn away
  if (act.name === 'chat') endHost(act.host, id);
  if (act.name === 'host' && act.guest) stop(act.guest, true);
  if (home && act.dest && c.dest === act.dest && c.spot !== 'desk') goHome(id);
}
function endHost(host, guest) {
  const H = chars[host];
  if (H && H.life && H.life.act && H.life.act.guest === guest) {
    H.life.act = null;
    H.life.nextThink = performance.now() + gap();
  }
}
function finish(id, now) {
  const c = chars[id],
    act = c.life.act;
  release(id);
  untalk(id);
  c.deskWork = false;
  if (act.name === 'chat') {
    endHost(act.host, id);
    const H = chars[act.host];
    if (H && H.needs) {
      H.needs.social = clamp(H.needs.social + 0.3, 0, 1);
      H.needs.stress = clamp(H.needs.stress - 0.05, 0, 1);
    }
  }
  if (!act.away) {
    c.life.act = null;
    c.life.nextThink = act.urgent ? now : now + gap();
    return;
  }
  act.phase = 'back';
  act.label = 'Về bàn làm việc';
  goHome(id).then(() => {
    if (c.life.act === act) {
      c.life.act = null;
      c.life.nextThink = performance.now() + gap();
    }
  });
  act.dest = c.dest;
}

// go somewhere and, once there, start the clock on the activity
function walkTo(id, act, dest) {
  const c = chars[id];
  goTo(id, dest).then(ok => {
    if (c.life.act !== act) return;
    if (!ok) return stop(id, false);
    act.phase = 'at';
    act.t0 = performance.now();
    act.until = act.t0 + act.dur * 1000;
  });
  act.dest = c.dest;
}
function start(id, o, now) {
  const c = chars[id],
    a = ACTIVITIES[o.name],
    dur = between(a.secs) * (MECH.linger || 1);
  const act = {
    name: o.name,
    label: a.label,
    gives: a.gives,
    dur,
    phase: 'at',
    t0: now,
    until: now + dur * 1000,
    away: a.where !== 'desk',
  };
  c.life.act = act;
  c.life.last = o.name;
  if (!act.away) {
    c.deskWork = o.name === 'research';
    if (o.name === 'research') act.topic = pick((SCREENS[id] && SCREENS[id].topics) || ['']);
    return;
  }
  act.phase = 'go';
  lastLeave = now;
  if (o.name === 'chat') {
    // stand beside the colleague's desk, facing them; they stop what they were doing for it
    const H = chars[o.host];
    if (H.life.act) stop(o.host, false);
    H.life.act = { name: 'host', label: 'Trao đổi với ' + id, phase: 'at', t0: now, until: Infinity, away: false, guest: id };
    act.host = o.host;
    act.label = 'Bàn bạc với ' + o.host;
    act.dur = 8;
    act.lines = [
      [0, id, Math.random() < 0.5 ? pick(CHAT.open) : line(CHAT.topic, o.host), 2600],
      [2900, o.host, pick(CHAT.reply), 2400],
      [5600, id, pick(CHAT.close), 1900],
    ];
    act.k = 0;
    walkTo(id, act, o.spot);
    return;
  }
  if (a.barks.length && Math.random() < 0.45) api.say(id, pick(a.barks), 'say', 2200);
  const p = o.place;
  act.place = p;
  walkTo(id, act, { x: p.x, z: p.z, yaw: p.yaw, sit: p.sit, spot: 'poi' });
}

/* a free spot beside a colleague's desk, on open floor, with nobody standing there: a polite step away, about half a
   metre of floor between the two (more for round bodies), since the host turns round on the chair to face them; a
   little closer only where the floor is tight */
function besideDesk(host, id) {
  const a = seatOf(host),
    yaw = a.yaw || 0,
    bodies = (chars[host].bodyR || 0.24) + ((chars[id] && chars[id].bodyR) || 0.24);
  if (G.nav?.visitStop) {
    const { x, z } = G.nav.visitStop(host, a);
    if (!G.nav.isOpen(x, z) || Object.values(chars).some(o => Math.hypot(o.root.position.x - x, o.root.position.z - z) < 0.6))
      return null;
    return { x, z, yaw: Math.atan2(a.x - x, a.z - z), sit: false, spot: 'visit' };
  }
  for (const [ang, r] of [
    [Math.PI / 2, 0.62],
    [-Math.PI / 2, 0.62],
    [Math.PI * 0.75, 0.68],
    [-Math.PI * 0.75, 0.68],
    [Math.PI, 0.78],
    [Math.PI / 2, 0.45],
    [-Math.PI / 2, 0.45],
    [Math.PI, 0.55],
  ]) {
    const x = a.x + Math.sin(yaw + ang) * (r + bodies),
      z = a.z + Math.cos(yaw + ang) * (r + bodies);
    if (G.nav && !G.nav.isOpen(x, z)) continue;
    if (Object.values(chars).some(o => Math.hypot(o.root.position.x - x, o.root.position.z - z) < 0.6)) continue;
    return { x, z, yaw: Math.atan2(a.x - x, a.z - z), sit: false, spot: 'visit' };
  }
  return null;
}
// someone to talk to: at their desk with nothing assigned (reading counts as free), one of the nearest two
// a free break spot of a kind for someone, theirs from then on: a seat only if their body fits it (seatfit.js: nobody
// squeezes into an armchair narrower than they are, or sits up on its arms)
const placeFor = (who, kind) => claim(who, kind, chars[who].root.position, p => !p.sit || suits(chars[who], p));
function hostFor(id) {
  const me = chars[id].root.position;
  const ok = PEOPLE.filter(h => h !== id && isFree(h, true))
    .map(h => [h, Math.hypot(chars[h].root.position.x - me.x, chars[h].root.position.z - me.z)])
    .filter(([, d]) => d < 14)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 2);
  for (const [h] of Math.random() < 0.5 ? ok : ok.reverse()) {
    const spot = besideDesk(h, id);
    if (spot) return { host: h, spot };
  }
  return null;
}

// the free person who has waited longest decides what to do next
let lastLeave = 0;
function think(now) {
  let who = null;
  for (const id of PEOPLE) {
    const c = chars[id];
    if (!c || now < c.life.nextThink || !isFree(id)) continue;
    if (!who || c.life.nextThink < chars[who].life.nextThink) who = id;
  }
  if (!who) return;
  const c = chars[who],
    n = c.needs;
  c.life.nextThink = now + 1500; // nothing chosen: try again shortly
  const away = PEOPLE.filter(id => chars[id] && chars[id].life && chars[id].life.act && chars[id].life.act.away).length;
  const canLeave = G.ambient && G.nav && away < (api.busy ? 2 : 3) && now - lastLeave > 2500;
  const have = kinds(),
    opts = [];
  for (const name in ACTIVITIES) {
    const a = ACTIVITIES[name],
      o = { name };
    if (a.where !== 'desk') {
      if (!canLeave) continue;
      if (a.where === 'colleague') {
        const h = hostFor(who);
        if (!h) continue;
        Object.assign(o, h);
      } else if (!have.has(a.where)) continue;
    }
    o.s = SCORE[name](n) * (0.85 + Math.random() * 0.3) * (name === c.life.last ? 0.6 : 1);
    opts.push(o);
  }
  opts.sort((a, b) => b.s - a.s);
  // one of the best two, the better the likelier (squared: a pressing need wins clearly)
  let [o] = opts;
  if (opts[1] && Math.random() < opts[1].s ** 2 / (opts[0].s ** 2 + opts[1].s ** 2)) o = opts[1];
  if (!o) return;
  if (ACTIVITIES[o.name].where !== 'desk' && ACTIVITIES[o.name].where !== 'colleague') {
    o.place = placeFor(who, ACTIVITIES[o.name].where);
    if (!o.place) o = { name: 'stay' };
  }
  start(who, o, now);
}

// two people at the coffee machine or the pantry trade a few words
function smallTalk(id, act, now) {
  if (act.talked || now - act.t0 < 1500 || !act.place) return;
  act.talked = true;
  const other = sharing(id, act.place).find(o => {
    const x = chars[o].life && chars[o].life.act;
    return x && x.phase === 'at' && !x.talked;
  });
  if (!other || Math.random() < 0.4) return;
  chars[other].life.act.talked = true;
  talkWith(id, other); // they turn to each other (talk.js)
  api.say(id, pick(CHAT.small), 'say', 2300);
  act.reply = { at: now + 2600, who: other };
}

/* The huddle: Michael and a few free people meet briefly, each says what they are on (a kind of work, never a figure),
   then all go back. A task starting ends it at once. */
let nextHuddle = performance.now() + 70000,
  onTv = null; // the huddle the meeting room's screen shows
function maybeHuddle(now) {
  if (api.busy || now < nextHuddle || !G.ambient || !G.nav) return;
  nextHuddle = now + (150 + Math.random() * 150) * 1000;
  if (!isFree('Michael', true)) return;
  const free = STAFF.filter(id => isFree(id, true)).sort(() => Math.random() - 0.5);
  if (free.length < 2) return;
  const who = ['Michael', ...free.slice(0, 2 + Math.floor(Math.random() * Math.min(3, free.length - 1)))];
  const h = { who, arrived: 0, t0: 0, k: 0, lines: null, end: 0, began: now };
  const used = [],
    moves = who.map(id => {
      const s = meetSpot(id, used);
      used.push(s);
      return [id, { x: s.x, z: s.z, yaw: s.yaw, sit: s.sit !== false, spot: 'meet' }];
    });
  for (const id of who) {
    stop(id, false); // put down what they were reading
    chars[id].life.act = {
      name: 'huddle',
      label: 'Họp nhanh với team',
      phase: 'go',
      away: true,
      h,
      gives: { social: 0.3, stress: -0.04 },
      dur: 20,
    };
    release(id);
  }
  api.say('Michael', pick(CHAT.huddleOpen), 'say', 2200);
  lastLeave = now;
  for (const r of plan(moves, MECH.stagger))
    setTimeout(() => {
      const c = chars[r.id],
        act = c.life.act;
      if (!act || act.h !== h) return;
      goTo(r.id, r.dest).then(ok => {
        if (c.life.act !== act) return;
        if (!ok) return stop(r.id, false);
        act.phase = 'at';
        act.t0 = performance.now();
        h.arrived++;
      });
      act.dest = c.dest;
    }, r.t0 * 1000);
}
function runHuddle(h, now) {
  const here = h.who.filter(id => chars[id].life.act && chars[id].life.act.h === h);
  if (!here.length) return;
  if (!h.lines) {
    // everyone there (or 20 s gone by): the talk starts
    if (h.arrived < here.length && now - h.began < 20000) return;
    h.t0 = now;
    onTv = h;
    h.board = { title: 'Họp nhanh', since: Date.now(), who: here, thinking: [], lines: [] };
    api.tv(h.board);
    h.lines = [[300, 'Michael', pick(CHAT.huddleOpen), 2200]];
    let t = 2800;
    for (const id of here)
      if (id !== 'Michael') {
        h.lines.push([t, id, line(CHAT.huddleSay, id), 2300]);
        t += 2600;
      }
    // then they ask each other: each a question to the next one round the table, who answers
    const staff = here.filter(id => id !== 'Michael');
    if (staff.length > 1)
      staff.forEach((id, i) => {
        const to = staff[(i + 1) % staff.length];
        h.lines.push([t, id, line(CHAT.huddleAsk, to), 2400, to], [t + 2700, to, pick(CHAT.huddleReply), 2200, id]);
        t += 5300;
      });
    h.lines.push([t, 'Michael', pick(CHAT.huddleClose), 2000]);
    h.end = t + 2300;
  }
  const t = now - h.t0;
  while (h.k < h.lines.length && t >= h.lines[h.k][0]) {
    const [, id, text, ms, to] = h.lines[h.k++];
    if (!here.includes(id)) continue;
    api.say(id, text, 'say', ms, to);
    h.board.lines.push({ who: id, to: to || null, say: text });
  }
  if (t >= h.end) {
    // back to the desks, the way a meeting breaks up
    h.lines = [];
    h.end = Infinity;
    if (api.lastTv === h.board) api.tv(null);
    for (const r of plan(
      here.map(id => [id, homeOf(id)]),
      MECH.stagger * 0.75,
    ))
      setTimeout(() => {
        const c = chars[r.id],
          act = c.life.act;
        if (!act || act.h !== h) return;
        act.phase = 'back';
        act.label = 'Về bàn làm việc';
        goTo(r.id, r.dest).then(() => {
          if (c.life.act === act) {
            c.life.act = null;
            c.life.nextThink = performance.now() + gap();
          }
        });
        act.dest = c.dest;
      }, r.t0 * 1000);
  }
}

// every frame, from the loop
let lastNow = 0;
function lifeTick(now) {
  const dt = lastNow ? clamp((now - lastNow) / 1000, 0, 0.25) : 0;
  lastNow = now;
  if (!G.office) return;
  for (const id of PEOPLE) {
    const c = chars[id];
    if (!c) continue;
    lifeOf(c);
    drift(c, id, dt);
  }
  if (REDUCE) return;
  const huddles = new Set();
  for (const id of PEOPLE) {
    const c = chars[id],
      act = c && c.life.act;
    if (!act) continue;
    // work wins: anything else gives way; someone sent elsewhere (a meeting, home) is no longer on it
    if (calledAway(id) || (act.h && api.busy)) {
      // back to the desk for their own work, or out of a huddle a task has cut short; a meeting or a hand-in moves them itself
      stop(id, working(c.st) || !!act.h);
      continue;
    }
    if (act.dest && c.dest !== act.dest) {
      stop(id, false);
      continue;
    }
    if (act.h) {
      huddles.add(act.h);
      continue;
    }
    if (act.phase !== 'at') continue;
    if (act.name === 'chat' && !act.met) {
      act.met = true;
      talkWith(id, act.host); // face to face: the host turns round on their chair (chairs.js)
    }
    if (act.name === 'chat')
      while (act.k < act.lines.length && now - act.t0 >= act.lines[act.k][0]) {
        const [, who, text, ms] = act.lines[act.k++];
        api.say(who, text, 'say', ms);
      }
    if (act.name === 'coffee' || act.name === 'pantry') smallTalk(id, act, now);
    if (act.reply && now >= act.reply.at) {
      const o = chars[act.reply.who];
      if (o.life.act && o.life.act.phase === 'at') api.say(act.reply.who, pick(CHAT.smallReply), 'say', 2200);
      act.reply = null;
    }
    // a pressing need cuts reading at the desk short: up for a rest or a coffee now
    if (deskAct(act) && (c.needs.stress > 0.8 || c.needs.energy < 0.15)) act.until = act.urgent = now;
    if (now >= act.until) finish(id, now);
  }
  for (const h of huddles) runHuddle(h, now);
  if (onTv && !huddles.has(onTv)) {
    // cut short: its screen goes too, unless a real meeting has taken it over
    if (api.lastTv === onTv.board) api.tv(null);
    onTv = null;
  }
  if (G.ambient) maybeHuddle(now);
  think(now);
}

// the rules changed: think again soon; no wandering: everyone away comes back
function thinkSoon(ms) {
  const now = performance.now();
  for (const id of PEOPLE) {
    const L = chars[id] && chars[id].life;
    if (L) L.nextThink = Math.min(L.nextThink, now + ms * (0.3 + Math.random() * 0.7));
  }
}
function callBack() {
  for (const id of PEOPLE) {
    const c = chars[id];
    if (c && c.life && c.life.act && c.life.act.away) stop(id, true);
  }
}
// what the info card shows: the needs and what someone is up to
function lifeInfo(id) {
  const c = chars[id];
  if (!c || !PEOPLE.includes(id)) return null;
  lifeOf(c);
  const act = c.life.act;
  return {
    needs: Object.fromEntries(NEEDS.map(([k, label]) => [k, { label, v: +c.needs[k].toFixed(3) }])),
    doing: act ? (act.name === 'research' && act.topic ? `${act.label}: ${act.topic}` : act.label) : '',
  };
}

// tests: the next frame calls a huddle, if there are people free for one
const huddleNow = () => {
  nextHuddle = 0;
};

export { callBack, huddleNow, lifeInfo, lifeState, lifeTick, placeFor, thinkSoon };
