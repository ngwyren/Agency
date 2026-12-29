'use strict';
/* Better meshes for the app's furniture, seen up close: real faults mended, triangles nobody can see taken out.
   node blender/mend_meshes.cjs <scene folder: stream.json and stream/> <out folder>
   (writes level 0 only, as loose triangles. After it, in this order: studio_lods.cjs for levels 1 to 3, quad_levels.cjs to
   make quads of them all again, trim_unseen.cjs, level_normals.cjs. Give it level 0 from before trim_unseen.cjs, so the far
   levels keep the undersides they cast shadows with. glTF Transform 4, meshoptimizer 1.x, GT_MODULES as there. ONLY=key,key
   for some models: they can run side by side)

     1  drilled: a flat face with holes a millimetre and a half wide (the speaker of a screen, along its top and its bottom
        edge: nine in ten of its triangles) is laid anew without them. Such a hole is a pixel wide at the closest zoom the
        app allows, and flickers.
     2  back: an opening one looks into is closed with a panel a little inside it.
     3  lift: a mark that lies in the very same plane as what it is printed on flickers with it; it is raised by a hair.
     4  slab: a plain slab whose edges, rounded by less than a millimetre, hold forty thousand triangles is made anew in a
        few dozen quads, with the same outline, thickness and rounding.
     5  mirror: the desk with its side cabinet at the other end (its cabinet stood between the seat and the door). */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const req = process.env.GT_MODULES
  ? require('node:module').createRequire(path.join(path.resolve(process.env.GT_MODULES), 'x.js'))
  : require;
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { dequantize, meshopt, prune } = req('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder } = req('meshoptimizer');

// lengths in metres; the names are the model's in stream.json. Only what is at fault is named: every other part and every other
// model keeps the mesh it came with
const WORK = {
  'mac-studio-computer-set': {
    drilled: {
      material: /^body$/,
      faces: [
        { way: [0, 0.9881, -0.1536], deep: 0.02 },
        { way: [0, -0.9881, 0.1536], deep: 0.002 }, // the screen's ports begin a little above it
      ],
    },
    back: { material: /^bodystudio$/, facing: [0, 0, -1], wide: 0.1, inside: 0.001, over: 0.004 },
    lift: { material: /^logo$/, by: 0.0004 },
  },
  'executive-office-desk': { slab: { node: /^Plane\.?035/, material: /^dark blue/ }, mirror: true },
};
const FLAT = Math.cos((4 * Math.PI) / 180), // a face belongs to a flat one if it is turned at most this far from it
  NEAR = 1.5e-4, // a corner is in a plane if it is this near it
  RIM = 0.0004; // and how far from its outline they stay

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  size = a => Math.hypot(a[0], a[1], a[2]),
  unit = a => {
    const l = size(a);
    return l > 1e-15 ? [a[0] / l, a[1] / l, a[2] / l] : null;
  };

/* One part as plain lists: P and N per corner, I three corners a triangle, and `at`: which place each corner is at (corners in
   one place with other normals are one place). The parts here carry no picture, so there is nothing else to keep. */
function open(p) {
  const pos = p.getAttribute('POSITION'),
    nor = p.getAttribute('NORMAL'),
    P = [],
    N = [];
  for (let i = 0; i < pos.getCount(); i++) {
    P.push(pos.getElement(i, []));
    N.push(unit(nor.getElement(i, []).slice(0, 3)) || [0, 1, 0]);
  }
  return { P, N, I: Array.from(p.getIndices().getArray()) };
}
function places({ P }) {
  const seen = new Map();
  return P.map(v => {
    const key = v.map(x => Math.round(x * 2e5)).join();
    if (!seen.has(key)) seen.set(key, seen.size);
    return seen.get(key);
  });
}
function close(doc, p, { P, N, I }) {
  const to = new Map(),
    from = [],
    index = I.map(i => {
      if (!to.has(i)) {
        to.set(i, from.length);
        from.push(i);
      }
      return to.get(i);
    }),
    buffer = p.getAttribute('POSITION').getBuffer(),
    list = (rows, type) =>
      doc
        .createAccessor()
        .setType(type)
        .setBuffer(buffer)
        .setArray(Float32Array.from(from.flatMap(i => rows[i])));
  p.setAttribute('POSITION', list(P, 'VEC3'));
  p.setAttribute('NORMAL', list(N, 'VEC3'));
  p.setIndices(doc.createAccessor().setType('SCALAR').setBuffer(buffer).setArray(Uint32Array.from(index)));
}

// ear clipping, for the faces with a hole closed: `rings` of [x, y], the outer one first; triangles as numbers into them all
function ears(rings) {
  const pts = rings.flat(),
    turn = (a, b, c) => (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]),
    area = r =>
      r.reduce((s, a, i) => s + pts[a][0] * pts[r[(i + 1) % r.length]][1] - pts[r[(i + 1) % r.length]][0] * pts[a][1], 0);
  let n = 0;
  const loops = rings.map((r, k) => {
    const l = r.map(() => n++);
    return area(l) > 0 === (k === 0) ? l : l.reverse();
  });
  let ring = loops[0];
  // every other loop is joined to the outer one by a bridge, the rightmost first
  const right = l => l.reduce((m, i) => (pts[i][0] > pts[m][0] ? i : m), l[0]);
  for (const l of loops.slice(1).sort((a, b) => pts[right(b)][0] - pts[right(a)][0])) {
    const m = right(l),
      hits = (a, b, c, d) => turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
    const near = ring
      .map((v, k) => [k, Math.hypot(pts[v][0] - pts[m][0], pts[v][1] - pts[m][1])])
      .sort((a, b) => a[1] - b[1])
      .find(([k]) => {
        const v = ring[k];
        for (const r of [ring, l]) for (let i = 0; i < r.length; i++) if (hits(m, v, r[i], r[(i + 1) % r.length])) return false;
        return true;
      });
    assert(near, 'no bridge to a hole');
    const k = near[0],
      s = l.indexOf(m);
    ring = [...ring.slice(0, k + 1), ...l.slice(s), ...l.slice(0, s + 1), ...ring.slice(k)];
  }
  // An ear is a corner with no other point inside it. The plumpest goes first: no needles where there is a choice. Cutting one
  // changes its two neighbours only, and frees the corners it was the one in the way of; the rest keep what was found.
  const n0 = ring.length,
    prev = Int32Array.from(ring, (_, i) => (i + n0 - 1) % n0),
    next = Int32Array.from(ring, (_, i) => (i + 1) % n0),
    alive = new Uint8Array(n0).fill(1),
    score = new Float64Array(n0),
    waits = new Map();
  const look = i => {
    const a = ring[prev[i]],
      b = ring[i],
      c = ring[next[i]],
      t = turn(a, b, c),
      long = Math.hypot(pts[c][0] - pts[a][0], pts[c][1] - pts[a][1]);
    score[i] = -1;
    if (t <= 1e-14) return;
    for (let k = next[next[i]]; k !== prev[i]; k = next[k]) {
      const v = ring[k];
      if (v !== a && v !== b && v !== c && turn(a, b, v) >= 0 && turn(b, c, v) >= 0 && turn(c, a, v) >= 0) {
        if (!waits.has(k)) waits.set(k, []);
        waits.get(k).push(i);
        return;
      }
    }
    score[i] = t / (long * long);
  };
  for (let i = 0; i < n0; i++) look(i);
  const out = [];
  for (let left = n0; left > 3; left--) {
    let best = -1;
    for (let i = 0; i < n0; i++) if (alive[i] && score[i] > 0 && (best < 0 || score[i] > score[best])) best = i;
    if (best < 0) {
      // only points in line are left somewhere: drop the flattest
      const bent = i => Math.abs(turn(ring[prev[i]], ring[i], ring[next[i]]));
      for (let i = 0; i < n0; i++) if (alive[i] && (best < 0 || bent(i) < bent(best))) best = i;
    }
    const p = prev[best],
      q = next[best];
    out.push(ring[p], ring[best], ring[q]);
    alive[best] = 0;
    next[p] = q;
    prev[q] = p;
    look(p);
    look(q);
    for (const i of waits.get(best) || []) if (alive[i] && i !== p && i !== q) look(i);
  }
  ring = ring.filter((_, i) => alive[i]);
  return [...out, ...ring];
}

