/* Each person's computer screen, drawn on a canvas, showing what they are doing right now, as in a real office:
     working   the app their work lives in (team/life.js SCREENS) with the text they are writing as it streams in
     on a video for the chat: the program itself, with what they are making in it (screen-apps.js)
     research  a browser or document open on one of their kinds of work, scrolling as they read
     at desk   the app's own view, the cursor blinking
     away      the lock screen, with the time
     done, error, waiting on you: a banner over the app (over what they wrote, when they have just handed it in)
   Nothing on a screen is made up: the text is what the team member is writing; everything else is the name of a kind of
   work or a grey placeholder line. The picture is laid straight across the screen as seen from the person's chair, so an
   office file's own UVs do not matter; a screen that is a whole monitor model rather than a flat panel keeps a plain glow
   by state. Repainted only when what is shown changes (twice a second at most while it moves). */
import { chars } from './characters.js';
import { G, T } from './core.js';
import { studioHues } from './studio.js';
import { seatOf } from './errands.js';
import { FONT, ctex } from './materials.js';
import { APPS, H, W, bar, fit } from './screen-apps.js';
import { working } from '../state.js';
import { SCREENS } from '../team/life.js';
import { WHO } from '../team/team.js';

const SHARP = 2; // canvas pixels per unit of W and H: small print reads when you zoom in on a desk
const screenHue = id => (G.cobalt && studioHues[id]) || WHO[id]?.hue || '#2f5bff';
const GLOW = { done: '#0aac23', error: '#dc3c3d', wait: '#f2a600' };
const BANNER = {
  done: ['#0aac23', '✓ Đã nộp kết quả'],
  error: ['#dc3c3d', '! Có lỗi, đang xem lại'],
  wait: ['#f2a600', 'Chờ bạn duyệt'],
};
const text = {}, // what each person is writing (the stream), while they work
  shown = {}, // the last picture's signature, per person
  apps = {}; // the program on it and what is in it, for work from the chat: { v, key, t0 }

// the text being written: set by the task runner as it streams, or by the chat; it stays up while they are done, then goes
function screenText(id, t) {
  text[id] = String(t || '');
  paintScreen(id, performance.now());
}
// the program they have open (screen-apps.js) and what is in it; the same again changes nothing, so typing goes on
function screenApp(id, v) {
  const key = JSON.stringify(v);
  if (!v || !Object.hasOwn(APPS, v.kind) || (apps[id] && apps[id].key === key)) return;
  const same = apps[id] && apps[id].v.kind === v.kind && v.kind === 'edit'; // an edit plays on when a take is swapped
  apps[id] = { v, key, t0: same ? apps[id].t0 : performance.now() };
  paintScreen(id, performance.now());
}
function screenMode(id, st) {
  if (!working(st) && st !== 'done') {
    delete text[id];
    delete apps[id];
  }
  paintScreen(id, performance.now());
}

const tex = id => {
  if (!G.screenTex[id]) {
    G.screenTex[id] = ctex(W * SHARP, H * SHARP, () => {});
    G.screenTex[id].g.scale(SHARP, SHARP);
  }
  return G.screenTex[id];
};
// grey placeholder lines (no words): widths vary by a seed so a page looks like a page
const frac = x => x - Math.floor(x);
const lineW = (seed, i, max) => max * (0.55 + 0.45 * frac(Math.sin(seed * 12.9 + i * 78.2) * 43758.5));
const seedOf = s => [...String(s)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 9973, 7) / 9973;

function chrome(g, id, title, hue) {
  g.fillStyle = '#0e1626';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#18233a';
  g.fillRect(0, 0, W, 22);
  g.fillStyle = hue;
  g.fillRect(0, 0, 4, 22);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
    g.fillStyle = c;
    g.beginPath();
    g.arc(14 + i * 10, 11, 3, 0, Math.PI * 2);
    g.fill();
  });
  g.font = `600 11px ${FONT}`;
  g.fillStyle = '#c9d6f2';
  g.fillText(fit(g, title, W - 60), 48, 15);
}

