'use strict';
/* The app's furniture as quads, at every level of detail, without changing what is drawn.
   node blender/quad_levels.cjs <scene folder: stream.json and stream/> <out folder>
   (glTF Transform 4, meshoptimizer 1.x; set GT_MODULES to a node_modules folder that has them. ONLY=key,key for some models)

   A glTF file can hold triangles only, so a quad is stored as two triangles in a row that share its diagonal: triangles
   2k and 2k+1 of every part are one quad. The levels came out of a simplifier as loose triangles; this tool pairs them.
     1  Two triangles that lie flat together (FOLD, SMOOTH below), have the same material and make a convex face become a
        quad. The best shaped go first, then the pairs are traded along alternating paths (Edmonds' matching) until as many
        triangles as possible have a partner.
     2  A triangle left over is paired across a fold instead: the edge the two share gets a point in its middle, which makes
        a four-cornered face of each of them, on its own side of the fold. On an open edge one triangle does it alone.
   No triangle is thrown away but those with no area, no corner moves, and a new point lies in the middle of a straight edge
   (to the file's own 16-bit rounding) with the mean of its ends' normals, colours and UVs. So the surface is the one the
   level had, and far fewer triangles are added than by splitting each into three quads.
   It reads its files back and checks them: pairs share a diagonal, the area is the same. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const req = process.env.GT_MODULES
  ? require('node:module').createRequire(path.join(path.resolve(process.env.GT_MODULES), 'x.js'))
  : require;
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { MeshoptDecoder, MeshoptEncoder } = req('meshoptimizer');

const cos = d => Math.cos((d * Math.PI) / 180);
const FOLD = cos(40), // two triangles of one quad: their planes at most this far apart (Blender's own Tris to Quads limit)
  SMOOTH = cos(30), // and the normals their shared corners carry
  CORNER = cos(176); // a quad's corner opens at most this wide

const indices = p =>
  p.getIndices()
    ? Uint32Array.from(p.getIndices().getArray())
    : Uint32Array.from({ length: p.getAttribute('POSITION').getCount() }, (_, i) => i);
const floats = a => {
  const n = a.getCount(),
    k = a.getElementSize(),
    f = new Float64Array(n * k),
    e = [];
  for (let i = 0; i < n; i++) {
    a.getElement(i, e);
    for (let c = 0; c < k; c++) f[i * k + c] = e[c];
  }
  return f;
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  unit = a => {
    const l = Math.hypot(...a);
    return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
  };

// every triangle of a mesh, its corners welded by place across the parts
function read(mesh) {
  const parts = mesh.listPrimitives().map(p => {
    assert(p.getMode() === 4 && !p.listTargets().length);
    const N = p.getAttribute('NORMAL'),
      U = p.getMaterial()?.getBaseColorTexture() ? p.getAttribute('TEXCOORD_0') : null;
    return { p, I: indices(p), P: floats(p.getAttribute('POSITION')), N: N && floats(N), U: U && floats(U) };
  });
  const seen = new Map(),
    at = [],
    tris = [];
  parts.forEach((part, k) => {
    const { I, P } = part,
      w = new Int32Array(P.length / 3);
    for (let i = 0; i < w.length; i++) {
      const key = P[i * 3] + ',' + P[i * 3 + 1] + ',' + P[i * 3 + 2];
      let id = seen.get(key);
      if (id === undefined) {
        seen.set(key, (id = at.length));
        at.push([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
      }
      w[i] = id;
    }
    for (let i = 0; i < I.length; i += 3) {
      const v = [I[i], I[i + 1], I[i + 2]],
        c = v.map(x => w[x]);
      if (c[0] === c[1] || c[1] === c[2] || c[0] === c[2]) continue; // draws nothing
      const n = cross(sub(at[c[1]], at[c[0]]), sub(at[c[2]], at[c[0]]));
      tris.push({ k, v, c, n: unit(n), area: Math.hypot(...n) / 2 });
    }
  });
  return { parts, at, tris };
}

/* Edmonds' matching on top of the pairs there already are. next[v] lists v's neighbours; mate[v] is its partner or -1.
   Each of the first `seekers` vertices without one looks for a path that gives it one. A search that fails can never be of use to a later one, so
   what it went through is left out from then on. */
