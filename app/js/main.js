/* Start-up: open the 3D office (or its stand-in), wire the interface, load the office model, connect Claude and storage. */
import { connectStore } from './data/store.js';
import { $, app, icon, isClean, toast } from './lib/dom.js';
import { makeStub } from './stage/stub.js';
import { S, Stage, setStage } from './state.js';
import { TEAM, WHO } from './team/team.js';
import { positionCard, selectAgent } from './ui/card.js';
import { freeRect, layoutChrome } from './ui/chrome.js';
import { grow, renderDock, samplingOff, taskBox, updateHint } from './ui/dock.js';
import { buildHud } from './ui/hud.js';
import { buildTeamList, renderOverview, renderTeamRow } from './ui/overview.js';
import { showTask } from './ui/panel.js';
import { openHelp, openScene } from './ui/sheets.js';

// the installed app's own icon (desktop window, Start menu, Dock): a white isometric office on cobalt
function appIcon() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d'),
    sky = g.createLinearGradient(0, 0, 256, 256);
  sky.addColorStop(0, '#3f7bff');
  sky.addColorStop(1, '#0a2fb8');
  g.fillStyle = sky;
  g.beginPath();
  g.roundRect(8, 8, 240, 240, 54);
  g.fill();
  const face = (fill, ...pts) => {
    g.fillStyle = fill;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.fill();
  };
  // a block standing on (x, y), its front corner: half its width across, its height
  const block = (x, y, w, h) => {
    const d = w / 2;
    face('#ffffff', [x, y - h], [x + w, y - h - d], [x, y - h - 2 * d], [x - w, y - h - d]);
    face('#c9d8ff', [x, y], [x, y - h], [x - w, y - h - d], [x - w, y - d]);
    face('#93b0ff', [x, y], [x, y - h], [x + w, y - h - d], [x + w, y - d]);
  };
  block(128, 208, 84, 22);
  block(128, 164, 40, 62);
  return c.toDataURL('image/png');
}

