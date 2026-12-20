'use strict';
/* Levels of detail for the streamed office (the app's engine picks one per model as you zoom).

   node stream_lods.cjs <dir from build_office_plan.py --stream> <out dir>
   (needs @gltf-transform/core, /extensions, /functions, meshoptimizer and sharp; set GT_MODULES to a node_modules folder
   that has them if they are not installed next to this file)

   For every model in <dir>/models it writes <id>.0.glb ... <id>.3.glb:
     0  the original mesh, every triangle; pictures as sharp as the app's closest zoom can show
     1  at most 1.5 mm off the original surface     (the app uses it once a screen pixel is 3 mm or more)
     2  at most 5 mm                                 (10 mm pixels: the whole office on screen)
     3  at most 12 mm                                (shadows, the walking grid, the first quick look)
   The app always draws the coarsest level whose error is under half a screen pixel, so what you see matches the original.
   Pictures get the resolution that level can show: a texel no bigger than the smallest pixel the level is drawn at.
   Positions are stored to 16 bits of the model's size (under 0.05 mm on a 3 m kitchen) and compressed with meshopt.
   It also writes stream.json: the levels, each model's files, sizes and memory, and where every copy stands.
   Three things are set by hand in stream.json per model and kept when it is written again:
     hide, hob   parts the app does not draw, and the hob it draws in their place (app/js/stage/hob.js);
     fits        a seat's own word on the widest body that sits between its arms (half that width, metres: seatfit.js);
     cut         whole parts left out of the model, every level: { big: [[x0, x1, y0, y1, z0, z1], ...], small: [...] },
                 boxes in the model's own space on its +x side (the other side is mirrored). A connected part all on one
                 side whose box is one of `big` (to 2 cm) or lies inside one of `small` is left out. The office chairs
                 come without their armrests that way: the people here are rounder than the gap between them. */
const path = require('path'), fs = require('fs');
const req = process.env.GT_MODULES ? require('module').createRequire(path.join(path.resolve(process.env.GT_MODULES), 'x.js')) : require;
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS, EXTTextureWebP } = req('@gltf-transform/extensions');
const F = req('@gltf-transform/functions');
const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = req('meshoptimizer');
const sharp = req('sharp');

const LEVELS = [0, .0015, .005, .012];   // geometric error of each level, metres
const PX_MIN = .0015;                    // the smallest screen pixel the app shows (a device pixel at its closest zoom), metres
const MARGIN = 1.25;                     // texels per pixel kept on top of the minimum
const [IN, OUT] = process.argv.slice(2);
if (!IN || !OUT) { console.error('usage: node stream_lods.cjs <stream dir> <out dir>'); process.exit(1); }

const floatArray = acc => { const a = acc.getArray(); if (a instanceof Float32Array && !acc.getNormalized()) return a;
  const n = acc.getCount(), k = acc.getElementSize(), f = new Float32Array(n * k), el = [];
  for (let i = 0; i < n; i++) { acc.getElement(i, el); for (let c = 0; c < k; c++) f[i * k + c] = el[c]; } return f; };
const indexArray = prim => { const idx = prim.getIndices(); if (idx) return Uint32Array.from(idx.getArray());
  return Uint32Array.from({ length: prim.getAttribute('POSITION').getCount() }, (_, i) => i); };

