/* The programs on people's computers while they work on a video for the chat: what is on each comes from the task's own
   record (data/chat.js), so a screen shows the thing being made, not a stand-in for it.
     research  a search page: what was looked up, what was found and where, the notes taken from it
     ideas     a sheet of ideas with their opening lines and scores, the chosen one marked
     script    the script's table: seconds, the words spoken, the words on screen
     story     the storyboard: one upright frame per shot, with its seconds and what happens
     edit      a video editor: clips, the picture playing, and the timeline with captions, voice and music
   Named programs and web sites (Photoshop, Pinterest…) are in programs.js. Any of these can name the program it is open in
   (`app`, `file`), which then stands in the window's bar.
   Words appear as if typed: `n` is how many letters have been so far. Pictures come from one sheet of the video's own
   frames (`reel`: { url, cols, rows, count, secs }), an asset of this artifact. Everything is drawn in a space of W by H: a
   desk's screen is one of 1280 by 720 points, so a unit is 2 2/3 of them, and what is on it has the size it would have there. */
import { FONT } from './materials.js';

const W = 480,
  H = 270;
const INK = '#dfe8ff',
  DIM = '#8796b6',
  PANE = '#121b2e';
const bar = (g, x, y, w, c = 'rgba(160,172,196,.55)') => {
  g.fillStyle = c;
  g.beginPath();
  g.roundRect(x, y, Math.max(6, w), 5, 2.5);
  g.fill();
};
const fit = (g, s, w) => {
  if (g.measureText(s).width <= w) return s;
  while (s.length > 1 && g.measureText(s + '…').width > w) s = s.slice(0, -1);
  return s + '…';
};
const arr = v => (Array.isArray(v) ? v : []);
const say = v => (v == null ? '' : String(v)).slice(0, 220);
const font = (g, px, weight = 500) => (g.font = `${weight} ${px}px ${FONT}`);
const block = (g, x, y, w, h, c, r = 3) => {
  g.fillStyle = c;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
};
const put = (g, s, x, y, c) => {
  g.fillStyle = c;
  g.fillText(s, x, y);
};
// the letters typed so far, handed out in reading order: take(s) gives the part of s that is there already
function typist(n) {
  let left = n;
  return s => {
    const got = s.slice(0, Math.max(0, Math.floor(left)));
    left -= s.length + 4;
    return got;
  };
}
function wrap(g, s, w, max) {
  const out = [''];
  for (const word of s.split(/\s+/)) {
    const line = out[out.length - 1],
      next = line ? line + ' ' + word : word;
    if (g.measureText(next).width <= w || !line) out[out.length - 1] = next;
    else out.push(word);
  }
  if (out.length > max) {
    out.length = max;
    out[max - 1] = fit(g, out[max - 1] + ' …', w);
  }
  return out;
}

// a picture of this artifact, fetched once; null until it is there. pictures.came counts those that have come, so that a
// screen showing one is painted again
const pictures = { of: {}, came: 0 };
function picture(url) {
  if (typeof url !== 'string' || !/^\/_blob\/[0-9a-f]{16,64}$/.test(url)) return null;
  let img = pictures.of[url];
  if (!img) {
    img = pictures.of[url] = document.createElement('img');
    img.decoding = 'async';
    img.onload = () => pictures.came++;
    img.src = url;
  }
  return img.complete && img.naturalWidth ? img : null;
}
// the frame at this second, drawn upright at x, y; false while there is no picture
function frame(g, reel, sec, x, y, w, h) {
  const img = picture(reel && reel.url);
  if (!img) return false;
  const cols = Math.max(1, reel.cols | 0),
    rows = Math.max(1, reel.rows | 0),
    count = Math.max(1, reel.count | 0),
    i = Math.min(count - 1, Math.max(0, Math.floor((sec / (reel.secs || 1)) * count))),
    fw = img.naturalWidth / cols,
    fh = img.naturalHeight / rows;
  g.drawImage(img, (i % cols) * fw, Math.floor(i / cols) * fh, fw, fh, x, y, w, h);
  return true;
}