async function fetchBuf(url, label) {
  const r = await fetch(url);
  if (!r.ok) throw Object.assign(new Error('không tải được ' + url), { status: r.status });
  const total = +r.headers.get('content-length') || 0,
    note = $('#stage-note');
  if (!label || !r.body || !r.body.getReader) return r.arrayBuffer(); // no label: a quiet background load
  const reader = r.body.getReader(),
    parts = [];
  let got = 0;
  note.hidden = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    note.textContent = `Đang tải ${label}… ${(got / 1048576).toFixed(1)} MB${total ? ' / ' + (total / 1048576).toFixed(1) + ' MB' : ''}`;
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const p of parts) {
    buf.set(p, o);
    o += p.length;
  }
  return buf.buffer;
}
const safeFile = f => typeof f === 'string' && /^[\w./-]+\.glb$/i.test(f) && !f.includes('..') && !f.startsWith('/');
async function loadManifestScene() {
  if (!Stage.ok) return;
  await Stage.ready;
  if (!Stage.ok) {
    $('#stage-note').hidden = true;
    return;
  }
  let man = null;
  try {
    const r = await fetch('scene/scene.json', { cache: 'no-cache' });
    if (r.ok) man = await r.json();
  } catch (_) {}
  const model = man && safeFile(man.model) ? man.model : null;
  const BLOB = /^\/_blob\/[0-9a-f]{16,64}$/,
    streamFile = man && typeof man.stream === 'string' && /^[\w.-]+\.json$/.test(man.stream) ? man.stream : null;
  // the people's model is fetched alongside the office, not after it, and until it is in place (or has failed) nobody is shown
  const ch = man && man.characters && typeof man.characters === 'object' ? man.characters : {},
    curls = man && man.urls && typeof man.urls === 'object' ? man.urls : {};
  const fetchChar = async file => {
    if (typeof curls[file] === 'string' && BLOB.test(curls[file])) {
      try {
        return await fetchBuf(curls[file]);
      } catch (_) {}
    }
    return fetchBuf('scene/' + file);
  };
  // who wears which file: a person named on their own, else the "*" file; each file is fetched and read once
  const wear = new Map();
  for (const id of Object.keys(WHO)) {
    const file = safeFile(ch[id]) ? ch[id] : safeFile(ch['*']) ? ch['*'] : null;
    if (file) wear.set(file, [...(wear.get(file) || []), id]);
  }
  const bodies = new Map(
    [...wear.keys()].map(f => [
      f,
      fetchChar(f).then(
        buf => ({ buf }),
        err => ({ err }),
      ),
    ]),
  );
  if (wear.size) Stage.holdPeople(true);
  let opened = false;
  if (streamFile) {
    // the streamed office: a room shell, then each model's levels of detail (artifact assets, or scene/stream/ when run locally)
    try {
      const st = await (await fetch('scene/' + streamFile, { cache: 'no-cache' })).json();
      if (!st || !Array.isArray(st.levels) || !st.models || typeof st.models !== 'object' || !Array.isArray(st.instances))
        throw new Error('stream.json không đúng dạng');
      const urls = st.urls && typeof st.urls === 'object' ? st.urls : {},
        okName = f => typeof f === 'string' && /^[\w.-]+\.(glb|jpg)$/i.test(f); // models, and a baked light picture
      const fetchFile = async (f, label) => {
        if (!okName(f)) throw new Error('tên file lạ: ' + String(f).slice(0, 40));
        if (typeof urls[f] === 'string' && BLOB.test(urls[f])) {
          try {
            return await fetchBuf(urls[f], label);
          } catch (_) {}
        }
        return fetchBuf('scene/stream/' + f, label);
      };
      await Stage.loadOffice(
        await fetchFile(st.shell, 'văn phòng 3D'),
        'Văn phòng DMC',
        { st, fetchFile: f => fetchFile(f) },
        man.standing === true,
      );
      opened = true;
    } catch (e) {
      console.warn('stream office:', e);
    }
  }
  if (!opened && model) {
    // a big office can live as an artifact asset (/_blob/<id>); the copy in scene/ is the fallback for local runs
    const blob = man && typeof man.asset === 'string' && /^\/_blob\/[0-9a-f]{16,64}$/.test(man.asset) ? man.asset : null;
    const fetchOffice = async () => {
      if (blob) {
        try {
          return await fetchBuf(blob, 'văn phòng 3D');
        } catch (_) {}
      }
      return fetchBuf('scene/' + model, 'văn phòng 3D');
    };
    try {
      await Stage.loadOffice(await fetchOffice(), model, null, man.standing === true);
    } catch (e) {
      Stage.useDefault();
      toast(
        'Chưa mở được file 3D của văn phòng: ' + String((e && e.message) || e).slice(0, 120) + '. Đang dùng văn phòng mặc định.',
        6000,
      );
    }
  } else if (!opened) Stage.useDefault();
  // a character file can live as an artifact asset too (urls: file -> /_blob/<id>); the copy in scene/ is the fallback
  try {
    for (const [file, ids] of wear) {
      try {
        const got = await bodies.get(file);
        if (got.err) throw got.err;
        await Stage.loadCharacter(got.buf, file, ids, true);
      } catch (e) {
        // a character file left out (a copy without the licensed model): the office runs, with name tags only
        if (e && e.status === 404) console.info('DMC: no ' + file + ' beside the app; only the name tags show');
        else toast('Chưa mở được nhân vật ' + file + '.', 5000);
      }
    }
  } finally {
    Stage.holdPeople(false);
  }
  $('#stage-note').hidden = true;
}
/* The 3D office loads as its own set of modules, only when the 3D library is there: without it (or without WebGL 2) the
   team still works, and the stage is a stand-in that says why the office is hidden. */
