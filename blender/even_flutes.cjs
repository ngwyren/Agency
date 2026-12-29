'use strict';
/* The ribs of the office's fluted glass, made again in the shell: one width everywhere, and every face turned outwards.
   node blender/even_flutes.cjs <studio-shell.glb> <out.glb>     (glTF Transform 4, meshoptimizer 1.x; GT_MODULES as in quad_levels.cjs)

   The glass walls were stretched when the rooms were laid out, and the ribs with them: beside the doors they came out five
   times as wide as on the walls. On one side of every wall they also faced inwards, so both sides had to be drawn at once,
   and the two layers showed as stray vertical lines. Each wall now has whole ribs of about PITCH, with the profile of
   build_office_plan.py, in quads. TEXCOORD_0.x runs across a rib from 0 to 1: the app shades it by that (studioPane). */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const req = process.env.GT_MODULES
  ? require('node:module').createRequire(path.join(path.resolve(process.env.GT_MODULES), 'x.js'))
  : require;
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS, EXTMeshoptCompression } = req('@gltf-transform/extensions');
const { MeshoptDecoder, MeshoptEncoder } = req('meshoptimizer');

const PITCH = 0.0425, // metres
  OFF = 0.018, // from the middle of the wall to the foot of a rib
  DEEP = 0.012,
  STEPS = 4; // quads round a rib

