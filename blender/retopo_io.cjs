'use strict';
/* Moves a streamed model's finest level (scene/stream/<id>.0.glb) in and out of Blender for retopo_furniture.py, keeping
   everything that is not geometry (materials, pictures, names, extras) exactly as it was.

   node retopo_io.cjs dump  <id>.0.glb <dir>              one file of plain arrays per primitive + index.json
   node retopo_io.cjs apply <id>.0.glb <dir> <out.0.glb>  the same file with each primitive's geometry replaced by the
                                                         one retopo_furniture.py wrote into <dir> (where it wrote one)

   A level 0 file holds one primitive per material, in the model's own space (blender/stream_lods.cjs). The arrays are
   little-endian float32 (positions, normals, uv, colour) and uint32 (triangle corners). The written file is compressed
   the way stream_lods.cjs compresses every level (meshopt, positions to 16 bits of the model's size).
   (needs @gltf-transform/core, /extensions, /functions and meshoptimizer: set GT_MODULES to a node_modules folder
   that has them if they are not installed next to this file) */
const path = require('path'), fs = require('fs');
const req = process.env.GT_MODULES ? require('module').createRequire(path.join(path.resolve(process.env.GT_MODULES), 'x.js')) : require;
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const F = req('@gltf-transform/functions');
const { MeshoptEncoder, MeshoptDecoder } = req('meshoptimizer');

const ATTRS = { POSITION: 3, NORMAL: 3, TEXCOORD_0: 2, COLOR_0: 4 };

function floats(acc, k) {
  const n = acc.getCount(), out = new Float32Array(n * k), el = [];
  for (let i = 0; i < n; i++) {
    acc.getElement(i, el);
    for (let c = 0; c < k; c++) out[i * k + c] = c < el.length ? el[c] : 1; // a colour without alpha is opaque
  }
  return out;
}

function texSize(mat) {
  // the largest picture this material reads, in texels (how far a UV may move before it shows)
  let s = 0;
  if (!mat) return 0;
  for (const t of [mat.getBaseColorTexture(), mat.getNormalTexture(), mat.getMetallicRoughnessTexture(), mat.getEmissiveTexture()])
    if (t && t.getSize()) s = Math.max(s, ...t.getSize());
  return s;
}

(async () => {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  const [cmd, src, dir, out] = process.argv.slice(2);
  const doc = await io.read(src);
  const prims = [];
  doc.getRoot().listMeshes().forEach((mesh, m) => mesh.listPrimitives().forEach((prim, p) => prims.push({ m, p, mesh, prim })));
  if (cmd === 'dump') {
    fs.mkdirSync(dir, { recursive: true });
    const index = [];
    for (const { m, p, mesh, prim } of prims) {
      if (prim.getMode() !== 4) continue;
      const name = `m${m}p${p}`, entry = { name, mesh: mesh.getName(), material: prim.getMaterial() ? prim.getMaterial().getName() : '', tex: texSize(prim.getMaterial()), attrs: {} };
      for (const [a, k] of Object.entries(ATTRS)) {
        const acc = prim.getAttribute(a);
        if (!acc) continue;
        fs.writeFileSync(path.join(dir, `${name}.${a}.bin`), Buffer.from(floats(acc, k).buffer));
        entry.attrs[a] = k;
      }
      const ind = prim.getIndices(), n = prim.getAttribute('POSITION').getCount();
      const idx = ind ? Uint32Array.from(ind.getArray()) : Uint32Array.from({ length: n }, (_, i) => i);
      fs.writeFileSync(path.join(dir, `${name}.indices.bin`), Buffer.from(idx.buffer));
      entry.vertices = n;
      entry.triangles = idx.length / 3;
      index.push(entry);
    }
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index, null, 1));
    console.log('dumped', index.length, 'primitives,', index.reduce((s, e) => s + e.triangles, 0), 'triangles');
  } else if (cmd === 'apply') {
    const done = JSON.parse(fs.readFileSync(path.join(dir, 'retopo.json'), 'utf8')).prims;
    let before = 0, after = 0;
    for (const { m, p, prim } of prims) {
      const name = `m${m}p${p}`, r = done[name];
      const ind = prim.getIndices();
      before += (ind ? ind.getCount() : prim.getAttribute('POSITION').getCount()) / 3;
      if (!r || !r.ok) { after += (ind ? ind.getCount() : prim.getAttribute('POSITION').getCount()) / 3; continue; }
      const read = (a, T) => { const b = fs.readFileSync(path.join(dir, `${name}.out.${a}.bin`)); return new T(b.buffer, b.byteOffset, b.byteLength / T.BYTES_PER_ELEMENT); };
      for (const [a, k] of Object.entries(ATTRS)) {
        const old = prim.getAttribute(a);
        if (!old) continue;
        const acc = doc.createAccessor().setType(k === 2 ? 'VEC2' : k === 3 ? 'VEC3' : 'VEC4').setArray(Float32Array.from(read(a, Float32Array))).setBuffer(old.getBuffer());
        prim.setAttribute(a, acc);
      }
      const idx = read('indices', Uint32Array);
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from(idx)).setBuffer((ind || prim.getAttribute('POSITION')).getBuffer()));
      after += idx.length / 3;
    }
    // the attributes come back as plain floats: compress them as stream_lods.cjs compresses every level
    await doc.transform(F.dequantize(), F.prune(), F.meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 12, quantizeTexcoord: 16, quantizeColor: 10, quantizeGeneric: 12 }));
    await io.write(out, doc);
    console.log('triangles', before, '->', after, ' bytes', fs.statSync(src).size, '->', fs.statSync(out).size);
  } else {
    console.error('usage: node retopo_io.cjs dump <in.glb> <dir> | apply <in.glb> <dir> <out.glb>');
    process.exit(1);
  }
})().catch(e => { console.error(e); process.exit(1); });
