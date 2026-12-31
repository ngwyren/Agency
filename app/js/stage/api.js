/* The stage's public calls (listed together at the bottom) and the glue behind them. */
import { REDUCE } from '../lib/util.js';
import { focusOn, layoutView, resetView, rotateView, zoomBy } from './camera.js';
import { chars } from './characters.js';
import { clock } from './clock.js';
import { G, api, people, pinsEl, renderer } from './core.js';
import { flyDoc, handoff } from './effects.js';
import { goHome, goTo, homeOf, meetSpot, seatOf, together } from './errands.js';
import { loadCharacter, resetCharacters } from './gltf-characters.js';
import { DPR_CAP, dpr, gfx, setGfx } from './graphics.js';
import { select } from './input.js';
import { lifeInfo, lifeState } from './life.js';
import { setShadows } from './lighting.js';
import { wake } from './loop.js';
import { MECH, mechValues, resetMech, setAmbient, setMech } from './mechanics.js';
import { loadOffice, useDefaultOffice } from './office.js';
import { inbox } from './particles.js';
import { fitWords, zoneTags } from './pins.js';
import { engine } from './pipeline.js';
import { screenApp, screenMode, screenText } from './screens.js';
import { showOnTv } from './tv.js';
import { ST, STAFF } from '../team/team.js';

// what the office holds and how it draws (the Cảnh 3D sheet and the tests read this)
const stageInfo = () => ({
  name: G.name,
  custom: G.custom,
  tris: G.tris,
  meshes: G.meshes,
  found: G.found.slice(),
  missing: G.missing.slice(),
  chars: Object.values(chars)
    .filter(c => c.model)
    .map(c => c.id),
  shadows: renderer.shadowMap.enabled,
  gfx: {
    mode: gfx.mode,
    tier: engine ? engine.level : engine === false ? -1 : null,
    res: Math.round((dpr / DPR_CAP) * 100),
    fps: Math.round(gfx.fps),
    cpu: Math.round(gfx.work), // ms of processor work a frame
    hz: gfx.screen ? Math.round(1000 / gfx.screen) : 0, // the screen's refresh rate, 0 until known
    held: gfx.cap ? Math.round(1000 / gfx.cap) : 0, // frames a second that lower graphics did not raise (Auto), else 0
    backend: api.backend || '',
  },
  stream: G.stream ? G.stream.stats() : null,
});

// a person's state changed (st: idle, plan, meet, walk, work, review, done, error, wait): name tag, screen
function agent(id, a) {
  const c = chars[id];
  if (!c) return;
  const prev = c.st;
  c.st = a.st;
  if (a.st === 'done' && prev !== 'done') c.cheerUntil = clock() + 1500;
  if (a.st !== prev) c.modeUntil = 0;
  lifeState(id, prev, a.st);
  screenMode(id, a.st);
  c.pin.el.dataset.st = a.st;
  if (a.st !== prev && MECH.emote && !REDUCE) {
    // the name tag pops when the state changes
    const el = c.pin.el;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
    clearTimeout(c.popT);
    c.popT = setTimeout(() => el.classList.remove('pop'), 700);
  }
  c.pin.s.textContent =
    a.st === 'idle' ? '' : a.st === 'work' && a.prog != null ? `${Math.round(a.prog * 100)}%` : ST[a.st] || '';
  c.pin.quest.hidden = a.st !== 'wait';
  const share = a.st === 'done' ? 1 : a.st === 'work' ? a.prog || 0 : 0;
  c.pin.el.style.setProperty('--p', share.toFixed(3));
  c.pin.pc.textContent = a.st === 'work' ? `${Math.round(share * 100)}%` : '';
  wake();
}
/* On the clean base the name tag itself turns into the speech bubble while someone talks, and back when they are done; with the
   whole interface shown it is a bubble of its own above the tag (scene.css shows the one or the other). It bounces both ways:
   out of the tag (talk), shut (bye, with the words still in it), and the tag bounces back (back). */
const SHUT = 340, // as long as talk-close and tag-back in scene.css
  BACK = 520;