function ribs([x0, y0, z0], [x1, y1, z1]) {
  const alongX = x1 - x0 > z1 - z0,
    from = alongX ? x0 : z0,
    long = alongX ? x1 - x0 : z1 - z0,
    middle = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2;
  const n = Math.max(1, Math.round(long / PITCH)),
    half = long / n / 2,
    out = { position: [], normal: [], uv: [], index: [], count: n, wide: 2 * half };
  for (let i = 0; i < n; i++)
    for (const side of [-1, 1]) {
      const first = out.position.length / 3;
      for (let k = 0; k <= STEPS; k++) {
        const a = (Math.PI * k) / STEPS,
          b = Math.min(Math.PI * 0.86, Math.max(Math.PI * 0.14, a)); // the light in the groove between two ribs stays soft
        const along = from + half * (2 * i + 1 - Math.cos(a)),
          off = middle + side * (OFF + DEEP * Math.sin(a));
        const nl = -Math.cos(b) / half,
          no = Math.sin(b) / DEEP,
          size = Math.hypot(nl, no);
        for (const [y, v] of [
          [y0, 0],
          [y1, 1],
        ]) {
          out.position.push(...(alongX ? [along, y, off] : [off, y, along]));
          out.normal.push(...(alongX ? [nl / size, 0, (side * no) / size] : [(side * no) / size, 0, nl / size]));
          out.uv.push(k / STEPS, v);
        }
      }
      for (let k = 0; k < STEPS; k++) {
        const [a, b, c, d] = [0, 2, 3, 1].map(j => first + 2 * k + j); // foot, next foot, next head, head
        out.index.push(...(side > 0 === alongX ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
      }
    }
  return out;
}

const bytes = accessor => {
  const a = accessor.getArray();
  return Buffer.from(a.buffer, a.byteOffset, a.byteLength);
};

(async () => {
  const [from, to] = process.argv.slice(2);
  assert(from && to && path.resolve(from) !== path.resolve(to), 'two different files, please');
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder }),
    doc = await io.read(from),
    buffer = doc.getRoot().listBuffers()[0];
  const boxOf = node => {
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity],
      M = node.getWorldMatrix(),
      v = [];
    for (const p of node.getMesh().listPrimitives()) {
      const P = p.getAttribute('POSITION');
      for (let i = 0; i < P.getCount(); i++) {
        P.getElement(i, v);
        for (let c = 0; c < 3; c++) {
          const w = M[c] * v[0] + M[4 + c] * v[1] + M[8 + c] * v[2] + M[12 + c];
          lo[c] = Math.min(lo[c], w);
          hi[c] = Math.max(hi[c], w);
        }
      }
    }
    return [lo, hi];
  };
  const isRibs = node =>
    node
      .getMesh()
      ?.listPrimitives()
      .some(p => p.getMaterial()?.getName() === 'fluted_glass');
  const walls = doc.getRoot().listNodes().filter(isRibs),
    boxes = new Map(walls.map(n => [n.getName(), boxOf(n)]));
  let before = 0,
    after = 0;
  for (const node of walls) {
    const [p, more] = node.getMesh().listPrimitives();
    assert(!more && !node.getParentNode(), `${node.getName()}: one mesh at the top of the scene expected`);
    before += p.getIndices().getCount() / 3;
    const made = ribs(...boxes.get(node.getName()));
    after += made.index.length / 3;
    const old = [...p.listAttributes(), p.getIndices()];
    const set = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    p.setAttribute('POSITION', set('VEC3', Float32Array.from(made.position)));
    p.setAttribute('NORMAL', set('VEC3', Float32Array.from(made.normal)));
    p.setAttribute('TEXCOORD_0', set('VEC2', Float32Array.from(made.uv)));
    p.setIndices(set('SCALAR', Uint16Array.from(made.index)));
    for (const a of old) if (a.listParents().length < 2) a.dispose(); // no other mesh uses it
    node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
    console.log(node.getName(), `${made.count} ribs of ${(1000 * made.wide).toFixed(1)} mm`);
  }
  // packed as the furniture is; no number is rounded for it
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(to, doc);

  // read back: the walls where they were, and every triangle's winding and normals pointing away from the middle
  const again = await io.read(to);
  const nodes = doc.getRoot().listNodes(),
    kept = again.getRoot().listNodes();
  assert.equal(kept.length, nodes.length);
  nodes.forEach((node, i) => {
    assert.equal(kept[i].getName(), node.getName());
    const was = node.getWorldMatrix();
    assert(
      kept[i].getWorldMatrix().every((x, c) => Math.abs(x - was[c]) < 1e-6),
      `${node.getName()} moved`,
    );
    const parts = node.getMesh()?.listPrimitives() || [];
    parts.forEach((p, j) => {
      const q = kept[i].getMesh().listPrimitives()[j];
      assert.equal(q.getMaterial().getName(), p.getMaterial().getName());
      assert.equal(q.getIndices().getCount(), p.getIndices().getCount());
      for (const s of p.listSemantics())
        assert(
          Buffer.compare(bytes(q.getAttribute(s)), bytes(p.getAttribute(s))) === 0,
          `${node.getName()} ${s} changed in packing`,
        );
    });
  });
  for (const node of again.getRoot().listNodes().filter(isRibs)) {
    const was = boxes.get(node.getName()),
      now = boxOf(node);
    for (let e = 0; e < 2; e++)
      for (let c = 0; c < 3; c++) assert(Math.abs(was[e][c] - now[e][c]) < 0.0006, `${node.getName()} moved`);
    const p = node.getMesh().listPrimitives()[0],
      at = i => p.getAttribute('POSITION').getElement(i, []),
      normal = i => p.getAttribute('NORMAL').getElement(i, []),
      I = p.getIndices().getArray(),
      thin = now[1][0] - now[0][0] < now[1][2] - now[0][2] ? 0 : 2,
      middle = (now[0][thin] + now[1][thin]) / 2;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [at(I[t]), at(I[t + 1]), at(I[t + 2])],
        u = b.map((x, j) => x - a[j]),
        w = c.map((x, j) => x - a[j]);
      const face = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const out = Math.sign(a[thin] + b[thin] + c[thin] - 3 * middle);
      assert(face[thin] * out > 0, `${node.getName()}: a face is turned inwards`);
      for (const i of [I[t], I[t + 1], I[t + 2]])
        assert(normal(i)[thin] * out > 0, `${node.getName()}: a normal is turned inwards`);
    }
  }
  console.log(`triangles ${before} -> ${after}, bytes ${fs.statSync(from).size} -> ${fs.statSync(to).size}`);
})();