function research(g, v, n, hue) {
  const take = typist(n),
    X = W - 150, // the notes' own column
    w = X - 30;
  block(g, 8, 27, W - 16, 14, '#1a253c', 7);
  font(g, 8);
  put(g, fit(g, take(say(v.q)), W - 46), 26, 36.8, INK);
  g.strokeStyle = DIM;
  g.beginPath();
  g.arc(17, 33.4, 2.8, 0, 7);
  g.moveTo(19.2, 35.6);
  g.lineTo(21.2, 37.6);
  g.stroke();
  let y = 58;
  for (const [title, from] of arr(v.hits).slice(0, 7)) {
    const t = take(say(title));
    if (!t) break;
    font(g, 8.4, 600);
    put(g, fit(g, t, w), 14, y, '#8fb3ff');
    font(g, 6.6);
    put(g, fit(g, say(from), w), 14, y + 9.4, '#6fcf97');
    y += 27;
  }
  block(g, X, 48, 142, H - 56, PANE, 5);
  block(g, X, 48, 3, H - 56, hue, 1);
  font(g, 7.8, 700);
  put(g, 'Ghi chú', X + 11, 61, INK);
  font(g, 7.2);
  y = 74;
  for (const line of arr(v.notes).slice(0, 10)) {
    const t = take(say(line));
    if (!t) break;
    for (const l of wrap(g, t, 122, 4)) {
      if (y > H - 14) return;
      put(g, l, X + 11, y, '#b9c6e4');
      y += 9.8;
    }
    y += 4;
  }
}

function ideas(g, v, n, hue) {
  const take = typist(n),
    X = [8, 28, 178, W - 38];
  block(g, 6, 27, W - 12, 14, '#1b2742', 2);
  font(g, 7.6, 700);
  ['#', 'Ý tưởng', 'Câu mở đầu (3 giây)', 'Điểm'].forEach((t, i) => put(g, t, X[i] + 2, 36.8, '#cfdaf5'));
  arr(v.rows)
    .slice(0, 8)
    .forEach(([idea, hook, score], i) => {
      const y = 44 + i * 27,
        a = take(say(idea)),
        b = take(say(hook));
      block(g, 6, y, W - 12, 25, i === v.pick && b ? '#1d3568' : i % 2 ? '#111a2c' : '#0f1828', 2);
      if (!a) return;
      font(g, 7.8, 600);
      put(g, i === v.pick && b ? '★' : String(i + 1), X[0] + 2, y + 15, i === v.pick ? '#ffd166' : DIM);
      font(g, 7.6, 600);
      wrap(g, a, 140, 2).forEach((l, k) => put(g, l, X[1] + 2, y + 10.5 + k * 10, INK));
      font(g, 7.6);
      wrap(g, b, X[3] - X[2] - 12, 2).forEach((l, k) => put(g, l, X[2] + 2, y + 10.5 + k * 10, '#b9c6e4'));
      if (b.length < say(hook).length) return;
      font(g, 8.2, 700);
      put(g, say(score), X[3] + 4, y + 15.5, hue);
    });
}

function script(g, v, n, hue, now) {
  const take = typist(n);
  g.fillStyle = '#141e31';
  g.fillRect(0, 22, W, H - 22);
  const X = 36, // the sheet, in the middle of the window
    w = W - 2 * X;
  block(g, X, 29, w, H, '#f2f5fc', 3);
  g.save();
  g.beginPath();
  g.rect(X, 29, w, H - 29);
  g.clip();
  // laid out first, then scrolled so that the line being typed is in view
  const lines = [];
  let y = 47,
    pen = null;
  font(g, 10, 700);
  lines.push([take(say(v.title)), X + 14, y, '#16213a', 10, 700]);
  y += 17;
  for (const [t, said, shown] of arr(v.rows).slice(0, 12)) {
    const a = take(say(said)),
      b = take(say(shown));
    if (!a) break;
    lines.push([say(t), X + 14, y, hue, 7.2, 700]);
    font(g, 8, 500);
    const words = wrap(g, a, 220, 4);
    words.forEach((l, k) => lines.push([l, X + 52, y + k * 10.4, '#22304e', 8, 500]));
    pen = [X + 52 + g.measureText(words[words.length - 1]).width + 2, y + (words.length - 1) * 10.4];
    font(g, 7, 600);
    wrap(g, b, 112, 3).forEach((l, k) => lines.push([l, X + 286, y + k * 9, '#6b7a99', 7, 600]));
    y += Math.max(words.length * 10.4, 12) + 6;
  }
  const up = Math.max(0, (pen ? pen[1] : 0) - (H - 26));
  for (const [t, x, at, c, px, weight] of lines) {
    if (at - up < 34 || at - up > H + 8) continue;
    font(g, px, weight);
    put(g, t, x, at - up, c);
  }
  if (pen && now % 1060 < 530) block(g, pen[0], pen[1] - up - 7, 1.2, 9, hue, 0);
  g.restore();
}

