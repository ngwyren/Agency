'use strict';
/* Prepare the local, solid-colour DMC office for both the viewer and quad_meshes.py.
   node blender/optimize_studio.cjs app/scene <staging folder>
   Uses glTF Transform 4, meshoptimizer 1.3 and sharp, as in stream_lods.cjs. Keep originals,
   write separate files and publish stream.json last, after decoding every output again.
   Only the furniture is static. The shell has live panels and the body has skin weights. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS, EXTMeshoptCompression } = require('@gltf-transform/extensions');
const { compactPrimitive, prune, weld } = require('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = require('meshoptimizer');
const sharp = require('sharp');

const [source, dest] = process.argv.slice(2);
const st = JSON.parse(fs.readFileSync(path.join(source, 'stream.json')));
const stats = { files: 0, before: 0, after: 0, flat: 0, duplicate: 0, bytesIn: 0, bytesOut: 0 };
const primitives = doc =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap(m => m.listPrimitives());
const indices = p =>
  p.getIndices()
    ? Uint32Array.from(p.getIndices().getArray())
    : Uint32Array.from({ length: p.getAttribute('POSITION').getCount() }, (_, i) => i);

// Detect duplicates across split normal and UV seams within a material. Preserve the
// opposite face of a single-sided sheet. Quantized positions are exact integer triples.
function clean(p, I, count) {
  const a = p.getAttribute('POSITION'),
    P = a.getArray(),
    n = a.getCount();
  const twoSided = p.getMaterial()?.getDoubleSided(),
    seen = new Map();
  const keyOf = (r, s, t) => {
    if (s < r && s < t) [r, s, t] = [s, t, r];
    else if (t < r) [r, s, t] = [t, r, s];
    if (twoSided && t < s) [s, t] = [t, s];
    return n <= 208063 ? (r * n + s) * n + t : [r, s, t].join('/');
  };
  const rep = MeshoptSimplifier.generatePositionRemap(Float32Array.from(P), 3);
  assert(P.every(Number.isFinite) && I.length % 3 === 0);
  let j = 0;
  for (let i = 0; i < I.length; i += 3) {
    const x = I[i],
      y = I[i + 1],
      z = I[i + 2];
    assert(x < n && y < n && z < n);
    const ux = P[3 * y] - P[3 * x],
      uy = P[3 * y + 1] - P[3 * x + 1],
      uz = P[3 * y + 2] - P[3 * x + 2];
    const vx = P[3 * z] - P[3 * x],
      vy = P[3 * z + 1] - P[3 * x + 1],
      vz = P[3 * z + 2] - P[3 * x + 2];
    if (uy * vz === uz * vy && uz * vx === ux * vz && ux * vy === uy * vx) {
      count.flat++;
      continue;
    }
    const key = keyOf(rep[x], rep[y], rep[z]);
    if (seen.has(key)) {
      count.duplicate++;
      continue;
    }
    seen.set(key, j);
    I[j++] = x;
    I[j++] = y;
    I[j++] = z;
  }
  // A panel can be listed twice with *different* diagonals. Detect both
  // tessellations of a convex patch, with the same winding and all four corners.
  const edges = new Map(),
    skip = new Set();
  for (let i = 0; i < j; i += 3) {
    if (skip.has(i)) continue;
    for (let k = 0; k < 3; k++) {
      const u = rep[I[i + k]],
        v = rep[I[i + ((k + 1) % 3)]],
        w = rep[I[i + ((k + 2) % 3)]];
      const opposite = edges.get(v * n + u);
      edges.set(u * n + v, i + ((k + 2) % 3));
      if (opposite === undefined || skip.has(opposite - (opposite % 3))) continue;
      const d = rep[I[opposite]];
      if (d === w) continue;
      const c0 = seen.get(keyOf(u, d, w)),
        c1 = seen.get(keyOf(d, v, w));
      if (c0 === undefined || c1 === undefined || skip.has(c0) || skip.has(c1)) continue;
      const cross = (a, b, c) => {
        const x = P[3 * b] - P[3 * a],
          y = P[3 * b + 1] - P[3 * a + 1],
          z = P[3 * b + 2] - P[3 * a + 2],
          f = P[3 * c] - P[3 * a],
          g = P[3 * c + 1] - P[3 * a + 1],
          h = P[3 * c + 2] - P[3 * a + 2];
        return [y * h - z * g, z * f - x * h, x * g - y * f];
      };
      const norm = cross(u, v, w);
      if (
        [cross(v, u, d), cross(u, d, w), cross(d, v, w)].every(
          a => norm[0] * a[0] + norm[1] * a[1] + norm[2] * a[2] > 0.998 * Math.hypot(...norm) * Math.hypot(...a),
        )
      ) {
        skip.add(c0);
        skip.add(c1);
        break;
      }
    }
  }
  if (!skip.size) return I.subarray(0, j);
  count.duplicate += skip.size;
  let write = 0;
  for (let i = 0; i < j; i += 3)
    if (!skip.has(i)) {
      I[write++] = I[i];
      I[write++] = I[i + 1];
      I[write++] = I[i + 2];
    }
  return I.subarray(0, write);
}

function positions(a) {
  const data = new Float32Array(a.getCount() * 3),
    v = [];
  for (let i = 0; i < a.getCount(); i++) {
    a.getElement(i, v);
    data.set(v, i * 3);
  }
  return data;
}

async function optimize(doc, level) {
  const root = doc.getRoot();
  for (const m of root.listMaterials()) {
    // The only images read by the miniature are cutout silhouettes, including
    // the paper tray, decal and printer. Keep their texcoords and texture transform.
    if (m.getAlphaMode() === 'OPAQUE') m.setBaseColorTexture(null);
    m.setEmissiveTexture(null).setMetallicRoughnessTexture(null).setNormalTexture(null).setOcclusionTexture(null);
  }
  for (const p of primitives(doc)) {
    assert(p.getMode() === 4 && !p.listTargets().length);
    stats.before += indices(p).length / 3;
    for (const k of p.listSemantics()) {
      if (k === 'POSITION' || k === 'NORMAL' || (k.startsWith('TEXCOORD_') && (!level || p.getMaterial()?.getBaseColorTexture())))
        continue;
      p.setAttribute(k, null);
    }
  }
  await doc.transform(prune({ keepAttributes: true }), weld());
  for (const mesh of root.listMeshes()) {
    const scale = Math.max(
      ...root
        .listNodes()
        .filter(n => n.getMesh() === mesh)
        .flatMap(n => n.getWorldScale().map(Math.abs)),
    );
    for (const p of mesh.listPrimitives()) {
      let I = clean(p, indices(p), stats);
      const pos = p.getAttribute('POSITION'),
        normal = p.getAttribute('NORMAL');
      // Preserve the original boundaries, silhouette and hard normal seams. No vertex
      // is moved. The error budget for dense interior edges is 0.1 mm in model space.
      if (I.length > 3000 && normal && !p.getMaterial()?.getBaseColorTexture() && scale > 0) {
        const weight = 0.003 / scale;
        const [small] = MeshoptSimplifier.simplifyWithAttributes(
          I,
          positions(pos),
          3,
          positions(normal),
          3,
          [weight, weight, weight],
          null,
          0,
          0.0001 / scale,
          ['ErrorAbsolute', 'LockBorder', 'PreserveFolds'],
        );
        if (small.length >= 3) I = clean(p, small, stats);
      }
      if (!I.length) {
        p.dispose();
        continue;
      }
      p.setIndices(
        doc
          .createAccessor()
          .setType('SCALAR')
          .setArray(pos.getCount() <= 65535 ? Uint16Array.from(I) : I)
          .setBuffer(pos.getBuffer()),
      );
      compactPrimitive(p);
    }
    if (!mesh.listPrimitives().length) mesh.dispose();
  }
  await doc.transform(prune({ keepAttributes: true }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: 'quantize' });
}

(async () => {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  assert.equal(st.look, 'cobalt');
  fs.mkdirSync(path.join(dest, 'stream'), { recursive: true });
  for (const [key, m] of Object.entries(st.models)) {
    const cabinet = key === 'bk-fluted-sideboard';
    for (let level = 0; level < st.levels.length; level++) {
      const original = (cabinet ? 'agency-sideboard' : key) + '.' + level + '.glb';
      const file = cabinet ? original : 'studio-' + original;
      const src = path.join(source, 'stream', original),
        out = path.join(dest, 'stream', file);
      stats.bytesIn += fs.statSync(src).size;
      if (cabinet) {
        // Native quad geometry at all four levels. Keep its hand-built edge loops.
        stats.before += m.tris[level];
        if (path.resolve(src) !== path.resolve(out)) fs.copyFileSync(src, out);
      } else {
        const doc = await io.read(src);
        await optimize(doc, level);
        await io.write(out, doc);
      }
      const check = await io.read(out),
        root = check.getRoot(),
        issues = { flat: 0, duplicate: 0 };
      const tris = primitives(check).reduce((sum, p) => {
        const N = p.getAttribute('NORMAL');
        if (N) {
          const normals = positions(N);
          for (let i = 0; i < normals.length; i += 3) {
            const l = normals[i] ** 2 + normals[i + 1] ** 2 + normals[i + 2] ** 2;
            assert(l > 0.25 && l < 2, file + ' invalid normal');
          }
        }
        return sum + clean(p, indices(p), issues).length / 3;
      }, 0);
      assert(tris && !issues.flat && !issues.duplicate, file + ' ' + JSON.stringify(issues));
      const bytes = fs.statSync(out).size;
      let vram = root.listAccessors().reduce((s, a) => s + a.getCount() * a.getElementSize() * 4, 0);
      for (const t of root.listTextures()) {
        const { width, height } = await sharp(t.getImage()).metadata();
        vram += Math.ceil((width * height * 16) / 3);
      }
      stats.files++;
      stats.after += tris;
      stats.bytesOut += bytes;
      m.files[level] = file;
      m.tris[level] = tris;
      m.bytes[level] = bytes;
      m.vram[level] = vram;
      if (st.urls) delete st.urls[original];
    }
    console.log(key, m.tris.join('/'));
  }
  fs.writeFileSync(path.join(dest, 'stream.json'), JSON.stringify(st) + '\n');
  console.log('STUDIO', JSON.stringify(stats));
})().catch(err => {
  console.error(err);
  process.exit(1);
});
