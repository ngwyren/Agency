/* Start-up: open the 3D office (or its stand-in), wire the interface, load the office model, connect Claude and storage. */
import { outcome, scene } from './data/scene-files.js';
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

// no 3D here: the line about the loading says why instead
function officeOff() {
  const n = $('#stage-note');
  n.textContent = Stage.reason;
  n.hidden = false;
}
async function loadManifestScene() {
  await Stage.ready;
  if (!Stage.ok) return officeOff();
  const files = await scene; // on their way since the page opened (data/scene-files.js)
  if (files.people.length) Stage.holdPeople(true); // nobody is shown until the people's model is in place (or has failed)
  let opened = false;
  if (files.streamed) {
    try {
      const { st, shell, fetchFile } = await outcome(files.streamed);
      await Stage.loadOffice(shell, 'Văn phòng DMC', { st, fetchFile }, files.standing);
      opened = true;
    } catch (e) {
      console.warn('stream office:', e);
    }
  }
  if (!opened && files.model) {
    try {
      await Stage.loadOffice(await files.fetchModel(), files.model, null, files.standing);
    } catch (e) {
      Stage.useDefault();
      toast(
        'Chưa mở được file 3D của văn phòng: ' + String((e && e.message) || e).slice(0, 120) + '. Đang dùng văn phòng mặc định.',
        6000,
      );
    }
  } else if (!opened) Stage.useDefault();
  try {
    for (const { file, ids, body } of files.people) {
      try {
        await Stage.loadCharacter(await outcome(body), file, ids, true);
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
