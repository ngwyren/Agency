/* Each person's computer screen, drawn on a canvas, showing what they are really doing:
     working   the program or web site they have open, with what is in it (programs.js, screen-apps.js), or the text they are
               writing as it streams in. A site they browse is the real one, capture by capture as they scroll and move on
     done, error, waiting on you: a banner over what they wrote
     at desk   what they last worked on, still open; nothing worked on yet: the clock
     away      the lock screen, with the time
   Nothing on a screen is made up, and nothing stands in for it: with no work there is none on the screen. The picture is
   laid straight across the screen as seen from the person's chair, so an office file's own UVs do not matter; a screen that
   is a whole monitor model rather than a flat panel keeps a plain glow by state. Repainted only when what is shown changes
   (twice a second at most while it moves). */
import { chars } from './characters.js';
import { G, T } from './core.js';
import { studioHues } from './studio.js';
import { seatOf } from './errands.js';
import { freshness, otherSide, turned } from './fresh.js';
import { FONT, ctex } from './materials.js';
import { GLIDE, VIEWS, badge, programOf, programWindow } from './programs.js';
import { APPS, H, W, arr, fit, picture, pictures } from './screen-apps.js';
import { clamp } from '../lib/util.js';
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
const PAINT = { ...APPS, ...VIEWS };
const open = {}, // what is open on each computer: { text, file } being written, or a program and what is in it: { v, key, t0 };
  // of captures, also which one is looked at and since when: { step, since }
  busy = {}, // who is at work, as last heard
  shown = {}; // the last picture's signature, per person

// the text being written, and the name of the piece: set by the task runner as it streams, or by the chat
function screenText(id, t, file) {
  open[id] = { text: String(t || ''), file };
  paintScreen(id, performance.now());
}
// the program they have open and what is in it; the same again changes nothing, so typing goes on
function screenApp(id, v) {
  const key = JSON.stringify(v),
    was = open[id];
  if (!v || !Object.hasOwn(PAINT, v.kind) || (was && was.key === key)) return;
  const old = was && was.v && was.v.kind === v.kind ? was : null,
    now = performance.now();
  open[id] = { v, key, t0: old && v.kind === 'edit' ? old.t0 : now }; // an edit plays on when a take is swapped
  const steps = arr(v.steps);
  if (v.kind === 'shot' && steps.length) {
    // more of the same browsing: it goes on from the capture on the screen. Work already handed in rests on its last one
    const at = old && old.step >= 0 ? steps.findIndex(s => s && s.pic === old.v.steps[old.step].pic) : -1;
    Object.assign(open[id], at < 0 ? { step: busy[id] ? 0 : steps.length - 1, since: now } : { step: at, since: old.since });
  }
  paintScreen(id, performance.now());
}
// new work starts with a clean screen; work handed in stays open on it
function screenMode(id, st) {
  if (working(st) && !busy[id]) delete open[id];
  busy[id] = working(st);
  paintScreen(id, performance.now());
}
// is there anything of theirs on the screen to go over again?
const hasWork = id => !!open[id];

