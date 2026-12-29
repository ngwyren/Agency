'use strict';
/* The shading of the app's coarser furniture levels, put right from the finest one. No corner moves.
   node blender/level_normals.cjs <scene folder: stream.json and stream/> <out folder>
   (last, after quad_levels.cjs and trim_unseen.cjs; glTF Transform 4, meshoptimizer 1.x, GT_MODULES as there. ONLY=key,key
   for some models: they can run side by side, each writes its numbers to <key>.json)

   A level made by joining faces keeps its corners' normals. Where a bevel was joined away the corner of a wide flat top
   still leans over with it, and the lean is spread over the whole top: a desk with a blue wash across a third of it, a
   screen with a dark triangle, and both gone the moment a zoom brings the finer level.
     1  The finest level is sampled: places on its surface with the normal it is lit by there.
     2  Every quad of levels 1 to 3 is compared with it, inside and near its corners. A quad that is BETTER degrees or more
        off on average gets corners of its own, with the normal found just inside each, or its flat one, if that is closer.
        All others keep the corners they share.
     3  Of a pile of paper (PILES) every third sheet is enough on these levels: they lie a tenth of a millimetre apart.
   Level 0 is not touched. The files are read back: every corner where it was, two triangles to a quad, none lost. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { check } = require('./quad_levels.cjs');
const req = process.env.GT_MODULES
  ? require('node:module').createRequire(path.join(path.resolve(process.env.GT_MODULES), 'x.js'))
  : require;
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { MeshoptDecoder, MeshoptEncoder } = req('meshoptimizer');

const PILES = { 'paper-piles-pile-5': { material: 'paper', every: 3 } };
const SAMPLES = 260e3, // places on the finest level
  BETTER = 1.5, // degrees
  WORTH = 0.3, // a file is written again only if its shading comes this many degrees closer on average
  INSET = 0.06, // how far inside its corner a quad's normal is looked up, as a share of the way to its middle
  FACING = 0.55; // a place counts only if its face looks the same way, give or take 57 degrees

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  unit = a => {
    const l = Math.hypot(...a);
    return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : null;
  },
  blend = (p, w) => [0, 1, 2].map(c => p[0][c] * w[0] + p[1][c] * w[1] + p[2][c] * w[2]),
  degrees = (a, b) => (Math.acos(Math.min(1, Math.max(-1, dot(a, b)))) * 180) / Math.PI;

// the parts of a file in the model's own metres: corners, normals, and the way back for a normal
function parts(doc) {
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix(),
      col = c => [M[4 * c], M[4 * c + 1], M[4 * c + 2]],
      det = dot(col(0), cross(col(1), col(2))),
      inv = [cross(col(1), col(2)), cross(col(2), col(0)), cross(col(0), col(1))].map(v => v.map(x => x / det)); // rows
    const out3 = n => unit([0, 1, 2].map(c => inv[0][c] * n[0] + inv[1][c] * n[1] + inv[2][c] * n[2])), // inverse transpose
      back = n => unit([dot(col(0), n), dot(col(1), n), dot(col(2), n)]);
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION'),
        nor = p.getAttribute('NORMAL'),
        e = [],
        P = [],
        N = [];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, e);
        P.push([0, 1, 2].map(c => M[c] * e[0] + M[4 + c] * e[1] + M[8 + c] * e[2] + M[12 + c]));
        if (nor) N.push(out3(nor.getElement(i, e)) || [0, 1, 0]);
      }
      out.push({ p, P, N, back, I: Array.from(p.getIndices().getArray()), material: p.getMaterial()?.getName() || '' });
    }
  }
  return out;
}

// places on the finest level, in a grid of cells: `near(point, facing, material)` is the normal the closest one is lit by
function surface(list) {
  const faces = [];
  let area = 0;
  for (const { P, N, I, material } of list)
    if (N.length)
      for (let t = 0; t < I.length; t += 3) {
        const at = [P[I[t]], P[I[t + 1]], P[I[t + 2]]],
          c = cross(sub(at[1], at[0]), sub(at[2], at[0])),
          face = unit(c);
        if (!face) continue;
        const a = Math.hypot(...c) / 2;
        area += a;
        faces.push({ at, n: [N[I[t]], N[I[t + 1]], N[I[t + 2]]], face, a, material });
      }
  const cell = Math.sqrt(area / SAMPLES) * 2.5,
    grid = new Map(),
    key = (x, y, z) => (x + 5e4) * 1e10 + (y + 5e4) * 1e5 + (z + 5e4);
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const f of faces) {
    const n = Math.max(1, Math.round((f.a / area) * SAMPLES));
    for (let i = 0; i < n; i++) {
      const r = Math.sqrt(random()),
        s = random(),
        w = n === 1 ? [1 / 3, 1 / 3, 1 / 3] : [1 - r, r * (1 - s), r * s],
        at = blend(f.at, w),
        k = key(...at.map(v => Math.floor(v / cell))),
        place = { at, n: unit(blend(f.n, w)) || f.face, face: f.face, material: f.material };
      if (grid.has(k)) grid.get(k).push(place);
      else grid.set(k, [place]);
    }
  }
  return (q, facing, material) => {
    const [x, y, z] = q.map(v => Math.floor(v / cell));
    for (const own of [true, false]) {
      let best = null,
        far = Infinity;
      for (let ring = 0; ring <= 6 && !(best && ring > 1 && far < ((ring - 1) * cell) ** 2); ring++)
        for (let i = -ring; i <= ring; i++)
          for (let j = -ring; j <= ring; j++)
            for (let k = -ring; k <= ring; k += Math.abs(i) === ring || Math.abs(j) === ring || !ring ? 1 : 2 * ring)
              for (const s of grid.get(key(x + i, y + j, z + k)) || []) {
                if ((own && s.material !== material) || dot(s.face, facing) < FACING) continue;
                const d = (s.at[0] - q[0]) ** 2 + (s.at[1] - q[1]) ** 2 + (s.at[2] - q[2]) ** 2;
                if (d < far) ((far = d), (best = s));
              }
      if (best) return best.n;
    }
    return null;
  };
}

// where a triangle's shading is looked at: near its corners, along its sides, in its middle
const LOOK = [
  [0.86, 0.07, 0.07],
  [0.07, 0.86, 0.07],
  [0.07, 0.07, 0.86],
  [0.46, 0.46, 0.08],
  [0.46, 0.08, 0.46],
  [0.08, 0.46, 0.46],
  [1 / 3, 1 / 3, 1 / 3],
];

/* New normals for the quads of one part that need them: a list of [corner in the index list, normal]; and how far its shading
   was off and is, in degree square metres. */
