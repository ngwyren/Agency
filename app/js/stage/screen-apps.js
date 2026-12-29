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
   frames (`reel`: { url, cols, rows, count, secs }), an asset of this artifact. Everything is drawn in a space of W by H. */
import { FONT } from './materials.js';

const W = 320,
  H = 180;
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
  const take = typist(n);
  block(g, 8, 27, W - 16, 15, '#1a253c', 7);
  font(g, 9);
  put(g, fit(g, take(say(v.q)), W - 46), 26, 37.5, INK);
  g.strokeStyle = DIM;
  g.beginPath();
  g.arc(17, 34, 3, 0, 7);
  g.moveTo(19.4, 36.4);
  g.lineTo(21.5, 38.5);
  g.stroke();
  let y = 55;
  for (const [title, from] of arr(v.hits).slice(0, 4)) {
    const t = take(say(title));
    if (!t) break;
    font(g, 9.5, 600);
    put(g, fit(g, t, 186), 12, y, '#8fb3ff');
    font(g, 7.5);
    put(g, fit(g, say(from), 186), 12, y + 10, '#6fcf97');
    bar(g, 12, y + 14, 170, 'rgba(160,172,196,.28)');
    y += 31;
  }
  block(g, 208, 48, 104, 124, PANE, 5);
  block(g, 208, 48, 3, 124, hue, 1);
  font(g, 8.5, 700);
  put(g, 'Ghi chú', 218, 61, INK);
  font(g, 8);
  y = 74;
  for (const line of arr(v.notes).slice(0, 6)) {
    const t = take(say(line));
    if (!t) break;
    for (const l of wrap(g, t, 88, 3)) {
      if (y > 168) return;
      put(g, l, 218, y, '#b9c6e4');
      y += 10.5;
    }
    y += 4;
  }
}

function ideas(g, v, n, hue) {
  const take = typist(n),
    X = [8, 26, 128, 286];
  block(g, 6, 27, W - 12, 15, '#1b2742', 2);
  font(g, 8.5, 700);
  ['#', 'Ý tưởng', 'Câu mở đầu (3 giây)', 'Điểm'].forEach((t, i) => put(g, t, X[i] + 2, 37.5, '#cfdaf5'));
  arr(v.rows)
    .slice(0, 5)
    .forEach(([idea, hook, score], i) => {
      const y = 45 + i * 26,
        a = take(say(idea)),
        b = take(say(hook));
      block(g, 6, y, W - 12, 24, i === v.pick && b ? '#1d3568' : i % 2 ? '#111a2c' : '#0f1828', 2);
      if (!a) return;
      font(g, 8.5, 600);
      put(g, i === v.pick && b ? '★' : String(i + 1), X[0] + 2, y + 14, i === v.pick ? '#ffd166' : DIM);
      font(g, 8, 600);
      wrap(g, a, 96, 2).forEach((l, k) => put(g, l, X[1] + 2, y + 10 + k * 10, INK));
      font(g, 8);
      wrap(g, b, 152, 2).forEach((l, k) => put(g, l, X[2] + 2, y + 10 + k * 10, '#b9c6e4'));
      if (b.length < say(hook).length) return;
      font(g, 9, 700);
      put(g, say(score), X[3] + 4, y + 15, hue);
    });
}

function script(g, v, n, hue, now) {
  const take = typist(n);
  g.fillStyle = '#141e31';
  g.fillRect(0, 22, W, H - 22);
  block(g, 14, 27, W - 28, H, '#f2f5fc', 3);
  g.save();
  g.beginPath();
  g.rect(14, 27, W - 28, H - 27);
  g.clip();
  // laid out first, then scrolled so that the line being typed is in view
  const lines = [];
  let y = 42,
    pen = null;
  font(g, 10, 700);
  lines.push([take(say(v.title)), 24, y, '#16213a', 10, 700]);
  y += 15;
  for (const [t, said, shown] of arr(v.rows).slice(0, 12)) {
    const a = take(say(said)),
      b = take(say(shown));
    if (!a) break;
    lines.push([say(t), 24, y, hue, 8, 700]);
    font(g, 9, 500);
    const w = wrap(g, a, 168, 4);
    w.forEach((l, k) => lines.push([l, 62, y + k * 11, '#22304e', 9, 500]));
    pen = [62 + g.measureText(w[w.length - 1]).width + 2, y + (w.length - 1) * 11];
    font(g, 7.5, 600);
    wrap(g, b, 62, 3).forEach((l, k) => lines.push([l, 240, y + k * 9, '#6b7a99', 7.5, 600]));
    y += Math.max(w.length * 11, 18) + 6;
  }
  const up = Math.max(0, (pen ? pen[1] : 0) - (H - 26));
  for (const [t, x, at, c, px, weight] of lines) {
    if (at - up < 30 || at - up > H + 8) continue;
    font(g, px, weight);
    put(g, t, x, at - up, c);
  }
  if (pen && now % 1060 < 530) block(g, pen[0], pen[1] - up - 8, 1.4, 10, hue, 0);
  g.restore();
}