const spread = (P, list) =>
  Math.max(...[0, 1, 2].map(c => Math.max(...list.map(i => P[i][c])) - Math.min(...list.map(i => P[i][c]))));

/* A face with hundreds of holes is laid anew. (It comes in pieces that do not share their corners, and there is a second sheet
   under it with the same holes, so they cannot be found and closed one by one.) What stays is what stands round it: the edges
   of the other faces that lie in its plane are its outline, corner for corner, and a new face is spanned in that. The old one
   goes, and so does all that lies inside, the linings of the holes and the sheet below. */
function drilled(m, { way, deep }) {
  const at = places(m),
    { P, N, I } = m,
    n = unit(way),
    u = unit(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)),
    v = cross(n, u),
    count = I.length / 3,
    high = P.map(q => dot(q, n)),
    corners = t => [I[3 * t], I[3 * t + 1], I[3 * t + 2]],
    flat = [],
    levels = new Map();
  for (let t = 0; t < count; t++) {
    const [a, b, c] = corners(t),
      q = cross(sub(P[b], P[a]), sub(P[c], P[a])),
      face = unit(q);
    flat.push(!!face && dot(face, n) > FLAT);
    if (!flat[t]) continue;
    const k = Math.round(high[a] * 1e4);
    levels.set(k, (levels.get(k) || 0) + size(q));
  }
  const level = [...levels].sort((a, b) => b[1] - a[1])[0][0] / 1e4,
    on = i => Math.abs(high[i] - level) < NEAR;
  const mine = Array.from({ length: count }, (_, t) => corners(t).every(on)); // the face to be laid anew
  // the edges other faces have in this plane; those of a hole's lining are short and are left behind by the longest chain
  const from = new Map();
  for (let t = 0; t < count; t++) {
    if (mine[t]) continue;
    const c = corners(t);
    for (let e = 0; e < 3; e++) {
      const i = c[e],
        j = c[(e + 1) % 3];
      if (!on(i) || !on(j) || at[i] === at[j]) continue;
      if (!from.has(at[j])) from.set(at[j], []);
      from.get(at[j]).push([j, at[i]]); // the new face runs along it the other way
    }
  }
  let outline = [],
    longest = 0;
  for (const start of from.values())
    while (start.length) {
      const loop = [];
      for (let go = start.pop(); go; go = from.get(go[1])?.pop()) loop.push(go);
      const closed = loop[loop.length - 1][1] === at[loop[0][0]],
        w = spread(
          P,
          loop.map(x => x[0]),
        );
      if (w > longest) ((longest = w), (outline = loop.map(x => x[0])), (outline.closed = closed));
    }
  const flatOn = i => [dot(P[i], u), dot(P[i], v)],
    ring = outline.map(flatOn),
    box = [0, 1].map(c => [Math.min(...ring.map(q => q[c])), Math.max(...ring.map(q => q[c]))]);
  assert(outline.closed, 'the outline of the face is not closed');
  const inside = i => {
      const q = flatOn(i);
      return q[0] > box[0][0] - 1e-4 && q[0] < box[0][1] + 1e-4 && q[1] > box[1][0] - 1e-4 && q[1] < box[1][1] + 1e-4;
    },
    under = i => {
      const q = flatOn(i);
      return (
        level - high[i] > -NEAR &&
        level - high[i] < deep &&
        q[0] > box[0][0] + RIM &&
        q[0] < box[0][1] - RIM &&
        q[1] > box[1][0] + RIM &&
        q[1] < box[1][1] - RIM
      );
    },
    keep = [];
  for (let t = 0; t < count; t++) {
    const c = corners(t);
    if ((mine[t] && c.every(inside)) || c.every(under)) continue;
    keep.push(...c);
  }
  const first = P.length;
  for (const i of outline) {
    P.push(P[i]);
    N.push(n);
  }
  for (const k of ears([ring])) keep.push(first + k);
  const gone = (I.length - keep.length) / 3;
  m.I = keep;
  return gone;
}