function hush(c) {
  const pin = c.pin,
    cl = pin.el.classList;
  pin.bub.classList.remove('on');
  wake();
  const rest = () => (pin.timer = setTimeout(() => cl.remove('back'), BACK));
  if (!cl.contains('talk')) {
    rest(); // told to be quiet while already bouncing back
    return;
  }
  cl.add('bye');
  pin.timer = setTimeout(() => {
    cl.remove('talk', 'bye');
    pin.tx.textContent = '';
    cl.add('back');
    wake();
    rest();
  }, SHUT);
}
// a speech bubble over someone's head (kind: say, think...); ms: how long it stays; to: who it is said to, in a meeting: the
// speaker turns to them (talk.js)
function say(id, text, kind, ms, to) {
  const c = chars[id];
  if (!c) return;
  clearTimeout(c.pin.timer);
  if (!text) {
    hush(c);
    return;
  }
  c.pin.bub.dataset.kind = kind || 'say';
  c.pin.bub.textContent = text;
  c.pin.bub.classList.add('on');
  const talk = (kind || 'say') === 'say';
  c.pin.el.classList.remove('bye', 'back');
  c.pin.el.classList.toggle('talk', talk);
  c.pin.tx.textContent = talk ? text : '';
  if (talk) fitWords(c.pin.tx);
  if (talk) {
    c.talkUntil = clock() + (ms || 2600);
    c.sayText = String(text); // the face mouths these letters (face.js)
    c.sayAt = clock();
    if (to && to !== id && chars[to]) c.heard = to;
  }
  if (ms) c.pin.timer = setTimeout(() => hush(c), ms);
  wake();
}
const cheer = ids => {
  const until = clock() + 1700;
  ids.forEach(id => {
    if (chars[id]) chars[id].cheerUntil = until;
  });
  wake(2400);
};
// a new level (agents/growth.js): said over their head, with a cheer and confetti
const levelUp = (id, level, title) => {
  if (!chars[id]) return;
  say(id, `Lên cấp ${level}: ${title}!`, 'level', 3600);
  cheer([id]);
};
const callHome = () =>
  STAFF.forEach(id => {
    if (chars[id].spot !== 'desk' && chars[id].spot !== 'meet') goHome(id);
  });
// into the meeting room, each to a spot of their own
async function gather(ids) {
  if (!G.office) return;
  const used = [];
  await together(
    ids.map(id => {
      const s = meetSpot(id, used);
      used.push(s);
      return [id, { x: s.x, z: s.z, yaw: s.yaw, sit: s.sit !== false, spot: 'meet' }];
    }),
    MECH.stagger,
  );
}
// everyone back to their desks (home: called with each one as they get there)
const disperse = async (ids, home) => {
  if (G.office)
    await together(
      ids.map(id => [id, homeOf(id)]),
      MECH.stagger * 0.75,
      home,
    );
};
// Michael walks the report to your desk
async function deliver() {
  if (!G.office) return false;
  const s = G.anchors.STAND_Report,
    y = seatOf('You');
  return goTo('Michael', { x: s.x, z: s.z, yaw: Math.atan2(y.x - s.x, y.z - s.z), sit: false, spot: 'report' });
}
const release = () => {
  const d = chars.Michael;
  if (d.spot === 'report' || (d.dest && d.dest.spot === 'report')) goHome('Michael');
};
// the meeting room screen (tv.js: the meeting that is on, or null) and the zone tag
const tv = m => {
  api.lastTv = m;
  showOnTv(m);
  const z = zoneTags.find(p => p.key === 'meet');
  if (z) z.live.textContent = m ? 'Đang họp' : '';
  wake();
};
const boards = vals => {
  api.lastBoards = vals;
  if (G.custom) return;
  G.boards.forEach((b, i) => {
    const v = vals[i] || {};
    b.paint(v.n, v.sub);
  });
  wake();
};
const screenPos = id => {
  const c = chars[id];
  return c && G.office ? { x: c.pin.x, y: c.pin.y, hidden: c.pin.el.hidden } : null;
};

/* While the people's model is still on its way, nobody is shown (nor their name pins): there is nothing else to show. Pins use opacity here: office.js turns their visibility on once an office is in place. */
/* The crew model the app opened with (main.js passes base): "Bỏ nhân vật đã thả" puts it back on everyone, as there are no
   built-in mascots to fall back to any more. A copy of the file is kept, so it does not matter what reading it did to it. */
const baseCrew = [];
async function wearCharacter(buf, name, who, base) {
  const keep = base ? buf.slice(0) : null;
  const r = await loadCharacter(buf, name, who);
  if (keep) baseCrew.push({ buf: keep, name, who });
  return r;
}
async function backToCrew() {
  resetCharacters();
  for (const b of baseCrew) {
    try {
      await loadCharacter(b.buf.slice(0), b.name, b.who);
    } catch (e) {
      console.warn('crew model:', e);
    }
  }
}
function holdPeople(on) {
  people.visible = !on;
  pinsEl.style.opacity = on ? '0' : '';
}

/* The stage's whole public surface: everything the rest of the app may call or set. Callbacks the app sets on it:
   onPick(id) a person was clicked, onFrame() after each frame, hud() the H key, freeRect() the free part of the screen,
   busy (a task is running: nobody wanders off). The stand-in (stub.js) has the same names. */
function installApi() {
  Object.assign(api, {
    // people
    agent,
    say,
    cheer,
    levelUp,
    life: lifeInfo,
    select,
    callHome,
    gather,
    disperse,
    deliver,
    release,
    // things in the office
    screenApp,
    screenText,
    handoff,
    fly: flyDoc,
    inbox,
    tv,
    boards,
    screenPos,
    // camera
    layout: layoutView,
    reset: () => resetView(true),
    rotate: rotateView,
    zoomBy,
    focus: focusOn,
    wake,
    // what is loaded
    useDefault: useDefaultOffice,
    loadOffice,
    loadCharacter: wearCharacter,
    resetCharacters: backToCrew,
    holdPeople,
    info: stageInfo,
    // settings
    setGfx,
    setShadows,
    setAmbient,
    mech: mechValues,
    setMech,
    resetMech,
  });
}

export { installApi, stageInfo };