function story(g, v, n, hue) {
  const take = typist(n);
  arr(v.shots)
    .slice(0, 6)
    .forEach(([sec, what, at], i) => {
      const x = 7 + (i % 3) * 103,
        y = 27 + Math.floor(i / 3) * 76,
        t = take(say(what));
      block(g, x, y, 99, 72, PANE, 4);
      if (!t) return;
      block(g, x + 4, y + 4, 36, 64, '#eaf0ff', 2);
      if (!frame(g, v.reel, +at || 0, x + 4, y + 4, 36, 64)) {
        // not rendered yet: a pencilled frame
        g.strokeStyle = '#9fb2dd';
        g.lineWidth = 1;
        g.strokeRect(x + 10, y + 26, 24, 14);
        bar(g, x + 11, y + 48, 22, '#c3d0ee');
      }
      font(g, 8, 700);
      put(g, fit(g, `${i + 1} · ${say(sec)}`, 52), x + 44, y + 13, hue);
      font(g, 7.5);
      wrap(g, t, 51, 5).forEach((l, k) => put(g, l, x + 44, y + 24 + k * 9.5, '#c9d6f2'));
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
  block(g, 6, 26, 84, 88, k.pane, 4);
  font(g, 8, 700);
  put(g, k.bin, 12, 37, INK);
  font(g, 7.5);
  clips.slice(0, 7).forEach(([name, from, to], i) => {
    const on = at >= from && at < to;
    if (on) block(g, 9, 41.5 + i * 10, 78, 10, k.on, 2);
    put(g, fit(g, say(name), 70), 13, 49 + i * 10, on ? INK : DIM);
  });
  // the picture
  block(g, 94, 26, 132, 88, '#05080f', 4);
  if (!frame(g, v.reel, at, 136, 27, 48.4, 86)) {
    font(g, 8);
    g.textAlign = 'center';
    put(g, say(v.note), 160, 73, DIM);
    g.textAlign = 'start';
  }
  // what is said now, and the time
  block(g, 230, 26, 84, 88, k.pane, 4);
  font(g, 8, 700);
  put(g, k.text, 236, 37, INK);
  const word = words.find(([, a, b]) => at >= a && at < b);
  font(g, 9, 600);
  if (word) wrap(g, say(word[0]), 72, 4).forEach((l, k) => put(g, l, 236, 52 + k * 12, '#ffffff'));
  font(g, 9, 700);
  put(g, `00:${String(Math.floor(at)).padStart(2, '0')} / 00:${String(Math.round(secs)).padStart(2, '0')}`, 236, 107, hue);
  // the timeline: picture, captions, voice, music
  const X = 26,
    px = (W - X - 8) / secs;
  block(g, 6, 117, W - 12, 59, k.pane, 4);
  font(g, 6.5);
  for (let s = 0; s < secs - 1; s += 5) put(g, s + 's', X + s * px, 124, DIM);
  [
    [k.rows[0], 127],
    [k.rows[1], 142],
    [k.rows[2], 154],
    [k.rows[3], 166],
  ].forEach(([t, y]) => put(g, t, 11, y + 7, DIM));
  clips.forEach(([name, a, b], i) => {
    block(g, X + a * px, 127, Math.max(2, (b - a) * px - 1), 13, i % 2 ? '#2f5bff' : '#4f77ff', 2);
    put(g, fit(g, say(name), (b - a) * px - 5), X + a * px + 2, 135.5, '#ffffff');
  });
  words.forEach(([, a, b]) => block(g, X + a * px, 142, Math.max(1.5, (b - a) * px - 0.7), 9, '#f2a600', 1.5));
  g.fillStyle = '#27c281';
  arr(v.wave)
    .slice(0, 160)
    .forEach((h, i, all) => {
      const t = Math.min(1, Math.max(0.06, +h || 0)) * 9;
      g.fillRect(X + (i / all.length) * secs * px, 158.5 - t / 2, 1.2, t);
    });
  if (v.music) block(g, X, 166, secs * px, 7, '#7a5cff', 1.5);
  g.fillStyle = '#ff5f57';
  g.fillRect(X + at * px - 0.5, 119, 1.2, 56);
}

const APPS = { research, ideas, script, story, edit };

export { APPS, H, W, arr, block, fit, font, picture, pictures, put, say, typist, wrap };