function better({ P, N, I, material }, near) {
  const made = new Map(),
    sum = { area: 0, was: 0, is: 0, bad: 0, badWas: 0, quads: 0 };
  for (let q = 0; q < I.length; q += 6) {
    const at = [0, 1, 2, 3, 4, 5].map(k => P[I[q + k]]),
      c = [0, 3].map(t => cross(sub(at[t + 1], at[t]), sub(at[t + 2], at[t]))),
      face = c.map(unit),
      whole = unit([0, 1, 2].map(k => c[0][k] + c[1][k]));
    if (!whole) continue;
    const middle = [0, 1, 2].map(k => at.reduce((s, v) => s + v[k], 0) / 6);
    const area = c.map(v => Math.hypot(...v) / 2);
    const looks = [];
    for (const t of [0, 1])
      if (face[t])
        for (const w of LOOK) {
          const n = near(blend(at.slice(3 * t, 3 * t + 3), w), face[t], material);
          if (n) looks.push({ t, w, n, a: area[t] / LOOK.length });
        }
    const all = looks.reduce((s, l) => s + l.a, 0);
    if (!all) continue;
    const off = normals =>
      looks.reduce((s, l) => {
        const n = unit(blend(normals.slice(3 * l.t, 3 * l.t + 3), l.w));
        return s + l.a * (n ? degrees(n, l.n) : 90);
      }, 0) / all;
    const now = [0, 1, 2, 3, 4, 5].map(k => N[I[q + k]]),
      was = off(now);
    let is = was,
      pick = null;
    if (was > BETTER) {
      const inside = at.map((v, k) => {
        const t = face[k < 3 ? 0 : 1] || whole;
        return (
          near(
            [0, 1, 2].map(x => v[x] + (middle[x] - v[x]) * INSET),
            t,
            material,
          ) || now[k]
        );
      });
      // the two ends of the diagonal belong to both triangles: one normal each
      for (let a = 0; a < 3; a++) for (let b = 3; b < 6; b++) if (I[q + a] === I[q + b]) inside[b] = inside[a];
      for (const normals of [inside, at.map(() => whole)]) {
        const o = off(normals);
        if (o < is - (pick ? 0 : BETTER)) ((is = o), (pick = normals));
      }
    }
    if (pick) {
      sum.quads++;
      pick.forEach((n, k) => made.set(q + k, n));
    }
    sum.area += all;
    sum.was += was * all;
    sum.is += is * all;
    if (was > 8) sum.badWas += all;
    if (is > 8) sum.bad += all;
  }
  return { made, sum };
}

