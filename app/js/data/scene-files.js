/* The 3D office's files: found and asked for all at once, as soon as this module is there. index.html runs it on its own,
   ahead of the 3D library and main.js, so the files travel while the browser gets the 3D ready. The office then takes each
   one as it needs it; one by one, every file cost a wait of its own. */
import { $ } from '../lib/dom.js';
import { WHO } from '../team/team.js';
import { Stage } from '../state.js';

const ASSET = /^\/_blob\/[0-9a-f]{16,64}$/, // a file kept as an artifact asset
  isModel = f => typeof f === 'string' && /^[\w./-]+\.glb$/i.test(f) && !f.includes('..') && !f.startsWith('/'),
  isPiece = f => typeof f === 'string' && /^[\w.-]+\.(glb|jpg)$/i.test(f), // a model, or a baked light picture
  fields = o => (o && typeof o === 'object' ? o : {}),
  OFFICE = 'văn phòng 3D';

// the page's line about the loading; once the 3D has turned out not to work here, that line says why, and stays
function say(text) {
  if (Stage && !Stage.ok) return;
  const note = $('#stage-note');
  if (!note) return;
  note.hidden = false;
  note.textContent = text;
}
const mb = n => (n / 1048576).toFixed(1) + ' MB';
async function fetchBuf(url, label) {
  const r = await fetch(url);
  if (!r.ok) throw Object.assign(new Error('không tải được ' + url), { status: r.status });
  if (!label || !r.body || !r.body.getReader) return r.arrayBuffer(); // no label: a quiet background load
  const total = +r.headers.get('content-length') || 0,
    reader = r.body.getReader(),
    parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    say(`Đang tải ${label}… ${mb(got)}${total ? ' / ' + mb(total) : ''}`);
  }
  return new Blob(parts).arrayBuffer();
}
// a file of the scene: the artifact asset given for it, else (or when that fails) the copy beside the app
async function fetchPiece(asset, path, label) {
  if (typeof asset === 'string' && ASSET.test(asset)) {
    try {
      return await fetchBuf(asset, label);
    } catch (_) {}
  }
  return fetchBuf('scene/' + path, label);
}
// what came of a promise nobody may be waiting for yet: { got } or { err }
const settled = p =>
  p.then(
    got => ({ got }),
    err => ({ err }),
  );
async function outcome(p) {
  const { got, err } = await p;
  if (err) throw err;
  return got;
}

/* The office as a room shell plus each model's levels of detail (artifact assets, or scene/stream/ when run locally).
   Every opening needs the shell, its light pictures and the coarsest level of all its furniture: they are fetched here,
   side by side, and handed over (once each) when the office asks. */
async function streamedOffice(list) {
  const st = await list;
  if (!st || !Array.isArray(st.levels) || !st.models || typeof st.models !== 'object' || !Array.isArray(st.instances))
    throw new Error('stream.json không đúng dạng');
  const urls = fields(st.urls),
    early = new Map();
  const get = async (f, label) => {
    if (!isPiece(f)) throw new Error('tên file lạ: ' + String(f).slice(0, 40));
    return fetchPiece(urls[f], 'stream/' + f, label);
  };
  const shell = settled(get(st.shell, OFFICE)),
    placed = new Set(st.instances.map(r => r.m)),
    coarsest = Object.keys(st.models).map(id => placed.has(id) && (st.models[id].files || [])[st.levels.length - 1]);
  for (const f of [st.floorLight, st.wallLight, ...coarsest]) if (f && !early.has(f)) early.set(f, settled(get(f)));
  const fetchFile = f => {
    const p = early.get(f);
    early.delete(f);
    return p ? outcome(p) : get(f);
  };
  return { st, shell: await outcome(shell), fetchFile };
}

/* What scene/scene.json asks for, on its way:
     people    who wears which model: [{ file, ids, body }], each file fetched once
     streamed  the office in pieces: { st, shell, fetchFile }, or null
     model     the office as one file (its name), fetched by fetchModel() when there is no streamed one or it fails */
async function sceneFiles() {
  let man = {};
  try {
    const r = await fetch('scene/scene.json', { cache: 'no-cache' });
    if (r.ok) man = fields(await r.json());
  } catch (_) {}
  const looks = fields(man.characters),
    urls = fields(man.urls),
    wear = new Map();
  // a person named on their own, else the "*" file
  for (const id of Object.keys(WHO)) {
    const file = [looks[id], looks['*']].find(isModel);
    if (file) wear.set(file, [...(wear.get(file) || []), id]);
  }
  const list =
      typeof man.stream === 'string' && /^[\w.-]+\.json$/.test(man.stream)
        ? fetch('scene/' + man.stream, { cache: 'no-cache' }).then(r => r.json())
        : null,
    streamed = list && settled(streamedOffice(list)),
    model = isModel(man.model) ? man.model : null;
  // the people's models are large and come on last: they are asked for behind the list and the pieces it names
  const people = [...wear].map(([file, ids]) => ({
    file,
    ids,
    body: settled(settled(Promise.resolve(list)).then(() => fetchPiece(urls[file], file))),
  }));
  return {
    standing: man.standing === true,
    people,
    streamed,
    model,
    fetchModel: () => fetchPiece(man.asset, model, OFFICE),
  };
}

const scene = sceneFiles(); // (never fails: what goes wrong is told where each file is taken)

export { outcome, scene };