function match(next, mate, seekers = next.length) {
  const n = next.length,
    parent = new Int32Array(n).fill(-1),
    base = Int32Array.from({ length: n }, (_, i) => i),
    even = new Uint8Array(n),
    dead = new Uint8Array(n),
    mark = new Int32Array(n);
  let stamp = 0;
  const common = (a, b) => {
    stamp++;
    for (let v = base[a]; ; v = base[parent[mate[v]]]) {
      mark[v] = stamp;
      if (mate[v] < 0) break;
    }
    let v = base[b];
    while (mark[v] !== stamp) v = base[parent[mate[v]]];
    return v;
  };
  for (let root = 0; root < seekers; root++) {
    if (mate[root] >= 0 || dead[root] || !next[root].length) continue;
    const queue = [root],
      touched = new Set([root]);
    even[root] = 1;
    let end = -1;
    const flower = (v, b, child, into) => {
      while (base[v] !== b) {
        into.add(base[v]).add(base[mate[v]]);
        parent[v] = child;
        child = mate[v];
        v = parent[mate[v]];
      }
    };
    search: for (let q = 0; q < queue.length; q++) {
      const v = queue[q];
      for (const u of next[v]) {
        if (dead[u] || base[v] === base[u] || mate[v] === u) continue;
        if (u === root || (mate[u] >= 0 && parent[mate[u]] >= 0)) {
          const b = common(v, u),
            into = new Set();
          flower(v, b, u, into);
          flower(u, b, v, into);
          for (const x of touched)
            if (into.has(base[x])) {
              base[x] = b;
              if (!even[x]) {
                even[x] = 1;
                queue.push(x);
              }
            }
        } else if (parent[u] < 0) {
          parent[u] = v;
          touched.add(u);
          if (mate[u] < 0) {
            end = u;
            break search;
          }
          touched.add(mate[u]);
          even[mate[u]] = 1;
          queue.push(mate[u]);
        }
      }
    }
    for (let u = end; u >= 0; ) {
      const v = parent[u],
        then = mate[v];
      mate[u] = v;
      mate[v] = u;
      u = then;
    }
    for (const x of touched) {
      if (end < 0) dead[x] = 1;
      parent[x] = -1;
      base[x] = x;
      even[x] = 0;
    }
  }
  return mate;
}