// the convex outline of points in a plane, turning left, with only as many corners as it takes to stay within `off` of it
function outlineOf(points, off) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    out = (a, b, q) => ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]),
    side = list => {
      const h = [];
      for (const q of list) {
        if (h.length && h[h.length - 1][0] === q[0] && h[h.length - 1][1] === q[1]) continue;
        while (h.length > 1 && out(h[h.length - 2], q, h[h.length - 1]) > -1e-9) h.pop();
        h.push(q);
      }
      return h.slice(0, -1);
    },
    whole = [...side(pts), ...side(pts.slice().reverse())],
    n = whole.length,
    few = [];
  for (let i = 0; i < n; ) {
    few.push(whole[i]);
    let j = i + 1;
    while (j < n && whole.slice(i + 1, j + 1).every(q => Math.abs(out(whole[i], whole[(j + 1) % n], q)) <= off)) j++;
    i = j;
  }
  return few;
}

/* A slab with rounded edges made anew: the piece that holds most triangles for its size is taken out, and one with the same
   outline, thickness and rounding put in its place, in quads. It has to be a slab, lying flat: checked by its volume. */
function slab(m) {
  const at = places(m),
    { P, N, I } = m,
    up = P.map((_, i) => i),
    top = i => {
      while (up[i] !== i) i = up[i] = up[up[i]];
      return i;
    };
  for (let t = 0; t < I.length; t += 3) for (const k of [1, 2]) up[top(at[I[t + k]])] = top(at[I[t]]);
  const count = new Map();
  for (let t = 0; t < I.length; t += 3) count.set(top(at[I[t]]), (count.get(top(at[I[t]])) || 0) + 1);
  const worst = [...count].sort((a, b) => b[1] - a[1])[0][0],
    mine = I.filter(i => top(at[i]) === worst),
    pts = [...new Set(mine)].map(i => P[i]),
    [low, high] = [Math.min, Math.max].map(f => pts.reduce((x, q) => f(x, q[1]), pts[0][1])),
    line = outlineOf(
      pts.map(q => [q[2], q[0]]), // z and x, so that turning left is outwards up
      4e-5,
    ),
    n = line.length,
    edge = line.map((q, i) => {
      const w = line[(i + 1) % n],
        l = Math.hypot(w[0] - q[0], w[1] - q[1]);
      return [(w[1] - q[1]) / l, (q[0] - w[0]) / l]; // straight out
    }),
    away = q => Math.min(...line.map((c, i) => (c[0] - q[0]) * edge[i][0] + (c[1] - q[1]) * edge[i][1])),
    // the rounding ends where the top face begins to look straight up
    r = mine.reduce((x, i) => (N[i][1] > 0.9999 && high - P[i][1] < NEAR ? Math.min(x, away([P[i][2], P[i][0]])) : x), 1),
    inset = d =>
      line.map((q, i) => {
        const a = edge[(i + n - 1) % n],
          b = edge[i],
          k = d / (1 + a[0] * b[0] + a[1] * b[1]);
        return [q[0] - (a[0] + b[0]) * k, q[1] - (a[1] + b[1]) * k];
      }),
    area = l => l.reduce((s, q, i) => s + q[0] * l[(i + 1) % n][1] - l[(i + 1) % n][0] * q[1], 0) / 2;
  let volume = 0;
  for (let t = 0; t < mine.length; t += 3) volume += dot(P[mine[t]], cross(P[mine[t + 1]], P[mine[t + 2]])) / 6;
  assert(r > 0 && r < (high - low) / 2 && Math.abs(volume / (area(line) * (high - low)) - 1) < 0.01, 'not a slab');
  assert(Math.min(...pts.map(q => away([q[2], q[0]]))) > -1e-4, 'the outline is off');
  m.I = I.filter(i => top(at[i]) !== worst);
  // rings from the underside up to the top face; the rounding in two steps
  const ring = (d, y, lean) => {
    const first = P.length;
    inset(d).forEach((q, i) => {
      const a = edge[(i + n - 1) % n],
        b = edge[i],
        o = unit([a[1] + b[1], 0, a[0] + b[0]]);
      P.push([q[1], y, q[0]]);
      N.push(unit([o[0] * Math.cos(lean), Math.sin(lean), o[2] * Math.cos(lean)]));
    });
    return first;
  };
  const turns = [-90, -45, 0].map(d => (d * Math.PI) / 180),
    rings = [
      ...turns.map(a => ring(r * (1 - Math.cos(a)), low + r * (1 + Math.sin(a)), a)),
      ...turns
        .slice()
        .reverse()
        .map(a => ring(r * (1 - Math.cos(a)), high - r * (1 + Math.sin(a)), -a)),
    ];
  for (let k = 1; k < rings.length; k++)
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [rings[k - 1] + i, rings[k - 1] + ((i + 1) % n), rings[k] + ((i + 1) % n), rings[k] + i];
      m.I.push(a, b, c, a, c, d);
    }
  const cap = ears([inset(r)]);
  for (let k = 0; k < cap.length; k += 3) {
    m.I.push(...[0, 1, 2].map(c => rings[rings.length - 1] + cap[k + c]));
    m.I.push(...[0, 2, 1].map(c => rings[0] + cap[k + c]));
  }
  return { was: mine.length / 3, n, r };
}