function story(g, v, n, hue) {
  const take = typist(n);
  arr(v.shots)
    .slice(0, 6)
    .forEach(([sec, what, at], i) => {
      const x = 8 + (i % 3) * 156,
        y = 28 + Math.floor(i / 3) * 120,
        t = take(say(what));
      block(g, x, y, 152, 116, PANE, 4);
      if (!t) return;
      block(g, x + 5, y + 5, 59.6, 106, '#eaf0ff', 2);
      if (!frame(g, v.reel, +at || 0, x + 5, y + 5, 59.6, 106)) {
        // not rendered yet: a pencilled frame
        g.strokeStyle = '#9fb2dd';
        g.lineWidth = 1;
        g.strokeRect(x + 16, y + 42, 38, 24);
        bar(g, x + 17, y + 78, 36, '#c3d0ee');
      }
      font(g, 7.8, 700);
      put(g, fit(g, `${i + 1} · ${say(sec)}`, 78), x + 70, y + 14, hue);
      font(g, 7.2);
      wrap(g, t, 78, 9).forEach((l, k) => put(g, l, x + 70, y + 26 + k * 9.6, '#c9d6f2'));
    });
}

const OURS = { pane: PANE, on: '#24324f', bin: 'Cảnh', text: 'Phụ đề', rows: ['V', 'T', 'A', 'M'] },
  CUT = { pane: '#232323', on: '#3d4a78', bin: 'Project', text: 'Text', rows: ['V1', 'C1', 'A1', 'A2'] };
function edit(g, v, n, hue, now) {
  const secs = Math.max(1, +v.secs || 30),
    at = (now / 1000) % secs,
    clips = arr(v.clips).slice(0, 10),
    words = arr(v.words).slice(0, 60),
    k = v.app ? CUT : OURS; // in a program with a name: its greys and its own words
  // the bin
  block(g, 6, 27, 112, 136, k.pane, 4);
  font(g, 7.4, 700);
  put(g, k.bin, 13, 38.5, INK);
  font(g, 7);
  clips.forEach(([name, from, to], i) => {
    const on = at >= from && at < to;
    if (on) block(g, 9, 44 + i * 11, 106, 11, k.on, 2);
    put(g, fit(g, say(name), 96), 14, 51.8 + i * 11, on ? INK : DIM);
  });
  // the picture
  block(g, 122, 27, 236, 136, '#05080f', 4);
  if (!frame(g, v.reel, at, 202.6, 28.5, 74.8, 133)) {
    font(g, 7.4);
    g.textAlign = 'center';
    put(g, say(v.note), 240, 98, DIM);
    g.textAlign = 'start';
  }
  // what is said now, and the time
  block(g, 362, 27, 112, 136, k.pane, 4);
  font(g, 7.4, 700);
  put(g, k.text, 369, 38.5, INK);
  const word = words.find(([, a, b]) => at >= a && at < b);
  font(g, 8.4, 600);
  if (word) wrap(g, say(word[0]), 98, 6).forEach((l, k) => put(g, l, 369, 54 + k * 11.5, '#ffffff'));
  font(g, 8, 700);
  put(g, `00:${String(Math.floor(at)).padStart(2, '0')} / 00:${String(Math.round(secs)).padStart(2, '0')}`, 369, 155, hue);
  // the timeline: picture, captions, voice, music
  const X = 30,
    px = (W - X - 10) / secs;
  block(g, 6, 167, W - 12, 97, k.pane, 4);
  font(g, 6);
  for (let s = 0; s < secs - 1; s += 5) put(g, s + 's', X + s * px, 176, DIM);
  [
    [k.rows[0], 193],
    [k.rows[1], 215],
    [k.rows[2], 233],
    [k.rows[3], 252],
  ].forEach(([t, y]) => put(g, t, 12, y, DIM));
  clips.forEach(([name, a, b], i) => {
    block(g, X + a * px, 180, Math.max(2, (b - a) * px - 1), 22, i % 2 ? '#2f5bff' : '#4f77ff', 2);
    put(g, fit(g, say(name), (b - a) * px - 6), X + a * px + 3, 193, '#ffffff');
  });
  words.forEach(([, a, b]) => block(g, X + a * px, 206, Math.max(1.5, (b - a) * px - 0.7), 13, '#f2a600', 1.5));
  g.fillStyle = '#27c281';
  arr(v.wave)
    .slice(0, 160)
    .forEach((h, i, all) => {
      const t = Math.min(1, Math.max(0.06, +h || 0)) * 15;
      g.fillRect(X + (i / all.length) * secs * px, 231 - t / 2, 1.8, t);
    });
  if (v.music) block(g, X, 243, secs * px, 13, '#7a5cff', 1.5);
  g.fillStyle = '#ff5f57';
  g.fillRect(X + at * px - 0.5, 170, 1.1, 92);
}

const APPS = { research, ideas, script, story, edit };

export { APPS, H, W, arr, block, fit, font, picture, pictures, put, say, typist, wrap };
