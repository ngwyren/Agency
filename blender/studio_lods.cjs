'use strict';
/* Lighter far levels of detail for the studio's furniture: levels 1-3 made again from level 0, which stays as it is.
   node blender/studio_lods.cjs <scene folder: stream.json and stream/> <out folder>
   (glTF Transform 4, meshoptimizer 1.x and sharp, as optimize_studio.cjs; set GT_MODULES to a node_modules folder that has
   them if they are not installed next to this file)

   Most of these models are faceted: every triangle has its own normals, so nearly every vertex sits on a normal seam. The
   simplifier would not move a seam vertex, and the far levels came out as heavy as the original (the executive desk kept
   71,000 triangles at every level). On levels 2 and 3 the seams may collapse too (meshopt's Permissive mode) as long as the
   normals on both sides stay close (they are weighed with the positions). Level 1 keeps its seams: it is the one seen up
   close, and there a collapsed seam showed (the rounded edges of the whiteboard's thin frame lost their shading, though the
   surface moved under 1.5 mm). Each level keeps to its error in metres, the one the app chooses it by (stream.json levels:
   it draws a level only where that error is under half a screen pixel):
     1  at most 1.5 mm off the original surface,  2  at most 5 mm,  3  at most 12 mm.
   A level is written only where it comes out lighter than the file it replaces, so most level-1 files stay as they were.
   Parts with a picture (cut-out decals, the paper in the tray) keep their seams, so the picture does not tear.
   bk-fluted-sideboard has hand-built quad levels (build_sideboard.py) and is left as it is.
   It writes the new files under <out>/stream/ and <out>/stream.json with their triangles, bytes and memory; the asset links
   (urls) of the files it changed are taken out, to be filled in again once the files are uploaded. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const req = process.env.GT_MODULES
  ? require('node:module').createRequire(path.join(path.resolve(process.env.GT_MODULES), 'x.js'))
  : require;
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { compactPrimitive, prune } = req('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier: S } = req('meshoptimizer');
const sharp = req('sharp');

/* How much a change of normal counts against the error, next to the positions (model units, about a metre here), per level;
   and on which levels seams may collapse. Lower weights let more seams go: at 0.5 the far levels came out a fifth lighter
   again, and the whiteboard's frame flattened. Measured in the app against the old levels, at the zooms each level is drawn
   at: the overview within the noise of two runs of the same files (35 dB). */
const NORMAL_WEIGHT = [0, 8, 4, 2];
const PERMISSIVE = [false, false, true, true];
const KEEP = new Set(['bk-fluted-sideboard']);
const [source, dest] = process.argv.slice(2);
if (!source || !dest) {
  console.error('usage: node blender/studio_lods.cjs <scene folder> <out folder>');
  process.exit(1);
}
const st = JSON.parse(fs.readFileSync(path.join(source, 'stream.json'), 'utf8'));

const floats = a => {
  const n = a.getCount(),
    k = a.getElementSize(),
    f = new Float32Array(n * k),
    e = [];
  for (let i = 0; i < n; i++) {
    a.getElement(i, e);
    for (let c = 0; c < k; c++) f[i * k + c] = e[c];
  }
  return f;
};
const indices = p =>
  p.getIndices()
    ? Uint32Array.from(p.getIndices().getArray())
    : Uint32Array.from({ length: p.getAttribute('POSITION').getCount() }, (_, i) => i);
const prims = doc =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap(m => m.listPrimitives());
const trisOf = doc => prims(doc).reduce((s, p) => s + indices(p).length / 3, 0);

// simplify every primitive of doc to `error` metres; returns the largest error the simplifier reports, in metres
function simplify(doc, error, weight, permissive) {
  let worst = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    // the nodes carry the dequantizing scale (positions are stored as 16-bit integers): the error is asked in model units
    const scale = Math.max(...node.getWorldScale().map(Math.abs));
    for (const p of mesh.listPrimitives()) {
      assert(p.getMode() === 4);
      const I = indices(p),
        P = floats(p.getAttribute('POSITION')),
        N = p.getAttribute('NORMAL'),
        pictured = !!p.getMaterial()?.getBaseColorTexture();
      const flags = pictured || !permissive ? ['ErrorAbsolute', 'Prune'] : ['ErrorAbsolute', 'Permissive', 'Prune'];
      const [out, err] = N
        ? S.simplifyWithAttributes(I, P, 3, floats(N), 3, [weight, weight, weight], null, 0, error / scale, flags)
        : S.simplify(I, P, 3, 0, error / scale, flags);
      worst = Math.max(worst, err * scale);
      if (out.length < 3) {
        p.dispose();
        continue;
      }
      const n = p.getAttribute('POSITION').getCount();
      p.setIndices(
        doc
          .createAccessor()
          .setType('SCALAR')
          .setArray(n <= 65535 ? Uint16Array.from(out) : out)
          .setBuffer(p.getAttribute('POSITION').getBuffer()),
      );
      compactPrimitive(p);
    }
    if (!mesh.listPrimitives().length) mesh.dispose();
  }
  return worst;
}

(async () => {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, S.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  fs.mkdirSync(path.join(dest, 'stream'), { recursive: true });
  const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
  const total = { before: 0, after: 0 };
  for (const [key, m] of Object.entries(st.models)) {
    if (KEEP.has(key) || (only && !only.has(key))) continue;
    const was = m.tris.slice();
    let prev = m.tris[0];
    for (let L = 1; L < st.levels.length; L++) {
      const doc = await io.read(path.join(source, 'stream', m.files[0])),
        worst = simplify(doc, st.levels[L], NORMAL_WEIGHT[L], PERMISSIVE[L]);
      assert(worst <= st.levels[L] * 1.001, `${key} level ${L}: ${worst} m off`);
      await doc.transform(prune({ keepAttributes: true }));
      const tris = trisOf(doc);
      // never heavier than the level before it, nor than the file it replaces
      if (tris >= Math.min(prev, m.tris[L])) {
        prev = Math.min(prev, m.tris[L]);
        continue;
      }
      const file = m.files[L],
        out = path.join(dest, 'stream', file);
      await io.write(out, doc);
      // decode it again: every normal sound, the triangles as counted
      const check = await io.read(out);
      for (const p of prims(check)) {
        const N = p.getAttribute('NORMAL');
        if (!N) continue;
        const v = floats(N);
        for (let i = 0; i < v.length; i += 3)
          assert(Math.abs(v[i] ** 2 + v[i + 1] ** 2 + v[i + 2] ** 2 - 1) < 0.25, file + ' bad normal');
      }
      assert.equal(trisOf(check), tris);
      let vram = check
        .getRoot()
        .listAccessors()
        .reduce((s, a) => s + a.getCount() * a.getElementSize() * 4, 0);
      for (const t of check.getRoot().listTextures()) {
        const { width, height } = await sharp(t.getImage()).metadata();
        vram += Math.ceil((width * height * 16) / 3);
      }
      m.tris[L] = tris;
      m.bytes[L] = fs.statSync(out).size;
      m.vram[L] = vram;
      if (st.urls) delete st.urls[file];
      prev = tris;
    }
    total.before += was[3] * m.copies;
    total.after += m.tris[3] * m.copies;
    console.log(key.padEnd(40), was.join('/').padEnd(28), '->', m.tris.join('/'));
  }
  fs.writeFileSync(path.join(dest, 'stream.json'), JSON.stringify(st) + '\n');
  console.log('level 3, all copies:', total.before, '->', total.after);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