// the part with these corners' normals changed: a corner is doubled only where its quads now differ
function dress(doc, part, made) {
  const { p, I, back } = part,
    N = p.getAttribute('NORMAL'),
    buffer = N.getBuffer(),
    to = new Map(),
    from = [],
    e = [];
  const scratch = doc
    .createAccessor()
    .setType(N.getType())
    .setNormalized(N.getNormalized())
    .setArray(N.getArray().slice(0, N.getElementSize()));
  const index = I.map((i, k) => {
    let raw = null;
    if (made.has(k)) {
      N.getElement(i, e);
      e.splice(0, 3, ...back(made.get(k)));
      scratch.setElement(0, e);
      raw = scratch.getArray().slice();
    }
    const key = raw ? i + '/' + raw.join() : '' + i;
    if (!to.has(key)) {
      to.set(key, from.length);
      from.push([i, raw]);
    }
    return to.get(key);
  });
  scratch.dispose();
  for (const name of p.listSemantics()) {
    const a = p.getAttribute(name),
      size = a.getElementSize(),
      old = a.getArray(),
      array = new old.constructor(from.length * size);
    from.forEach(([i, raw], k) => array.set(name === 'NORMAL' && raw ? raw : old.subarray(i * size, (i + 1) * size), k * size));
    p.setAttribute(
      name,
      doc.createAccessor().setType(a.getType()).setNormalized(a.getNormalized()).setBuffer(buffer).setArray(array),
    );
  }
  p.setIndices(
    doc
      .createAccessor()
      .setType('SCALAR')
      .setBuffer(buffer)
      .setArray(from.length < 65535 ? Uint16Array.from(index) : Uint32Array.from(index)),
  );
}

// the index list of a pile with only every n-th sheet of it: a sheet is what hangs together, they are counted from below
function thinned({ P, I }, every) {
  const up = P.map((_, i) => i),
    top = i => {
      while (up[i] !== i) i = up[i] = up[up[i]];
      return i;
    },
    at = new Map();
  P.forEach((v, i) => (at.has(v.join()) ? (up[top(i)] = top(at.get(v.join()))) : at.set(v.join(), i)));
  for (let t = 0; t < I.length; t += 3) for (const k of [1, 2]) up[top(I[t + k])] = top(I[t]);
  const low = new Map();
  for (const i of I) low.set(top(i), Math.min(low.get(top(i)) ?? Infinity, P[i][1]));
  const order = [...low].sort((a, b) => a[1] - b[1]).map(s => s[0]),
    stay = new Set(order.filter((_, k) => (order.length - 1 - k) % every === 0)); // the uppermost always
  return I.filter(i => stay.has(top(i)));
}