// metres of surface per unit of UV, per texture: how big one copy of the picture is on the model
function metresPerUv(doc) {
  const out = new Map();
  const texCoordOf = (mat, tex) => {
    for (const [get, info] of [['getBaseColorTexture', 'getBaseColorTextureInfo'], ['getNormalTexture', 'getNormalTextureInfo'], ['getMetallicRoughnessTexture', 'getMetallicRoughnessTextureInfo'],
      ['getOcclusionTexture', 'getOcclusionTextureInfo'], ['getEmissiveTexture', 'getEmissiveTextureInfo']]) {
      if (mat[get]() === tex) { const ti = mat[info](); const tt = ti && ti.getExtension('KHR_texture_transform'); const s = tt ? Math.max(...tt.getScale().map(Math.abs)) : 1; return [ti ? ti.getTexCoord() : 0, s]; }
    }
    return [0, 1];
  };
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial(); if (!mat || prim.getMode() !== 4) continue;
    const texs = doc.getRoot().listTextures().filter(t => t.listParents().some(p => p === mat || (p.listParents && p.listParents().includes(mat))));
    if (!texs.length) continue;
    const P = floatArray(prim.getAttribute('POSITION')), I = indexArray(prim);
    for (const tex of texs) {
      const [tc, s] = texCoordOf(mat, tex), uvAcc = prim.getAttribute('TEXCOORD_' + tc); if (!uvAcc) continue;
      const U = floatArray(uvAcc); let wa = 0, ua = 0;
      for (let t = 0; t + 2 < I.length; t += 3) {
        const a = I[t], b = I[t + 1], c = I[t + 2];
        const ex = P[b * 3] - P[a * 3], ey = P[b * 3 + 1] - P[a * 3 + 1], ez = P[b * 3 + 2] - P[a * 3 + 2];
        const fx = P[c * 3] - P[a * 3], fy = P[c * 3 + 1] - P[a * 3 + 1], fz = P[c * 3 + 2] - P[a * 3 + 2];
        const cx = ey * fz - ez * fy, cy = ez * fx - ex * fz, cz = ex * fy - ey * fx, w = Math.hypot(cx, cy, cz) / 2;
        const u = Math.abs((U[b * 2] - U[a * 2]) * (U[c * 2 + 1] - U[a * 2 + 1]) - (U[c * 2] - U[a * 2]) * (U[b * 2 + 1] - U[a * 2 + 1])) / 2 * s * s;
        if (u > 1e-12 && w > 1e-12) { wa += w; ua += u; }
      }
      if (ua > 0) out.set(tex, Math.max(out.get(tex) || 0, Math.sqrt(wa / ua)));
    }
  }
  return out;
}

function simplify(doc, error) {
  const buf = doc.getRoot().listBuffers()[0];
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const I = indexArray(prim), P = floatArray(prim.getAttribute('POSITION'));
    const [out] = MeshoptSimplifier.simplify(I, P, 3, 0, error, ['ErrorAbsolute', 'Prune']);
    if (out.length < 3) { prim.dispose(); continue; }
    const n = prim.getAttribute('POSITION').getCount();
    const acc = doc.createAccessor().setType('SCALAR').setArray(n < 65535 ? Uint16Array.from(out) : out).setBuffer(buf);
    prim.setIndices(acc); F.compactPrimitive(prim);
  }
  for (const mesh of doc.getRoot().listMeshes()) if (!mesh.listPrimitives().length) mesh.dispose();
}

async function pictures(doc, mpu, px, texList) {
  let vram = 0;
  const textures = doc.getRoot().listTextures();
  for (let i = 0; i < textures.length; i++) {
    const tex = textures[i], img = tex.getImage(); if (!img) continue;
    const meta = await sharp(img).metadata(), big = Math.max(meta.width, meta.height);
    const need = Math.ceil((mpu.get(texList[i]) || .25) * MARGIN / px);
    const k = Math.min(1, Math.max(16, need) / big), w = Math.max(1, Math.round(meta.width * k)), h = Math.max(1, Math.round(meta.height * k));
    const normal = F.listTextureSlots(tex).some(s => /normal/i.test(s));
    let s = sharp(img); if (k < 1) s = s.resize(w, h, { fit: 'fill', kernel: 'lanczos3' });
    tex.setImage(await s.webp({ quality: normal ? 95 : 90, alphaQuality: 100, effort: 4, smartSubsample: true }).toBuffer()).setMimeType('image/webp').setURI('');
    vram += w * h * 4 * 4 / 3;
  }
  if (textures.length) doc.createExtension(EXTTextureWebP).setRequired(true);
  return vram;
}

/* The box round the primitives whose material name matches re (a monitor's display: screen or display, not its frame; a
   keyboard's keys), in the model's own space. Null when the model has none. */