function quads(mesh) {
  const { parts, at, tris } = read(mesh),
    n = tris.length;
  const edges = new Map();
  tris.forEach((t, i) => {
    for (let e = 0; e < 3; e++) {
      const a = t.c[e],
        b = t.c[(e + 1) % 3],
        key = a < b ? a * at.length + b : b * at.length + a;
      let l = edges.get(key);
      if (!l) edges.set(key, (l = []));
      l.push([i, e]);
    }
  });
  // what the pair of triangles i and j would be as one face, across edges ei and ej: how far from a rectangle, or -1
  const shape = (i, ei, j, ej) => {
    const s = tris[i],
      t = tris[j];
    if (s.k !== t.k || s.c[ei] !== t.c[(ej + 1) % 3] || !s.area || !t.area) return -1;
    const flat = dot(s.n, t.n);
    if (flat < FOLD) return -1;
    const { N, U } = parts[s.k];
    for (const [x, y] of [
      [s.v[ei], t.v[(ej + 1) % 3]],
      [s.v[(ei + 1) % 3], t.v[ej]],
    ]) {
      if (N && N[x * 3] * N[y * 3] + N[x * 3 + 1] * N[y * 3 + 1] + N[x * 3 + 2] * N[y * 3 + 2] < SMOOTH) return -1;
      if (U && Math.abs(U[x * 2] - U[y * 2]) + Math.abs(U[x * 2 + 1] - U[y * 2 + 1]) > 1e-3) return -1;
    }
    const q = [s.c[(ei + 2) % 3], s.c[ei], t.c[(ej + 2) % 3], s.c[(ei + 1) % 3]].map(x => at[x]),
      up = unit([s.n[0] + t.n[0], s.n[1] + t.n[1], s.n[2] + t.n[2]]);
    if (q[0] === q[2]) return -1;
    let off = Math.max(0, 1 - flat); // rounding can put it under zero, which would mean no pair
    for (let c = 0; c < 4; c++) {
      const a = unit(sub(q[(c + 3) % 4], q[c])),
        b = unit(sub(q[(c + 1) % 4], q[c])),
        d = dot(a, b);
      if (dot(cross(b, a), up) <= 0 || d < CORNER) return -1;
      off += Math.abs(d);
    }
    return off;
  };
  const flat = [],
    next = Array.from({ length: n }, () => []),
    via = new Map(); // the edge a pair shares
  const link = (i, ei, j, ej) => {
    const key = i < j ? i * (2 * n) + j : j * (2 * n) + i;
    if (!via.has(key)) via.set(key, i < j ? [ei, ej] : [ej, ei]);
  };
  for (const l of edges.values()) {
    if (l.length !== 2) continue;
    const [[i, ei], [j, ej]] = l,
      off = i === j ? -1 : shape(i, ei, j, ej);
    if (off < 0) continue;
    flat.push([off, i, j]);
    link(i, ei, j, ej);
  }
  flat.sort((a, b) => a[0] - b[0]);
  const mate = new Int32Array(n).fill(-1),
    good = new Set();
  for (const [, i, j] of flat) {
    next[i].push(j);
    next[j].push(i);
    good.add(i < j ? i * (2 * n) + j : j * (2 * n) + i);
    if (mate[i] < 0 && mate[j] < 0) {
      mate[i] = j;
      mate[j] = i;
    }
  }
  match(next, mate);
  // the rest: across any edge, or alone at an open one (its partner is then a stand-in, number n + i)
  const all = next.map(l => l.slice());
  for (let i = 0; i < n; i++) all.push([]);
  const open = new Int8Array(n).fill(-1),
    more = Int32Array.from({ length: 2 * n }, (_, i) => (i < n ? mate[i] : -1));
  for (const l of edges.values()) {
    if (l.length === 1) {
      const [i, e] = l[0];
      if (open[i] < 0) {
        open[i] = e;
        all[i].push(n + i);
        all[n + i].push(i);
      }
    } else
      for (let x = 0; x < l.length; x++)
        for (let y = x + 1; y < l.length; y++) {
          const [i, ei] = l[x],
            [j, ej] = l[y];
          if (i === j) continue;
          const key = i < j ? i * (2 * n) + j : j * (2 * n) + i;
          if (via.has(key)) continue;
          link(i, ei, j, ej);
          all[i].push(j);
          all[j].push(i);
        }
  }
  match(all, more, n); // a stand-in does not look for a partner itself: it would break up good pairs
  const out = parts.map(() => []), // per part: the triangles, two for each quad
    extra = parts.map(() => new Map()), // per part: new points, by the two corners they lie between
    count = { whole: 0, halved: 0, alone: 0, left: 0 };
  const middle = (k, a, b) => {
    const { P } = parts[k],
      key = a < b ? a + ',' + b : b + ',' + a;
    let id = extra[k].get(key);
    if (id === undefined) extra[k].set(key, (id = P.length / 3 + extra[k].size));
    return id;
  };
  const halve = (i, e) => {
    const t = tris[i],
      a = t.v[e],
      b = t.v[(e + 1) % 3],
      c = t.v[(e + 2) % 3],
      m = middle(t.k, a, b);
    out[t.k].push(a, m, c, m, b, c);
  };
  for (let i = 0; i < n; i++) {
    const j = more[i];
    if (j < 0) {
      count.left++;
      const len = [0, 1, 2].map(e => Math.hypot(...sub(at[tris[i].c[e]], at[tris[i].c[(e + 1) % 3]])));
      halve(i, len.indexOf(Math.max(...len)));
    } else if (j >= n) {
      halve(i, open[i]);
      count.alone++;
    } else if (j > i) {
      const key = i * (2 * n) + j;
      if (good.has(key)) {
        out[tris[i].k].push(...tris[i].v, ...tris[j].v);
        count.whole++;
      } else {
        const [ei, ej] = via.get(key);
        halve(i, ei);
        halve(j, ej);
        count.halved += 2;
      }
    }
  }
  return { parts, out, extra, count, area: tris.reduce((s, t) => s + t.area, 0) };
}

function write(doc, mesh, made) {
  made.parts.forEach(({ p }, k) => {
    const from = [...made.extra[k].keys()].map(x => x.split(',').map(Number)),
      buffer = p.getAttribute('POSITION').getBuffer();
    if (!made.out[k].length) return p.dispose();
    if (from.length)
      for (const name of p.listSemantics()) {
        const a = p.getAttribute(name),
          size = a.getElementSize(),
          n = a.getCount(),
          Type = a.getArray().constructor,
          array = new Type((n + from.length) * size);
        array.set(a.getArray());
        const b = doc.createAccessor().setType(a.getType()).setNormalized(a.getNormalized()).setBuffer(buffer).setArray(array),
          x = [],
          y = [];
        from.forEach(([i, j], at) => {
          a.getElement(i, x);
          a.getElement(j, y);
          let m = x.map((v, c) => (v + y[c]) / 2);
          if (name === 'NORMAL') {
            const l = Math.hypot(...m);
            m = l > 1e-3 ? m.map(v => v / l) : x.slice();
          } else if (name === 'TANGENT') m[3] = x[3];
          if (name === 'POSITION' && !(array instanceof Float32Array) && !a.getNormalized()) m = m.map(Math.round);
          b.setElement(n + at, m);
        });
        p.setAttribute(name, b);
      }
    const n = p.getAttribute('POSITION').getCount();
    p.setIndices(
      doc
        .createAccessor()
        .setType('SCALAR')
        .setBuffer(buffer)
        .setArray(n < 65535 ? Uint16Array.from(made.out[k]) : Uint32Array.from(made.out[k])),
    );
  });
}