/* The widest border that belongs to one triangle only and is seen from `facing` is the rim of the opening. The panel is the
   outline of that rim, `over` larger all round so nothing shows past it from above, and lies just behind its innermost point. */
function back(m, { facing, wide, inside, over }) {
  const at = places(m),
    { P, N, I } = m,
    sides = new Map(),
    from = new Map(),
    u = unit(cross([0, 1, 0], facing)),
    v = cross(facing, u);
  for (let t = 0; t < I.length; t += 3)
    for (let e = 0; e < 3; e++) sides.set(at[I[t + e]] + ',' + at[I[t + ((e + 1) % 3)]], [I[t + e], I[t + ((e + 1) % 3)]]);
  for (const [i, j] of sides.values())
    if (at[i] !== at[j] && !sides.has(at[j] + ',' + at[i])) {
      if (!from.has(at[i])) from.set(at[i], []);
      from.get(at[i]).push([i, at[j]]);
    }
  let rim = null,
    most = wide;
  for (const start of from.values())
    while (start.length) {
      const loop = [];
      for (let go = start.pop(); go; go = from.get(go[1])?.pop()) loop.push(go[0]);
      const range = d => Math.max(...loop.map(i => dot(P[i], d))) - Math.min(...loop.map(i => dot(P[i], d)));
      if (range(facing) > 0.005 || range(v) < wide / 4 || range(u) < most) continue;
      most = range(u);
      rim = loop;
    }
  assert(rim, 'no opening found');
  const hull = outlineOf(
      rim.map(i => [dot(P[i], u), dot(P[i], v)]),
      1e-4,
    ),
    mid = [0, 1].map(c => hull.reduce((s, q) => s + q[c], 0) / hull.length),
    depth = Math.min(...rim.map(i => dot(P[i], facing))) - inside,
    first = P.length;
  const grown = hull.map(q => {
    const d = [q[0] - mid[0], q[1] - mid[1]],
      l = Math.hypot(...d);
    return [q[0] + (d[0] / l) * over, q[1] + (d[1] / l) * over];
  });
  for (const q of grown) {
    P.push([0, 1, 2].map(c => u[c] * q[0] + v[c] * q[1] + facing[c] * depth));
    N.push(facing);
  }
  for (const k of ears([grown])) I.push(first + k);
  return most;
}