function boxOf(doc, re) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial(), name = mat ? mat.getName().trim() : '';
    if (!re.test(name)) continue;
    const P = prim.getAttribute('POSITION'), v = [0, 0, 0];
    for (let i = 0; i < P.getCount(); i++) { P.getElement(i, v); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]); } }
  }
  return mn[0] <= mx[0] ? [mn, mx].map(v => v.map(x => +x.toFixed(4))) : null;
}
/* Leaves out of a model the connected parts that `cut` names (see the top of this file). Parts: vertices joined by
   triangles, and vertices at the same place (a seam). Returns how many triangles went. */
function cutParts(doc, cut) {
  let gone = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const P = floatArray(prim.getAttribute('POSITION')), I = indexArray(prim), n = P.length / 3;
    const par = new Int32Array(n).map((_, i) => i), find = a => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    const at = new Map();
    for (let i = 0; i < n; i++) { const k = Math.round(P[i * 3] * 2000) + ',' + Math.round(P[i * 3 + 1] * 2000) + ',' + Math.round(P[i * 3 + 2] * 2000); if (at.has(k)) par[find(i)] = find(at.get(k)); else at.set(k, i); }
    for (let t = 0; t + 2 < I.length; t += 3) { const a = find(I[t]); par[find(I[t + 1])] = a; par[find(I[t + 2])] = a; }
    const box = new Map();
    for (let i = 0; i < n; i++) { const r = find(i); let b = box.get(r); if (!b) box.set(r, (b = [1e9, -1e9, 1e9, -1e9, 1e9, -1e9]));
      for (let k = 0; k < 3; k++) { b[k * 2] = Math.min(b[k * 2], P[i * 3 + k]); b[k * 2 + 1] = Math.max(b[k * 2 + 1], P[i * 3 + k]); } }
    const drop = new Set();
    for (const [r, b] of box) {
      if (!(b[0] > .15 || b[1] < -.15)) continue;   // all of it on one side
      const m = b[0] > 0 ? b : [-b[1], -b[0], b[2], b[3], b[4], b[5]];
      if ((cut.big || []).some(ref => ref.every((v, k) => Math.abs(v - m[k]) <= .02)) ||
          (cut.small || []).some(ref => [0, 2, 4].every(k => m[k] >= ref[k] - .004 && m[k + 1] <= ref[k + 1] + .004))) drop.add(r);
    }
    if (!drop.size) continue;
    const keep = [];
    for (let t = 0; t + 2 < I.length; t += 3) if (drop.has(find(I[t]))) gone++; else keep.push(I[t], I[t + 1], I[t + 2]);
    const acc = prim.getIndices() || doc.createAccessor().setType('SCALAR');
    prim.setIndices(acc.setArray(new Uint32Array(keep)));
  }
  return gone;
}
const trisOf = doc => doc.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0), 0);
const geoBytes = doc => doc.getRoot().listAccessors().reduce((s, a) => s + a.getCount() * a.getElementSize() * 4, 0);   // as floats on the GPU