// a file read back: triangles 2k and 2k+1 of every part share an edge, run opposite ways along it, and none is lost
function check(doc, name, areas) {
  let tris = 0;
  doc
    .getRoot()
    .listMeshes()
    .forEach((mesh, at) => {
      let area = 0;
      for (const p of mesh.listPrimitives()) {
        const I = indices(p),
          P = floats(p.getAttribute('POSITION')),
          N = p.getAttribute('NORMAL'),
          pt = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
        assert(I.length % 6 === 0, name + ': an odd triangle');
        for (let i = 0; i < I.length; i += 6) {
          const c = [0, 1, 2, 3, 4, 5].map(x => pt(I[i + x])),
            s = c.map(String);
          let shared = 0;
          for (let a = 0; a < 3; a++)
            for (let b = 0; b < 3; b++) if (s[a] === s[3 + ((b + 1) % 3)] && s[(a + 1) % 3] === s[3 + b]) shared++;
          assert(shared === 1, name + ': two triangles in a row that are not one quad');
          for (const o of [0, 3]) area += Math.hypot(...cross(sub(c[o + 1], c[o]), sub(c[o + 2], c[o]))) / 2;
        }
        if (N) {
          const v = floats(N);
          for (let i = 0; i < v.length; i += 3)
            assert(Math.abs(Math.hypot(v[i], v[i + 1], v[i + 2]) - 1) < 0.15, name + ': a bad normal');
        }
        tris += I.length / 3;
      }
      assert(Math.abs(area - areas[at]) <= 1e-3 * areas[at], `${name}: area ${areas[at]} became ${area}`);
    });
  return tris;
}

module.exports = { quads, match, check };
if (require.main === module)
  (async () => {
    const [source, dest] = process.argv.slice(2);
    if (!source || !dest) {
      console.error('usage: node blender/quad_levels.cjs <scene folder> <out folder>');
      process.exit(1);
    }
    const st = JSON.parse(fs.readFileSync(path.join(source, 'stream.json'), 'utf8'));
    await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
    fs.mkdirSync(path.join(dest, 'stream'), { recursive: true });
    const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null,
      report = {};
    for (const [key, m] of Object.entries(st.models)) {
      if (only && !only.has(key)) continue;
      const was = m.tris.slice();
      report[key] = [];
      for (let L = 0; L < m.files.length; L++) {
        const file = m.files[L],
          doc = await io.read(path.join(source, 'stream', file)),
          sizes = d =>
            d
              .getRoot()
              .listAccessors()
              .reduce((s, a) => s + a.getCount() * a.getElementSize() * 4, 0),
          before = sizes(doc),
          areas = [],
          sum = { whole: 0, halved: 0, alone: 0, left: 0 };
        for (const mesh of doc.getRoot().listMeshes()) {
          const made = quads(mesh);
          write(doc, mesh, made);
          areas.push(made.area);
          for (const c in sum) sum[c] += made.count[c];
        }
        for (const a of doc.getRoot().listAccessors()) if (a.listParents().every(p => p.propertyType === 'Root')) a.dispose();
        const out = path.join(dest, 'stream', file);
        await io.write(out, doc);
        const back = await io.read(out);
        m.tris[L] = check(back, file, areas);
        assert.equal(m.tris[L], 2 * (sum.whole + sum.halved + sum.alone + sum.left), file);
        m.bytes[L] = fs.statSync(out).size;
        m.vram[L] += sizes(back) - before;
        if (st.urls) delete st.urls[file];
        report[key].push(sum);
      }
      console.log(
        key.padEnd(34),
        was.join('/').padEnd(26),
        '->',
        m.tris.join('/').padEnd(26),
        JSON.stringify(report[key].map(s => Object.values(s))),
      );
    }
    fs.writeFileSync(path.join(dest, 'stream.json'), JSON.stringify(st) + '\n');
    fs.writeFileSync(path.join(dest, 'report.json'), JSON.stringify(report));
  })().catch(e => {
    console.error(e);
    process.exit(1);
  });