(async () => {
  const [source, dest] = process.argv.slice(2);
  if (!source || !dest) {
    console.error('usage: node blender/mend_meshes.cjs <scene folder> <out folder>');
    process.exit(1);
  }
  const st = JSON.parse(fs.readFileSync(path.join(source, 'stream.json'), 'utf8'));
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  fs.mkdirSync(path.join(dest, 'stream'), { recursive: true });
  for (const id of process.env.ONLY ? process.env.ONLY.split(',') : Object.keys(WORK)) {
    const m = st.models[id],
      job = WORK[id],
      file = m.files[0],
      doc = await io.read(path.join(source, 'stream', file)),
      notes = [];
    await doc.transform(dequantize());
    let was = 0,
      is = 0;
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      const scale = Math.max(...node.getWorldScale().map(Math.abs));
      for (const p of mesh.listPrimitives()) {
        const name = p.getMaterial()?.getName() || '';
        was += p.getIndices().getCount() / 3;
        const pictured = !!p.getMaterial()?.getBaseColorTexture();
        assert(!job.mirror || (!pictured && p.getAttribute('NORMAL')), `${file}: a part with a picture is not mirrored`);
        if (!pictured && p.getAttribute('NORMAL')) {
          const part = open(p);
          // the work is done in metres and in the model's own directions
          const W = node.getWorldMatrix(),
            turn = v => [0, 1, 2].map(c => W[c] * v[0] + W[4 + c] * v[1] + W[8 + c] * v[2]),
            home = v => [0, 1, 2].map(c => W[4 * c] * v[0] + W[4 * c + 1] * v[1] + W[4 * c + 2] * v[2]).map(x => x / scale ** 2);
          assert(Math.abs(Math.min(...node.getWorldScale().map(Math.abs)) / scale - 1) < 1e-3, `${file}: a stretched part`);
          part.P = part.P.map(v => add(turn(v), [W[12], W[13], W[14]]));
          part.N = part.N.map(v => unit(turn(v)));
          const n = part.I.length / 3;
          if (job.drilled?.material.test(name))
            for (const f of job.drilled.faces) notes.push(`a drilled face, ${drilled(part, f)} triangles less`);
          if (job.back?.material.test(name)) notes.push(`an opening ${(1e3 * back(part, job.back)).toFixed(0)} mm wide`);
          if (job.lift?.material.test(name)) part.P = part.P.map((v, i) => add(v, part.N[i], job.lift.by));
          if (job.slab?.material.test(name) && job.slab.node.test(node.getName())) {
            const { was, n, r } = slab(part);
            notes.push(`a slab of ${was} triangles, ${n} corners, rounded by ${(1e3 * r).toFixed(2)} mm`);
          }
          if (job.mirror) {
            for (const list of [part.P, part.N]) list.forEach((v, i) => (list[i] = [v[0], v[1], -v[2]]));
            for (let t = 0; t < part.I.length; t += 3) [part.I[t], part.I[t + 1]] = [part.I[t + 1], part.I[t]];
          }
          if (part.I.length / 3 !== n || job.mirror || job.lift?.material.test(name)) {
            part.P = part.P.map(v => home(sub(v, [W[12], W[13], W[14]])));
            part.N = part.N.map(v => unit(home(v)));
            for (const s of p.listSemantics()) if (s !== 'POSITION' && s !== 'NORMAL') p.setAttribute(s, null);
            close(doc, p, part);
          }
        }
        is += p.getIndices().getCount() / 3;
      }
    }
    await doc.transform(
      prune({ keepAttributes: true }),
      meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 12, quantizeTexcoord: 16 }),
    );
    const out = path.join(dest, 'stream', file);
    await io.write(out, doc);
    console.log(id.padEnd(34), was, '->', is, '|', notes.join(', '));
  }
})().catch(e => {
  console.error(e);
  process.exit(1);
});