async function openStage() {
  const T = window.THREE;
  if (!T || !T.WebGPURenderer || !T.MapControls || !T.TSL)
    return makeStub('Chưa tải được thư viện 3D, văn phòng tạm ẩn. Team vẫn làm việc bình thường.');
  let stage;
  try {
    stage = await import('./stage/index.js');
  } catch (e) {
    console.error('DMC: the 3D office did not load', e);
    return makeStub('Văn phòng 3D chưa tải được. Team vẫn làm việc bình thường.');
  }
  try {
    return stage.makeStage();
  } catch (e) {
    console.warn(e);
    return makeStub('Trình duyệt hoặc máy này chưa hiển thị được 3D (WebGL 2). Team vẫn làm việc bình thường.');
  }
}
async function start(data) {
  setStage(await openStage());
  if (!Stage.ok) {
    const n = $('#stage-note');
    n.textContent = Stage.reason;
    n.hidden = false;
  }
  Stage.freeRect = freeRect;
  Stage.onPick = id => {
    if (isClean()) return; // nothing to open while the interface is hidden
    if (id === 'You') {
      const w = S.history.find(t => t.status === 'review');
      if (w) showTask(w);
      else {
        selectAgent(null);
        $('#task').focus();
      }
      return;
    }
    selectAgent(id);
  };
  Stage.onFrame = positionCard;
  Stage.hud = () => {
    if (isClean()) return;
    const off = app.classList.toggle('hud-off');
    layoutChrome();
    if (off) toast('Đã ẩn các thẻ. Bấm H để hiện lại.');
  };
  buildHud();
  buildTeamList();
  for (const t of TEAM) renderTeamRow(t.id);
  renderOverview();
  renderDock();
  updateHint();
  if (data && typeof data === 'object') {
    if (typeof data.draft === 'string') {
      taskBox.value = data.draft.slice(0, 4000);
      grow();
    }
    if (data.assignee && WHO[data.assignee] && data.assignee !== 'You') {
      $('#assignee').value = data.assignee;
      updateHint();
    }
  }
  const hot = window.claude && window.claude.hot;
  if (hot && typeof hot.snapshot === 'function') {
    try {
      hot.snapshot(() => ({ draft: taskBox.value, assignee: $('#assignee').value }));
    } catch (_) {}
  }
  $('#b-scene').append(icon('cube'));
  $('#b-help').append(icon('help'));
  $('#b-install').prepend(icon('down'));
  $('#v-in').append(icon('plus'));
  $('#v-out').append(icon('minus'));
  $('#v-rl').append(icon('rotl'));
  $('#v-rr').append(icon('rotr'));
  $('#v-home').append(icon('fit'));
  $('#b-scene').addEventListener('click', openScene);
  $('#b-help').addEventListener('click', openHelp);
  $('#v-in').addEventListener('click', () => Stage.zoomBy(1.35));
  $('#v-out').addEventListener('click', () => Stage.zoomBy(1 / 1.35));
  $('#v-rl').addEventListener('click', () => Stage.rotate(-1));
  $('#v-rr').addEventListener('click', () => Stage.rotate(1));
  $('#v-home').addEventListener('click', () => Stage.reset());
  new ResizeObserver(() => layoutChrome()).observe(app);
  layoutChrome();
  loadManifestScene().then(layoutChrome);
  S.ready = (async () => {
    if (!window.claude || typeof window.claude.use !== 'function') return null;
    try {
      return await window.claude.use('sample');
    } catch (_) {
      return null;
    }
  })();
  S.ready.then(s => {
    if (!s) samplingOff('App chưa gọi được Claude ở chế độ xem này. Hãy mở app ngay trong Claude để giao việc.');
  });
  (async () => {
    try {
      const d = window.claude && typeof window.claude.use === 'function' && (await window.claude.use('desktop'));
      if (d && d.app && d.app.dock) d.app.dock.setIcon(appIcon()).catch(() => {});
      if (!d || !d.install) return;
      const st = await d.install.state(),
        b = $('#b-install');
      if (st === 'available') {
        b.hidden = false;
        b.addEventListener('click', () => {
          try {
            d.install.request();
          } catch (_) {}
        });
      } else if (st === 'installed' && typeof d.install.open === 'function') {
        b.lastChild.textContent = 'Mở app đã cài';
        b.setAttribute('aria-label', 'Mở app đã cài');
        b.title = 'Mở app đã cài';
        b.hidden = false;
        b.addEventListener('click', () => {
          try {
            d.install.open();
          } catch (_) {}
        });
      }
    } catch (_) {}
  })();
  connectStore();
}
const hot = window.claude && window.claude.hot;
if (hot && typeof hot.ready === 'function') {
  try {
    hot.ready(start);
  } catch (_) {
    start({});
  }
} else start((hot && hot.data) || {});
