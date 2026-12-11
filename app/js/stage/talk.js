/* Who someone is talking with. Two people in a conversation face each other: a chat at a colleague's desk, a word at the
   coffee machine (life.js sets talkTo on both), Michael handing you the report; in the meeting room everyone turns to
   whoever is speaking. The eyes and head go to them (face.js), a standing body turns to them (here) and a swivel chair
   turns its sitter toward them (chairs.js). */
import { angLerp, chars } from './characters.js';
import { clock } from './clock.js';

// the person c is talking with or listening to now, or null
function partnerOf(c) {
  const o = c.talkTo && chars[c.talkTo];
  if (o) return o;
  if (c.id === 'Michael' && c.spot === 'report') return chars.You || null;
  const m = chars.Michael;
  if (c.id === 'You' && m && m.spot === 'report' && !m.path) return m;
  if (c.spot !== 'meet' || c.path) return null;
  // in the meeting room: the one speaking now; between lines, and while speaking oneself, the one heard last, else Michael
  const now = clock();
  for (const id in chars) {
    const s = chars[id];
    if (s !== c && s.spot === 'meet' && !s.path && now < s.talkUntil) {
      c.heard = id;
      return s;
    }
  }
  const h = c.heard && chars[c.heard];
  if (h && h.spot === 'meet' && !h.path) return h;
  return c.id !== 'Michael' && m && m.spot === 'meet' && !m.path ? m : null;
}

/* Someone standing still turns to whoever they talk with (an eighth of a turn or more: no fidgeting over small angles), and
   back to the way their spot faces once the talk is over. */
function faceTalker(c) {
  // not while sitting down or getting up: their back is turned to the chair (chairs.js)
  if (c.path || c.w.sit > 0.3 || c.tw.sit > 0.5 || (c.ch && c.ch.phase !== 'leave')) return;
  const o = partnerOf(c),
    P = c.root.position;
  if (o) {
    const want = Math.atan2(o.root.position.x - P.x, o.root.position.z - P.z);
    if (Math.abs(angLerp(c.tyaw, want, 1) - c.tyaw) > 0.4 || c.turnedTo === o.id) c.tyaw = want;
    c.turnedTo = o.id;
  } else if (c.turnedTo) {
    c.turnedTo = null;
    if (c.dest && c.dest.yaw != null) c.tyaw = c.dest.yaw;
  }
}

// a chat or a word in passing is over: neither talks to the other any more
function untalk(id) {
  const c = chars[id];
  if (!c || !c.talkTo) return;
  const o = chars[c.talkTo];
  if (o && o.talkTo === id) o.talkTo = null;
  c.talkTo = null;
}
function talkWith(a, b) {
  untalk(a);
  untalk(b);
  if (chars[a] && chars[b]) {
    chars[a].talkTo = b;
    chars[b].talkTo = a;
  }
}

export { faceTalker, partnerOf, talkWith, untalk };