(async () => {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  const layout = JSON.parse(fs.readFileSync(path.join(IN, 'layout.json'), 'utf8'));
  fs.mkdirSync(OUT, { recursive: true });
  const man = { version: 1, levels: LEVELS, pxMin: PX_MIN, shell: 'shell.glb', models: {}, instances: layout.instances };
  // set by hand in stream.json, kept when it is written again: per model hide, hob, fits and cut (the top of this file),
  // parts a model does not draw (hide) and the hob drawn in
  // their place (hob, app/js/stage/hob.js)
  // and, for the whole office, the shell's marks moved since (marks), its parts taken away or moved (shellHide, shellMove) and
  // the light of its floor and walls painted again (floorLight, wallLight: blender/bake_stream_light.py)
  let before = {}, was = {};
  try { was = JSON.parse(fs.readFileSync(path.join(OUT, 'stream.json'), 'utf8')); before = was.models || {}; } catch (_) {}
  for (const k of ['marks', 'shellHide', 'shellMove', 'floorLight', 'wallLight']) if (was[k] !== undefined) man[k] = was[k];
  const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
  for (const [id, info] of Object.entries(layout.models)) {
    if (only && !only.has(id)) continue;
    const t0 = Date.now(), src = await io.read(path.join(IN, 'models', id + '.glb'));
    // one primitive per material, in the model's own space, lines and points (loose edges) left out
    await src.transform(F.dedup(), F.flatten());
    // a mesh used by several copies inside the model (8 microphones, 4 chair wheels) gets its own copy per node first:
    // clearNodeTransform moves the mesh itself, so a shared one would be moved once per copy and end up somewhere else
    for (const node of src.getRoot().listNodes()) {
      let mesh = node.getMesh(); if (!mesh) continue;
      if (mesh.listParents().filter(p => p.propertyType === 'Node').length > 1) node.setMesh(mesh = mesh.clone());
      F.clearNodeTransform(node);
    }
    for (const mesh of src.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) if (prim.getMode() !== 4) prim.dispose();
    await src.transform(F.join({ keepNamed: false }), F.weld(), F.prune());
    // a NaN position is dropped with its triangles' primitive; NaN or zero normals are removed (the app works them out again)
    for (const mesh of src.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
      const ok = acc => !acc || floatArray(acc).every(Number.isFinite);
      if (!ok(prim.getAttribute('POSITION'))) { console.warn(id, 'dropped a primitive with broken positions'); prim.dispose(); continue; }
      const N = prim.getAttribute('NORMAL');
      if (N && !floatArray(N).every((v, i, a) => i % 3 || (x => x > .25 && x < 2)(a[i] * a[i] + a[i + 1] * a[i + 1] + a[i + 2] * a[i + 2]))) { console.warn(id, 'removed broken normals'); prim.setAttribute('NORMAL', null); }
    }
    const cut = before[id] && before[id].cut;
    if (cut) { const gone = cutParts(src, cut); await src.transform(F.prune()); console.log(id, 'left out', gone, 'triangles (cut)'); }
    const texList = src.getRoot().listTextures(), mpu = metresPerUv(src);
    const bb = F.getBounds(src.getRoot().listScenes()[0]);
    const entry = { key: info.key, copies: info.copies, box: [bb.min, bb.max].map(v => v.map(x => +x.toFixed(4))), files: [], tris: [], bytes: [], vram: [] };
    // a computer: where its picture is (the app lays its live picture exactly there) and its keys (the hands go there)
    const glass = boxOf(src, /^(screen|display)\b/i), keys = boxOf(src, /^(keys?|keyboard)\b/i);
    if (glass) entry.screen = glass;
    if (keys) entry.keys = keys;
    for (let L = 0; L < LEVELS.length; L++) {
      const doc = F.cloneDocument(src);
      if (L) simplify(doc, LEVELS[L]);
      const vram = await pictures(doc, mpu, L ? 2 * LEVELS[L] : PX_MIN, texList);
      await doc.transform(F.prune(), F.meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 12, quantizeTexcoord: 16, quantizeColor: 10, quantizeGeneric: 12 }));
      const file = `${id}.${L}.glb`, tris = Math.round(trisOf(doc)), gb = geoBytes(doc);
      await io.write(path.join(OUT, file), doc);
      entry.files.push(file); entry.tris.push(tris); entry.bytes.push(fs.statSync(path.join(OUT, file)).size); entry.vram.push(Math.round(vram + gb));
    }
    for (const k of ['hide', 'hob', 'fits', 'cut']) if (before[id] && before[id][k] !== undefined) entry[k] = before[id][k];
    man.models[id] = entry;
    console.log(id.padEnd(46), 'tris', entry.tris.join(' / '), ' MB', entry.bytes.map(b => (b / 1e6).toFixed(2)).join(' / '), ' gpuMB', entry.vram.map(b => (b / 1e6).toFixed(0)).join(' / '), ((Date.now() - t0) / 1000).toFixed(1) + 's');
  }
  fs.writeFileSync(path.join(OUT, 'stream.json'), JSON.stringify(man));
})().catch(e => { console.error(e); process.exit(1); });