// the canvas the next picture goes on: not the one being looked at (fresh.js)
const nextSide = id => (G.screenTex[id] = G.screenTex[id] ? otherSide(G.screenTex[id]) : ctex(W * SHARP, H * SHARP, () => {}));
let freshOf = null; // one for all screens, so they share a shader
// the window's bar: the program it is and the file in it, if named
function chrome(g, title, hue, v) {
  const P = programOf(v);
  if (P && P.look) return programWindow(g, P, v.file);
  g.fillStyle = '#0e1626';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#18233a';
  g.fillRect(0, 0, W, 20);
  g.fillStyle = hue;
  g.fillRect(0, 0, 3, 20);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
    g.fillStyle = c;
    g.beginPath();
    g.arc(12 + i * 7.5, 10, 2.2, 0, Math.PI * 2);
    g.fill();
  });
  if (P) badge(g, P, 38, 5, 10);
  g.font = `600 8px ${FONT}`;
  g.fillStyle = '#c9d6f2';
  g.fillText(fit(g, P ? [P.name, v.file].filter(Boolean).join(' · ') : title, W - 76), P ? 53 : 38, 12.9);
}
// writing: the window's bar, then the last lines of what is being written (or, gone over again, those `up` lines before)
function writing(g, title, hue, t, cursor, rows, up = 0) {
  chrome(g, title, hue);
  g.font = `500 8.6px ${FONT}`;
  g.fillStyle = '#d8e2ff';
  const all = t
      .replace(/[#*`>|_]+/g, ' ')
      .split('\n')
      .map(l => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean),
    more = Math.max(0, all.length - rows),
    from = more && more - (up % (more + 1)),
    lines = all.slice(from, from + rows).map(l => fit(g, l, W - 28));
  lines.forEach((l, i) => g.fillText(l, 14, 37 + i * 14));
  if (!cursor) return;
  const last = lines[lines.length - 1] || '';
  g.fillRect(14 + g.measureText(last).width + 1.5, 37 + Math.max(0, lines.length - 1) * 14 - 7.4, 1.3, 9);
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
  g.font = `300 62px ${FONT}`;
  g.fillStyle = '#eef3ff';
  g.fillText(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, W / 2, 138);
  g.font = `500 13px ${FONT}`;
  g.fillStyle = '#b9c6e4';
  g.fillText(id, W / 2, 166);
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

/* Browsing, shown as it went: each capture for as long as it was really looked at (within what an eye can follow, and less
   when many are waiting), the next one once its picture is there. The last one stays: that is what is open now. */
function browse(o, now) {
  const steps = o.v.steps,
    left = steps.length - 1 - o.step;
  if (left <= 0) return;
  const ms = clamp((+(steps[o.step] || {}).s || 4) * 1000, 1500, 9000) / (left > 3 ? 2 : 1),
    past = now - o.since;
  if (past < ms || (!picture((steps[o.step + 1] || {}).pic) && past < ms + 5000)) return;
  o.step++;
  o.since = now;
}
const gliding = (id, now) => !!open[id] && open[id].step > 0 && now - open[id].since < GLIDE;

// what the screen should show now, as a signature (repaint when it changes) and a painter
const TURN = 3800; // ms a reader stays on a part of a page before moving on
function view(id, now) {
  const c = chars[id],
    st = c ? c.st : 'idle',
    at = working(st),
    has = open[id],
    hue = screenHue(id),
    blink = Math.floor(now / 530) % 2 === 0;
  const away = c && (c.spot !== 'desk' || (c.path && c.dest && c.dest.spot !== 'desk')) && !at;
  if ((away && st !== 'done' && st !== 'error') || (!has && !at))
    return [
      `l|${st}|${new Date().getMinutes()}`,
      g => {
        lock(g, id);
        banner(g, st);
      },
    ];
  // with no task: gone over again when they choose to (life.js)
  const act = c && c.life ? c.life.act : null,
    again = !at && act && act.name === 'reread' ? Math.floor((now - act.t0) / TURN) : 0;
  if (has && has.step >= 0) {
    const n = has.v.steps.length;
    if (at || st === 'done') browse(has, now);
    const step = again ? (has.step + again) % n : has.step,
      since = again ? GLIDE : Math.min(GLIDE, Math.floor((now - has.since) / 30) * 30);
    return [
      `s|${st}|${has.t0}|${step}|${since}|${pictures.came}`,
      g => {
        PAINT[has.v.kind](g, has.v, 1e5, hue, since, step);
        if (st === 'error') banner(g, st);
      },
    ];
  }
  if (has && has.v) {
    const { v, t0 } = has,
      all = has.key.length * 2 + 200, // more letters than there are in it: once typed, nothing is painted again for them
      typed = at ? Math.min(all, Math.floor(((now - t0) * TYPED) / 1000)) : all,
      turn = at ? Math.floor(Math.max(0, now - t0 - 2000) / TURN) : again,
      live = at || st === 'done',
      clock = live ? now : 0, // a video left open stands still
      tick = !live ? '' : v.kind === 'edit' ? Math.floor(now / 250) : v.kind === 'script' || v.kind === 'terminal' ? blink : '';
    return [
      `v|${st}|${t0}|${typed}|${turn}|${tick}|${pictures.came}`,
      g => {
        if (Object.hasOwn(APPS, v.kind)) chrome(g, SCREENS[id] || id, hue, v);
        PAINT[v.kind](g, v, typed, hue, clock, turn);
        if (st === 'error') banner(g, st);
      },
    ];
  }
  const { text = '', file } = has || {},
    title = file || SCREENS[id] || id;
  return [
    `w|${st}|${title}|${text.length}|${text.slice(-24)}|${at && blink}|${again}`,
    g => {
      writing(g, title, hue, text, at && blink, at || !BANNER[st] ? 16 : 14, again * 11);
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
  if (shown[id] === sig && m.material.emissiveMap) return;
  shown[id] = sig;
  const t = nextSide(id),
    was = m.material.emissiveMap;
  t.g.setTransform(SHARP, 0, 0, SHARP, 0, 0);
  t.g.clearRect(0, 0, W, H);
  draw(t.g);
  t.tex.needsUpdate = true;
  m.material.emissiveMap = t.tex;
  m.material.before = was || t.tex;
  turned(m.material);
  if (!m.material.freshNode) {
    // dark glass that gives its own light and is not lit like paper: its greys and pale letters stay apart from its white
    m.material.map = null;
    m.material.freshNode = freshOf ||= freshness(
      T.TSL.materialReference('emissiveMap', 'texture'),
      T.TSL.materialReference('before', 'texture'),
    );
    m.material.color.set(0x05070c);
    m.material.emissive.setRGB(0.98, 1, 1.026); // white in the end: the picture's grade is a touch warm (pipeline.js)
    m.material.emissiveIntensity = 0.88;
    m.material.needsUpdate = true;
  }
}
/* every frame: a screen whose picture has moved on (a new minute, the cursor, a scroll), at most twice a second each and one
   screen a frame: all of them drawn and sent to the GPU in the same frame made that frame longer than its neighbours */
const nextAt = {},
  TYPED = 26; // letters a second, in a program from the chat
const playing = id => open[id] && open[id].v && open[id].v.kind === 'edit' && busy[id];
function updateScreens(now) {
  let due = null; // the one that has waited longest
  for (const id in G.screens) if (due === null || (nextAt[id] || 0) < (nextAt[due] || 0)) due = id;
  if (due === null || now < (nextAt[due] || 0)) return;
  paintScreen(due, now);
  nextAt[due] = now + (gliding(due, now) ? 30 : playing(due) ? 250 : 500); // a video being cut plays at four frames a second
}
export { hasWork, screenApp, screenMode, screenText, updateScreens };
