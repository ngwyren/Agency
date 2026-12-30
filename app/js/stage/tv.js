/* The screen in the meeting room. While a meeting is on it shows that meeting and nothing else: what it is about, how long
   it has really been going, the line being said and the ones before it, and what each person at the table is doing at this
   moment (thinking, speaking, listening). Nothing on it is made up: the lines are the ones said in the room, and a person is
   "thinking" only while their answer is really being worked out (agents/meeting.js, or the record kept by the chat,
   data/chat.js). With no meeting it goes back to its own picture. Painted twice a second at most, and only when it changes.
     api.tv({ title, since, who, thinking, lines: [{ who, to, say, end }] })
                                                                          since: when it began, null while they are walking in
                                                                          end: this line is the speaker's own conclusion
     api.tv(null)                                                         no meeting */
import { chars } from './characters.js';
import { clock } from './clock.js';
import { G } from './core.js';
import { otherSide } from './fresh.js';
import { block, fit, font, put, wrap } from './screen-apps.js';
import { ribbons } from './studio-art.js';
import { studioHues } from './studio.js';
import { WHO } from '../team/team.js';

const W = 320, // the space it is drawn in: larger letters than on a desk, it is read from across the room
  H = 180,
  L = 16, // the picture stops short of the frame's rounded corners
  R = W - 16,
  NAVY = '#10286b';
const pad = n => String(n).padStart(2, '0');
const time = s => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
const hueOf = id => studioHues[id] || WHO[id]?.hue || '#2f5bff';
// letters on someone's colour: white, or navy on a light one
const onHue = c => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  return 0.3 * r + 0.59 * g + 0.11 * b > 165 ? NAVY : '#ffffff';
};

/* What it shows at this moment, for one picture: `speaking` is whoever is saying something now, `secs` the time gone by,
   `beat` goes up twice a second. */
function meetingPicture(g, m, speaking, secs, beat) {
  const veil = g.createLinearGradient(0, H, W, 0);
  veil.addColorStop(0, 'rgba(6,26,112,.86)');
  veil.addColorStop(1, 'rgba(23,92,226,.62)');
  g.fillStyle = veil;
  g.fillRect(0, 0, W, H);

  // what it is about, and since when
  g.globalAlpha = secs === null || beat % 2 ? 1 : 0.45;
  block(g, L, 15.5, 6, 6, '#ff9a4d', 3);
  g.globalAlpha = 1;
  font(g, 8, 700);
  const now = secs === null ? 'ĐANG VÀO PHÒNG HỌP' : 'ĐANG HỌP';
  put(g, now, L + 10, 21.5, '#ffffff');
  if (m.thinking.length) {
    const x = L + 14 + g.measureText(now).width;
    put(g, fit(g, `·  ${m.thinking.join(', ')} đang nghĩ`, R - 34 - x), x, 21.5, '#a9d4ff');
  }
  g.textAlign = 'right';
  if (secs !== null) put(g, time(secs), R, 21.5, '#ffffff');
  g.textAlign = 'start';
  font(g, 12.5, 700);
  put(g, fit(g, m.title, R - L), L, 37, '#ffffff');

  // the two lines before, then the last one said, large
  const before = m.lines.slice(-3, -1),
    last = m.lines[m.lines.length - 1],
    top = 44 + before.length * 11.5;
  font(g, 8, 500);
  before.forEach((l, i) => put(g, fit(g, `${l.who}: ${l.say}`, R - L), L, 52 + i * 11.5, '#c4dbff'));
  block(g, L, top, R - L, 133 - top, 'rgba(255,255,255,.95)', 9);
  if (last) {
    const hue = hueOf(last.who);
    block(g, L + 9, top + 8, 20, 20, hue, 10);
    font(g, 11, 700);
    g.textAlign = 'center';
    put(g, last.who[0], L + 19, top + 22, onHue(hue));
    g.textAlign = 'start';
    font(g, 9, 700);
    put(g, last.end ? `${last.who} · kết luận` : last.to ? `${last.who} → ${last.to}` : last.who, L + 37, top + 16, '#2f63e6');
    // the whole of it, as said: a long one in smaller letters
    let px = 12.5,
      said = [];
    for (; ; px -= 1) {
      font(g, px, 600);
      const room = Math.floor((133 - top - 20) / (px * 1.16));
      said = wrap(g, last.say, R - L - 48, px > 6.5 ? 99 : room);
      if (said.length <= room) break;
    }
    said.forEach((t, i) => put(g, t, L + 37, top + 18.5 + px + i * px * 1.16, NAVY));
  } else {
    font(g, 12.5, 600);
    put(g, secs === null ? 'Chờ mọi người ngồi vào bàn' : 'Chưa ai nói', L + 12, top + 25, NAVY);
  }

  // everyone at the table
  const cell = Math.min(58, (R - L + 4) / m.who.length);
  m.who.forEach((id, i) => {
    const x = L + i * cell,
      w = cell - 4,
      mid = x + w / 2,
      talks = id === speaking,
      thinks = !talks && m.thinking.includes(id);
    block(g, x, 139, w, 26, talks ? '#ffffff' : thinks ? 'rgba(255,255,255,.3)' : 'rgba(255,255,255,.13)', 6);
    block(g, x + 5, 161.2, w - 10, 1.8, hueOf(id), 0.9);
    g.textAlign = 'center';
    font(g, 8, 700);
    put(g, fit(g, id, w - 3), mid, 149, talks ? NAVY : '#ffffff');
    font(g, 6.4, 600);
    if (thinks)
      for (let k = 0; k < 3; k++) block(g, mid - 7 + k * 5.4, 153, 3.2, 3.2, beat % 3 === k ? '#ffffff' : '#ffffff70', 1.6);
    else {
      const mine = m.lines.filter(l => l.who === id),
        said = mine.some(l => l.end) ? 'đã kết luận' : mine.length && 'đã nói';
      put(g, talks ? 'đang nói' : said || (secs === null ? 'đang vào' : 'đang nghe'), mid, 157.4, talks ? '#2f63e6' : '#c4dbff');
    }
    g.textAlign = 'start';
  });
}

let on = null, // the meeting being shown
  drawn = '', // what the picture holds now, and the picture itself: a newly loaded screen gets its own
  drawnOn = null,
  nextAt = 0;
function showOnTv(m) {
  on = m || null;
  nextAt = 0;
}
// every frame, from the loop: true when it painted. It asks before the desks do: at a low frame rate one of those is always due
function updateTv(now) {
  if (!G.tvTex || now < nextAt) return false;
  nextAt = now + 500;
  let key = '',
    speaking = null,
    secs = null,
    beat = 0;
  if (on) {
    speaking = on.who.find(id => chars[id] && clock() < chars[id].talkUntil) || null;
    beat = Math.floor(now / 500);
    if (on.since) secs = Math.max(0, Math.floor((Date.now() - on.since) / 1000));
    key = JSON.stringify([on, speaking, secs, beat % 6]);
  }
  if (key === drawn && G.tvTex === drawnOn) return false;
  const t = otherSide(G.tvTex);
  drawn = key;
  drawnOn = G.tvTex = t;
  const { g, c } = t;
  g.save();
  ribbons(g, c.width, c.height);
  if (on) {
    g.scale(c.width / W, c.height / H);
    meetingPicture(g, on, speaking, secs, beat);
  }
  g.restore();
  t.tex.needsUpdate = true;
  G.tvShow(t);
  return true;
}

export { showOnTv, updateTv };