const areaOf = list =>
  list.reduce((s, { P, I }) => {
    for (let t = 0; t < I.length; t += 3) s += Math.hypot(...cross(sub(P[I[t + 1]], P[I[t]]), sub(P[I[t + 2]], P[I[t]]))) / 2;
    return s;
  }, 0);

if (require.main === module)
  (async () => {
    const [source, dest] = process.argv.slice(2);
    if (!source || !dest) {
      console.error('usage: node blender/level_normals.cjs <scene folder> <out folder>');
      process.exit(1);
    }
    const st = JSON.parse(fs.readFileSync(path.join(source, 'stream.json'), 'utf8'));
    await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
    fs.mkdirSync(path.join(dest, 'stream'), { recursive: true });
    const sizes = d =>
      d
        .getRoot()
        .listAccessors()
        .reduce((s, a) => s + a.getCount() * a.getElementSize() * 4, 0);
    for (const id of process.env.ONLY ? process.env.ONLY.split(',') : Object.keys(st.models)) {
      const m = st.models[id],
        near = surface(parts(await io.read(path.join(source, 'stream', m.files[0])))),
        notes = [];
      for (let L = 1; L < m.files.length; L++) {
        const file = m.files[L],
          doc = await io.read(path.join(source, 'stream', file)),
          before = sizes(doc),
          all = { area: 0, was: 0, is: 0, bad: 0, badWas: 0, quads: 0 };
        const pile = PILES[id],
          todo = [];
        for (const part of parts(doc)) {
          if (pile && part.material === pile.material) part.I = thinned(part, pile.every);
          if (!part.N.length) continue;
          const { made, sum } = better(part, near);
          for (const k in all) all[k] += sum[k];
          todo.push([part, made]);
        }
        const changed = pile || all.was - all.is >= WORTH * all.area;
        if (changed) for (const [part, made] of todo) dress(doc, part, made);
        notes.push(
          `L${L} ${(all.was / all.area).toFixed(2)}>${(all.is / all.area).toFixed(2)} deg, over 8: ${((100 * all.badWas) / all.area).toFixed(1)}>${((100 * all.bad) / all.area).toFixed(1)}%, ${changed ? all.quads + ' quads' : 'kept'}`,
        );
        if (!changed) continue; // the file in use stays
        for (const a of doc.getRoot().listAccessors()) if (a.listParents().every(p => p.propertyType === 'Root')) a.dispose();
        const want = parts(doc),
          areas = doc
            .getRoot()
            .listMeshes()
            .map(mesh =>
              areaOf(mesh.listPrimitives().map(p => ({ P: rows(p.getAttribute('POSITION')), I: p.getIndices().getArray() }))),
            ),
          out = path.join(dest, 'stream', file);
        await io.write(out, doc);
        const back = await io.read(out),
          got = parts(back);
        m.tris[L] = check(back, file, areas);
        assert.equal(got.length, want.length, file);
        want.forEach((w, k) => {
          assert.equal(got[k].I.length, w.I.length, file);
          // the same triangles in the same order; the packing may start one at another of its corners
          for (let c = 0; c < w.I.length; c += 3) {
            const far = [0, 1, 2].map(turn =>
              Math.max(...[0, 1, 2].map(e => Math.hypot(...sub(w.P[w.I[c + e]], got[k].P[got[k].I[c + ((e + turn) % 3)]])))),
            );
            assert(Math.min(...far) < 1e-6, file + ': a corner moved');
          }
        });
        m.bytes[L] = fs.statSync(out).size;
        m.vram[L] += sizes(back) - before;
        if (st.urls) delete st.urls[file];
      }
      console.log(id.padEnd(34), m.tris.join('/').padEnd(26), notes.join(' | '));
      if (process.env.ONLY) fs.writeFileSync(path.join(dest, `${id}.json`), JSON.stringify(m));
    }
    if (!process.env.ONLY) fs.writeFileSync(path.join(dest, 'stream.json'), JSON.stringify(st) + '\n');
  })().catch(e => {
    console.error(e);
    process.exit(1);
  });

function rows(a) {
  return Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, []));
}
