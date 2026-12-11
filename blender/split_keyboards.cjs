/* Splits a computer's keyboard and mouse off into a model of their own, at every level of detail, so they can lie at the
   desk's front edge, within a seated Minion's reach, while the screen stays at the back (place_keyboards.py):
     node split_keyboards.cjs <app scene dir> <id> [write]       (after stream_lods.cjs; once per id, on its own output)
   <id>.N.glb keeps the rest; <id>-keyboard.N.glb gets what lies flat on the desk in front of the screen, moved so its
   bottom centre is the origin, with the keys' box. Prints each part's bounds; with `write`, writes the files and
   stream.json. Needs the same modules as stream_lods.cjs (GT_MODULES). */
const path = require('path'), fs = require('fs');
const req = process.env.GT_MODULES ? require('module').createRequire(path.join(path.resolve(process.env.GT_MODULES), 'x.js')) : require;
const { NodeIO } = req('@gltf-transform/core'); const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const F = req('@gltf-transform/functions'); const { MeshoptDecoder, MeshoptEncoder } = req('meshoptimizer');
const [DIR, ID, WRITE] = process.argv.slice(2);
// what counts as the keyboard set, in the model's own space (it looks along +z): low on the desk, in front of the screen
const KB = { 'apple-imac-2024': c => c[1] < 0.03 && c[2] > 0.02, 'mac-studio-computer-set': c => c[1] < 0.03 && c[2] > 0.09 }[ID];
const trisOf = doc => doc.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0), 0);
const geoBytes = doc => doc.getRoot().listAccessors().reduce((s, a) => s + a.getCount() * a.getElementSize() * 4, 0);
function texBytes(doc) {   // as stream_lods.cjs counts it: RGBA with mipmaps
  let v = 0;
  for (const t of doc.getRoot().listTextures()) { const s = t.getSize(); if (s) v += s[0] * s[1] * 4 * 4 / 3; }
  return v;
}
function bounds(doc) {
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9], v = [0, 0, 0];
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const P = p.getAttribute('POSITION'); for (let i = 0; i < P.getCount(); i++) { P.getElement(i, v); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]); } } }
  return [mn, mx];
}
// keeps the triangles `keep` says yes to, drops primitives left empty
function cut(doc, keep, log) {
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const P = prim.getAttribute('POSITION'), I = prim.getIndices(), n = I ? I.getCount() : P.getCount(), out = [], a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let t = 0; t < n; t += 3) {
      const ix = [0, 1, 2].map(k => I ? I.getScalar(t + k) : t + k);
      P.getElement(ix[0], a); P.getElement(ix[1], b); P.getElement(ix[2], c);
      const cen = [0, 1, 2].map(k => (a[k] + b[k] + c[k]) / 3);
      if (keep(cen)) { out.push(...ix); for (const q of [a, b, c]) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], q[k]); mx[k] = Math.max(mx[k], q[k]); } }
    }
    const m = prim.getMaterial();
    if (log && out.length) console.log('   ', (m ? m.getName() : 'null').padEnd(20), 'tris', out.length / 3, '/', n / 3, mn.map(x => x.toFixed(3)).join(','), '..', mx.map(x => x.toFixed(3)).join(','));
    if (!out.length) { prim.dispose(); continue; }
    const acc = doc.createAccessor().setType('SCALAR').setArray(P.getCount() > 65535 ? new Uint32Array(out) : new Uint16Array(out)).setBuffer(doc.getRoot().listBuffers()[0]);
    prim.setIndices(acc);
  }
  for (const mesh of doc.getRoot().listMeshes()) if (!mesh.listPrimitives().length) mesh.dispose();
}
(async () => {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const man = JSON.parse(fs.readFileSync(path.join(DIR, 'stream.json'), 'utf8')), src = man.models[ID];
  const kbId = ID + '-keyboard', ents = { [ID]: { ...src, files: [], tris: [], bytes: [], vram: [] }, [kbId]: { key: src.key + '::keyboard', copies: 0, files: [], tris: [], bytes: [], vram: [] } };
  let shift = null;
  for (let L = 0; L < src.files.length; L++) {
    const file = path.join(DIR, 'stream', src.files[L]);
    const docs = [await io.read(file), await io.read(file)];
    for (const doc of docs) {
      await doc.transform(F.dequantize());
      for (const node of doc.getRoot().listNodes()) if (node.getMesh()) { if (node.getMesh().listParents().filter(p => p.propertyType === 'Node').length > 1) node.setMesh(node.getMesh().clone()); F.clearNodeTransform(node); }
    }
    console.log('level', L, 'keyboard part:');
    cut(docs[0], c => !KB(c)); cut(docs[1], KB, true);
    for (const m of docs[1].getRoot().listMeshes()) for (const p of m.listPrimitives()) F.compactPrimitive(p);
    const [kmn, kmx] = bounds(docs[1]);
    if (!shift) shift = [-(kmn[0] + kmx[0]) / 2, -kmn[1], -(kmn[2] + kmx[2]) / 2];   // level 0 sets where the keyboard set's origin is
    for (const node of docs[1].getRoot().listNodes()) if (node.getMesh()) { node.setTranslation(shift); F.clearNodeTransform(node); }
    for (const [doc, id] of [[docs[0], ID], [docs[1], kbId]]) {
      await doc.transform(F.prune());
      for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) F.compactPrimitive(p);
      const [mn, mx] = bounds(doc), e = ents[id];
      if (L === 0) e.box = [mn, mx].map(v => v.map(x => +x.toFixed(4)));
      const tex = texBytes(doc);
      await doc.transform(F.prune(), F.meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 12, quantizeTexcoord: 16, quantizeColor: 10, quantizeGeneric: 12 }));
      const name = `${id}.${L}.glb`, tris = Math.round(trisOf(doc)), gb = geoBytes(doc);
      console.log('  ', name, 'tris', tris, 'box', JSON.stringify([mn, mx].map(v => v.map(x => +x.toFixed(3)))));
      if (WRITE) {
        const out = path.join(DIR, 'stream', name); await io.write(out, doc);
        e.files.push(name); e.tris.push(tris); e.bytes.push(fs.statSync(out).size); e.vram.push(Math.round(tex + gb));
      }
    }
  }
  console.log('keyboard origin shift', shift.map(x => x.toFixed(4)).join(', '));
  if (WRITE) {
    ents[kbId].keys = src.keys.map(v => v.map((x, k) => +(x + shift[k]).toFixed(4)));
    delete ents[ID].keys;
    ents[kbId].shift = shift.map(x => +x.toFixed(4));
    man.models[ID] = ents[ID]; man.models[kbId] = ents[kbId];
    fs.writeFileSync(path.join(DIR, 'stream.json'), JSON.stringify(man));
    console.log(JSON.stringify(ents[kbId]));
  }
})().catch(e => { console.error(e); process.exit(1); });