// the app's own view: placeholders only, the topic names as headings or tabs
function appView(g, id, s, topic, scroll, cursor) {
  const hue = screenHue(id),
    sd = seedOf(topic || s.title);
  chrome(g, id, s.title, hue);
  g.font = `500 10px ${FONT}`;
  if (s.app === 'browser') {
    s.topics.slice(0, 3).forEach((t, i) => {
      const on = t === topic || (!topic && i === 0);
      g.fillStyle = on ? '#24324f' : '#141e31';
      g.fillRect(6 + i * 104, 25, 100, 16);
      g.fillStyle = on ? '#e1e9ff' : '#8796b6';
      g.fillText(fit(g, t, 92), 11 + i * 104, 36);
    });
    g.fillStyle = '#1a253c';
    g.beginPath();
    g.roundRect(8, 45, W - 16, 12, 6);
    g.fill();
    page(g, topic || s.topics[0], sd, 64, scroll, cursor);
  } else if (s.app === 'sheet') {
    const cols = s.cols || [],
      cw = (W - 12) / Math.max(1, cols.length);
    g.fillStyle = '#1b2742';
    g.fillRect(6, 27, W - 12, 15);
    g.fillStyle = '#cfdaf5';
    cols.forEach((c, i) => g.fillText(fit(g, c, cw - 8), 10 + i * cw, 38));
    for (let r = 0; r < 8; r++) {
      const y = 46 + r * 16 - (scroll % 16);
      if (y < 44 || y > H - 8) continue;
      g.fillStyle = r % 2 ? '#111a2c' : '#0f1828';
      g.fillRect(6, y - 2, W - 12, 15);
      cols.forEach((_, i) => bar(g, 10 + i * cw, y + 3, lineW(sd + r, i, cw - 18)));
    }
  } else if (s.app === 'mail') {
    g.fillStyle = '#121b2e';
    g.fillRect(0, 22, 96, H - 22);
    s.topics.forEach((t, i) => {
      g.fillStyle = t === topic || (!topic && i === 0) ? '#e1e9ff' : '#8796b6';
      g.fillText(fit(g, t, 84), 8, 40 + i * 18);
    });
    for (let r = 0; r < 7; r++) {
      const y = 30 + r * 21;
      g.fillStyle = r === 1 ? '#1c2944' : '#0f1828';
      g.fillRect(100, y, W - 106, 18);
      bar(g, 106, y + 4, lineW(sd, r, 70), 'rgba(200,212,236,.6)');
      bar(g, 106, y + 11, lineW(sd + 1, r, 170));
    }
  } else if (s.app === 'crm') {
    const st = s.stages || [],
      cw = (W - 8) / Math.max(1, st.length);
    st.forEach((name, i) => {
      g.fillStyle = '#cfdaf5';
      g.fillText(fit(g, name, cw - 8), 8 + i * cw, 38);
      g.fillStyle = '#121b2e';
      g.fillRect(4 + i * cw, 44, cw - 4, H - 50);
      for (let k = 0; k < 3 - (i % 3 === 2 ? 1 : 0); k++) {
        g.fillStyle = '#1c2944';
        g.fillRect(8 + i * cw, 50 + k * 30, cw - 12, 24);
        bar(g, 12 + i * cw, 56 + k * 30, cw - 28, 'rgba(200,212,236,.55)');
        bar(g, 12 + i * cw, 64 + k * 30, (cw - 24) * 0.6);
      }
    });
  } else {
    // a document: a page with the topic as its heading
    g.fillStyle = '#141e31';
    g.fillRect(0, 22, W, H - 22);
    g.fillStyle = '#e9eef8';
    g.fillRect(34, 28, W - 68, H - 28);
    g.save();
    g.beginPath();
    g.rect(34, 28, W - 68, H - 28);
    g.clip();
    g.font = `700 11px ${FONT}`;
    g.fillStyle = '#1d2a44';
    g.fillText(fit(g, topic || s.topics[0], W - 92), 46, 46 - scroll);
    for (let i = 0; i < 14; i++) {
      const y = 58 + i * 11 - scroll;
      if (y > 30 && y < H - 4) bar(g, 46, y, lineW(sd, i, W - 96), i % 5 === 4 ? 'rgba(0,0,0,0)' : 'rgba(60,72,98,.35)');
    }
    if (cursor) {
      g.fillStyle = hue;
      g.fillRect(46 + lineW(sd, 3, W - 96), 58 + 3 * 11 - scroll - 2, 2, 9);
    }
    g.restore();
  }
}
// a page of a web site being read: a heading (the topic), a picture block and lines
function page(g, topic, sd, y0, scroll, cursor) {
  g.save();
  g.beginPath();
  g.rect(0, y0 - 2, W, H - y0 + 2);
  g.clip();
  g.font = `700 12px ${FONT}`;
  g.fillStyle = '#e1e9ff';
  g.fillText(fit(g, topic, W - 24), 12, y0 + 12 - scroll);
  g.fillStyle = '#1c2944';
  g.fillRect(12, y0 + 20 - scroll, 96, 54);
  for (let i = 0; i < 16; i++) {
    const y = y0 + 22 + i * 10 - scroll,
      x = i < 5 ? 116 : 12;
    bar(g, x, y, lineW(sd, i, W - x - 14));
  }
  if (cursor) {
    g.fillStyle = '#e1e9ff';
    g.fillRect(12, y0 + 22 + 16 * 10 - scroll, 2, 9);
  }
  g.restore();
}
// writing: the app's bar, then the last lines of what is being written
function writing(g, id, s, t, cursor, rows = 7) {
  const hue = screenHue(id);
  chrome(g, id, s.title, hue);
  g.fillStyle = hue;
  g.beginPath();
  g.arc(W - 14, 11, 3.5, 0, Math.PI * 2);
  g.fill();
  g.font = `500 13px ${FONT}`;
  g.fillStyle = '#d8e2ff';
  const lines = t
    .replace(/[#*`>|_]+/g, ' ')
    .split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(-rows)
    .map(l => fit(g, l, W - 24));
  lines.forEach((l, i) => g.fillText(l, 12, 42 + i * 19));
  if (cursor && lines.length) {
    const last = lines[lines.length - 1];
    g.fillRect(12 + g.measureText(last).width + 2, 42 + (lines.length - 1) * 19 - 11, 2, 13);
  }
}
function lock(g, id) {
  const hue = screenHue(id),
    gr = g.createLinearGradient(0, 0, W, H);
  gr.addColorStop(0, '#0b1220');
  gr.addColorStop(1, hue + '55');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  const d = new Date();
  g.textAlign = 'center';
  g.font = `300 44px ${FONT}`;
  g.fillStyle = '#eef3ff';
  g.fillText(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, W / 2, 92);
  g.font = `500 12px ${FONT}`;
  g.fillStyle = '#b9c6e4';
  g.fillText(id, W / 2, 118);
  g.textAlign = 'start';
}
function banner(g, st) {
  const b = BANNER[st];
  if (!b) return;
  g.fillStyle = b[0];
  g.fillRect(0, H - 28, W, 28);
  g.font = `600 13px ${FONT}`;
  g.fillStyle = '#ffffff';
  g.fillText(b[1], 12, H - 9);
}

// what the screen should show now, as a signature (repaint when it changes) and a painter
function view(id, now) {
  const c = chars[id],
    s = SCREENS[id] || { app: 'doc', title: id, topics: [''] },
    st = c ? c.st : 'idle',
    act = c && c.life ? c.life.act : null,
    hue = screenHue(id);
  const blink = Math.floor(now / 530) % 2 === 0;
  if (apps[id] && (working(st) || st === 'done')) {
    const { v, t0 } = apps[id],
      typed = st === 'done' ? 1e5 : Math.min(1e5, Math.floor(((now - t0) * TYPED) / 1000)),
      tick = v.kind === 'edit' ? Math.floor(now / 250) : blink;
    return [
      `v|${st}|${v.kind}|${t0}|${typed}|${tick}`,
      g => {
        chrome(g, id, s.title, hue);
        APPS[v.kind](g, v, typed, hue, now);
      },
    ];
  }
  if (working(st) && text[id])
    return [`w|${text[id].length}|${text[id].slice(-24)}|${blink}`, g => writing(g, id, s, text[id], blink)];
  if (st === 'done' && text[id])
    return [
      `d|${text[id].length}|${text[id].slice(-24)}`,
      g => {
        writing(g, id, s, text[id], false, 6);
        banner(g, st);
      },
    ];
  const away = c && (c.spot !== 'desk' || (c.path && c.dest && c.dest.spot !== 'desk')) && !working(st);
  if (away && st !== 'done' && st !== 'error') return [`l|${new Date().getMinutes()}`, g => lock(g, id)];
  const reading = act && act.name === 'research' && act.topic,
    topic = reading ? act.topic : act && act.topic,
    moving = reading || working(st);
  const scroll = reading ? Math.floor((now - act.t0) / 500) * 2 : 0;
  return [
    `a|${st}|${topic || ''}|${scroll}|${moving && blink}`,
    g => {
      appView(g, id, s, topic, scroll % 60, moving && blink);
      banner(g, st);
    },
  ];
}
/* The screen's picture coordinates, made once per screen: each corner of the panel gets its place on the picture from where
   it lies seen from the chair (right and up), whatever the file's own UVs. False when the mesh is not a flat panel (a
   whole monitor with its frame and stand): a picture laid across that would cover the frame. */
function panel(id, m) {
  if (m.userData.panel !== undefined) return m.userData.panel;
  m.updateWorldMatrix(true, false);
  const pos = m.geometry && m.geometry.attributes.position;
  if (!pos) return (m.userData.panel = false);
  const box = new T.Box3().setFromObject(m),
    c = box.getCenter(new T.Vector3()),
    s = seatOf(id);
  // the panel's facing, from its first triangle, turned toward the chair (the way the person sees it)
  const ix = m.geometry.index,
    v = [0, 1, 2].map(k => new T.Vector3().fromBufferAttribute(pos, ix ? ix.getX(k) : k).applyMatrix4(m.matrixWorld));
  const d = new T.Vector3().crossVectors(v[1].clone().sub(v[0]), v[2].clone().sub(v[0])).normalize();
  if (!(d.lengthSq() > 0.5) || Math.abs(d.y) > 0.9) d.set(c.x - s.x, 0, c.z - s.z);
  if (d.x * (c.x - s.x) + d.z * (c.z - s.z) < 0) d.negate();
  d.normalize(); // into the screen, as the person looks at it
  const right = new T.Vector3().crossVectors(d, new T.Vector3(0, 1, 0)).normalize(),
    up = new T.Vector3().crossVectors(right, d).normalize(),
    p = new T.Vector3(),
    ab = new Float32Array(pos.count * 2);
  let r0 = Infinity,
    r1 = -Infinity,
    u0 = Infinity,
    u1 = -Infinity,
    e0 = Infinity,
    e1 = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).sub(c);
    const a = p.dot(right),
      b = p.dot(up),
      e = p.dot(d);
    ab[i * 2] = a;
    ab[i * 2 + 1] = b;
    r0 = Math.min(r0, a);
    r1 = Math.max(r1, a);
    u0 = Math.min(u0, b);
    u1 = Math.max(u1, b);
    e0 = Math.min(e0, e);
    e1 = Math.max(e1, e);
  }
  const w = r1 - r0,
    h = u1 - u0;
  if (w < 0.05 || h < 0.03 || e1 - e0 > 0.15 * Math.max(w, h)) return (m.userData.panel = false);
  for (let i = 0; i < pos.count; i++) {
    ab[i * 2] = (ab[i * 2] - r0) / w;
    ab[i * 2 + 1] = (ab[i * 2 + 1] - u0) / h;
  }
  const geo = m.geometry.clone(); // the file may share this geometry with other screens
  geo.setAttribute('uv', new T.BufferAttribute(ab, 2));
  m.geometry = geo;
  return (m.userData.panel = true);
}
function paintScreen(id, now) {
  const m = G.screens[id];
  if (!m || !m.material || !m.material.emissive) return;
  if (!panel(id, m)) {
    // not a flat panel: a glow by state, no picture
    const st = chars[id] ? chars[id].st : 'idle';
    m.material.emissive.set(GLOW[st] || (working(st) ? screenHue(id) : '#2a3a5c'));
    m.material.emissiveIntensity = working(st) || GLOW[st] ? 1.1 : 0.6;
    return;
  }
  const [sig, draw] = view(id, now);
  if (shown[id] === sig && m.material.map) return;
  shown[id] = sig;
  const t = tex(id);
  t.g.clearRect(0, 0, W, H);
  draw(t.g);
  t.tex.needsUpdate = true;
  if (m.material.map !== t.tex) {
    m.material.map = t.tex;
    m.material.emissiveMap = t.tex;
    m.material.color.set(0xffffff);
    m.material.emissive.set(0xffffff);
    m.material.emissiveIntensity = 0.9;
    m.material.needsUpdate = true;
  }
}
/* every frame: a screen whose picture has moved on (a new minute, the cursor, a scroll), at most twice a second each and one
   screen a frame: all of them drawn and sent to the GPU in the same frame made that frame longer than its neighbours */
const nextAt = {},
  TYPED = 26; // letters a second, in a program from the chat
function updateScreens(now) {
  let due = null; // the one that has waited longest
  for (const id in G.screens) if (due === null || (nextAt[id] || 0) < (nextAt[due] || 0)) due = id;
  if (due === null || now < (nextAt[due] || 0)) return false;
  nextAt[due] = now + (apps[due] && apps[due].v.kind === 'edit' ? 250 : 500); // a video being cut plays at four frames a second
  paintScreen(due, now);
  return true;
}
export { screenApp, screenMode, screenText, updateScreens };
