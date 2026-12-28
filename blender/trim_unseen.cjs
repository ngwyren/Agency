'use strict';
/* Takes out of the app's furniture what nobody can ever see, and keeps the rest as it is: quads, corners and all.
   node blender/trim_unseen.cjs <scene folder: stream.json and stream/> <out folder>
   (after quad_levels.cjs; glTF Transform 4, meshoptimizer 1.x, GT_MODULES as there. ONLY=key,key for some models, LEVEL=n
   for one level: they can run side by side, each writes its numbers to <key>.<level>.json)

     1  Things that are not wanted (GONE below) and parts stream.json hides ("hide") leave the files, at every level.
     2  At the levels drawn up close (all but the coarsest) a quad goes when no view reaches it: undersides, the backs of
        parts pressed together, what is shut inside a case. The app's camera is orthographic and always looks down, 18 to 70
        degrees off the vertical (core.js), so the model is looked at from VIEWS directions over a wider cap than that. In
        each one a depth picture of it is drawn, and a quad is kept if any of its points is not clearly behind that picture.
        Every doubt keeps it: a pixel and its eight neighbours all have to be in front, by more than a pixel's width; see-
        through and cut-out materials cover nothing; next to a small quad that is seen, the ones it touches stay too.
        Only the model itself covers its parts, not the desk it stands on, so the furniture can still be moved about.
        On a large model a pixel is wide, so small things on it are looked at a second time, piece by piece, from up close.
     3  Texture coordinates go where the material has no picture to put there.
   The coarsest level keeps its undersides: it casts the shadows and gives the walking grid its obstacles.
   Then old and new are drawn from other directions, chosen at random within the camera's reach, and compared pixel by pixel. */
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

/* By material. The meeting table comes laid: bottles, a laptop, a keyboard, microphones, a phone, a cup, pads and pens. Only
   the table itself stays (LAS_...). It has to be cut from files that still have every quad of its top: what stood on it hid
   some, and they are seen now. */
const GONE = { 'modern-white-conference-room-set': /^(?!LAS_)/ };
const KEEP = /^kit-books/; // coloured book by book, told apart by their corners when they load (dressBooks in studio.js)
const VIEWS = 320,
  WIDEST = 1.32, // radians off the vertical (the camera stops at 1.22)
  FINEST = 0.0003, // metres a pixel, or
  LARGEST = 1600, // pixels across the model, whichever is coarser
  CELL = 0.4; // metres: the pieces a large model is looked at in, up close

const threeName = s => s.replace(/\s/g, '_').replace(/[[\].:/]/g, ''); // as GLTFLoader spells the names "hide" is matched with

// every triangle of the file where it stands: corners, whether it covers what is behind it, both its sides drawn or one
function triangles(doc) {
  const parts = [],
    xyz = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix(),
      e = [];
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION'),
        I = p.getIndices().getArray(),
        m = p.getMaterial(),
        at = new Float64Array(pos.getCount() * 3);
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, e);
        for (let c = 0; c < 3; c++) at[3 * i + c] = M[c] * e[0] + M[4 + c] * e[1] + M[8 + c] * e[2] + M[12 + c];
      }
      const clear =
        !!m &&
        (m.getAlphaMode() !== 'OPAQUE' ||
          !!m.getExtension('KHR_materials_transmission') ||
          /glass|crystal|clear/i.test(m.getName()));
      parts.push({ p, I, first: xyz.length / 9, covers: !clear, both: !m || m.getDoubleSided() });
      for (const i of I) xyz.push(at[3 * i], at[3 * i + 1], at[3 * i + 2]);
    }
  }
  const n = xyz.length / 9,
    covers = new Uint8Array(n),
    both = new Uint8Array(n);
  parts.forEach((q, k) => {
    const end = k + 1 < parts.length ? parts[k + 1].first : n;
    covers.fill(+q.covers, q.first, end);
    both.fill(+q.both, q.first, end);
  });
  return { parts, n, xyz: Float64Array.from(xyz), covers, both };
}

// a model looked at along `dir` (from the model to the eye): its corners on the picture, and the picture's scale and size;
// `like` is another model's, to be drawn over that one
function camera(tris, dir, fine, large, like) {
  const [x, y, z] = dir,
    l = Math.hypot(x, z),
    [rx, rz] = l > 1e-6 ? [z / l, -x / l] : [1, 0],
    ux = y * rz,
    uy = z * rx - x * rz,
    uz = -y * rx;
  const { n, xyz } = tris,
    s = new Float64Array(n * 9);
  let a0 = Infinity,
    a1 = -Infinity,
    b0 = Infinity,
    b1 = -Infinity;
  for (let i = 0; i < n * 9; i += 3) {
    const a = xyz[i] * rx + xyz[i + 2] * rz,
      b = xyz[i] * ux + xyz[i + 1] * uy + xyz[i + 2] * uz;
    s[i] = a;
    s[i + 1] = b;
    s[i + 2] = xyz[i] * x + xyz[i + 1] * y + xyz[i + 2] * z;
    if (a < a0) a0 = a;
    if (a > a1) a1 = a;
    if (b < b0) b0 = b;
    if (b > b1) b1 = b;
  }
  const px = Math.max(fine, (a1 - a0) / large, (b1 - b0) / large),
    frame = like || { a0, b0, px, w: Math.ceil((a1 - a0) / px) + 5, h: Math.ceil((b1 - b0) / px) + 5 };
  for (let i = 0; i < n * 9; i += 3) {
    s[i] = (s[i] - frame.a0) / frame.px + 2;
    s[i + 1] = (s[i + 1] - frame.b0) / frame.px + 2;
  }
  return { ...frame, s };
}

/* Every pixel whose middle lies on triangle i, row by row. Without `slack` the triangle is drawn into `depth`; with it, tells
   whether one of its pixels is not clearly behind the picture: over it or within `slack` of it, there or right beside. */
function cover({ s, w, h }, i, depth, slack = -1) {
  const o = 9 * i,
    ax = s[o],
    ay = s[o + 1],
    bx = s[o + 3] - ax,
    by = s[o + 4] - ay,
    cx = s[o + 6] - ax,
    cy = s[o + 7] - ay,
    area = bx * cy - by * cx;
  if (Math.abs(area) < 1e-9) return false;
  const az = s[o + 2],
    zb = (s[o + 5] - az) / area,
    zc = (s[o + 8] - az) / area,
    left = Math.min(0, bx, cx),
    right = Math.max(0, bx, cx),
    y0 = Math.max(1, Math.ceil(ay + Math.min(0, by, cy) - 0.5)),
    y1 = Math.min(h - 2, Math.floor(ay + Math.max(0, by, cy) - 0.5)),
    turn = area > 0 ? 1 : -1;
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - ay;
    // on the inside of each edge: g * dx + k >= 0
    let from = left,
      to = right;
    for (let e = 0; e < 3; e++) {
      const g = turn * (e === 0 ? cy : e === 1 ? -by : by - cy),
        k = turn * (e === 0 ? -dy * cx : e === 1 ? dy * bx : area + dy * (cx - bx));
      if (g > 0) from = Math.max(from, -k / g);
      else if (g < 0) to = Math.min(to, -k / g);
      else if (k < 0) to = -Infinity;
    }
    const x1 = Math.min(w - 2, Math.floor(ax + to - 0.5));
    for (let x = Math.max(1, Math.ceil(ax + from - 0.5)); x <= x1; x++) {
      const dx = x + 0.5 - ax,
        z = az + (dx * cy - dy * cx) * zb + (dy * bx - dx * by) * zc,
        k = y * w + x;
      if (slack < 0) {
        if (z > depth[k]) depth[k] = z;
      } else if (open(depth, w, k, z + slack)) return true;
    }
  }
  return false;
}
function open(depth, w, k, z) {
  return (
    z >= depth[k] ||
    z >= depth[k - 1] ||
    z >= depth[k + 1] ||
    z >= depth[k - w] ||
    z >= depth[k - w - 1] ||
    z >= depth[k - w + 1] ||
    z >= depth[k + w] ||
    z >= depth[k + w - 1] ||
    z >= depth[k + w + 1]
  );
}
const PLACES = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1 / 3, 1 / 3, 1 / 3],
  [0.5, 0.5, 0],
  [0, 0.5, 0.5],
  [0.5, 0, 0.5],
]; // looked at as well, for triangles smaller than a pixel
function shows(cam, i, depth) {
  const { s, w, px } = cam,
    o = 9 * i;
  for (const [a, b, c] of PLACES) {
    const x = a * s[o] + b * s[o + 3] + c * s[o + 6],
      y = a * s[o + 1] + b * s[o + 4] + c * s[o + 7];
    if (open(depth, w, Math.floor(y) * w + Math.floor(x), a * s[o + 2] + b * s[o + 5] + c * s[o + 8] + px)) return true;
  }
  return cover(cam, i, depth, px);
}
// draws all of a model that is drawn at all, or just what covers
function picture(tris, cam, all) {
  const depth = new Float64Array(cam.w * cam.h).fill(-1e3);
  for (let i = 0; i < tris.n; i++) if ((all || tris.covers[i]) && (tris.both[i] || facing(cam, i) > 0)) cover(cam, i, depth);
  return depth;
}
// which way triangle i faces on the picture: over 0 is towards the eye
const facing = ({ s }, i) => {
  const o = 9 * i;
  return (s[o + 3] - s[o]) * (s[o + 7] - s[o + 1]) - (s[o + 4] - s[o + 1]) * (s[o + 6] - s[o]);
};

// which of these quads some view reaches; the picture is of them alone, but all of the model stands in it
// (`worth`: with fewer than this left after a look round, the rest are kept unseen or not)
function reached(tris, quads, worth = 0) {
  const { xyz, both } = tris,
    some = { n: 2 * quads.length, xyz: new Float64Array(18 * quads.length) },
    seen = new Uint8Array(quads.length);
  quads.forEach((q, k) => some.xyz.set(xyz.subarray(18 * q, 18 * q + 18), 18 * k));
  let left = quads.length,
    px = 0;
  for (let step = 0; step < VIEWS && left; step++) {
    if (step === 40 && left < worth) return { seen: seen.fill(1), px };
    const v = (step * 131) % VIEWS, // steep and flat, all round, from the start
      y = 1 - ((v + 0.5) / VIEWS) * (1 - Math.cos(WIDEST)),
      turn = v * Math.PI * (3 - Math.sqrt(5)),
      r = Math.sqrt(1 - y * y),
      dir = [r * Math.cos(turn), y, r * Math.sin(turn)];
    const cam = camera(tris, dir, 0, 1, camera(some, dir, FINEST, LARGEST)),
      depth = picture(tris, cam, false);
    px = Math.max(px, cam.px);
    quads.forEach((q, k) => {
      if (seen[k]) return;
      for (let i = 2 * q; i < 2 * q + 2 && !seen[k]; i++)
        if ((both[i] || facing(cam, i) > 0) && shows(cam, i, depth)) seen[k] = 1;
      left -= seen[k];
    });
  }
  return { seen, px };
}

function seenQuads(tris) {
  const { n, xyz } = tris,
    all = Array.from({ length: n / 2 }, (_, q) => q),
    { seen, px } = reached(tris, all),
    fine = new Float64Array(n / 2).fill(px); // how sharp the picture was that told
  const long = all.map(q => {
    let l = 0;
    for (let c = 0; c < 6; c++) {
      const a = 18 * q + 3 * c,
        b = 18 * q + 3 * (c - (c % 3) + ((c + 1) % 3));
      l = Math.max(l, Math.hypot(xyz[a] - xyz[b], xyz[a + 1] - xyz[b + 1], xyz[a + 2] - xyz[b + 2]));
    }
    return l;
  });
  // on a large model a pixel is wide, and small things in it (a castor's inside) are kept for doubt: looked at again up close
  if (px > 1.5 * FINEST) {
    const cells = new Map();
    for (const q of all)
      if (seen[q] && long[q] < 12 * px) {
        const key = [0, 1, 2].map(c => Math.floor(xyz[18 * q + c] / CELL)).join();
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(q);
      }
    for (const quads of cells.values()) {
      if (quads.length < 100) continue;
      const near = reached(tris, quads, 100);
      quads.forEach((q, k) => {
        seen[q] &= near.seen[k];
        fine[q] = near.px;
      });
    }
  }
  // small quads that touch one that is seen
  const key = i => xyz[i].toFixed(6) + ',' + xyz[i + 1].toFixed(6) + ',' + xyz[i + 2].toFixed(6),
    corners = new Set(),
    keep = Uint8Array.from(seen);
  for (const q of all) if (seen[q]) for (let c = 0; c < 6; c++) corners.add(key(18 * q + 3 * c));
  for (const q of all)
    if (!seen[q] && long[q] < 4 * fine[q]) for (let c = 0; c < 6; c++) if (corners.has(key(18 * q + 3 * c))) keep[q] = 1;
  return keep;
}
// only these triangles of a part, and only the corners they use
function cut(doc, p, I) {
  const to = new Map(),
    from = [],
    index = I.map(i => {
      if (!to.has(i)) {
        to.set(i, from.length);
        from.push(i);
      }
      return to.get(i);
    });
  const buffer = p.getAttribute('POSITION').getBuffer();
  for (const name of p.listSemantics()) {
    const a = p.getAttribute(name),
      size = a.getElementSize(),
      old = a.getArray(),
      array = new old.constructor(from.length * size);
    from.forEach((i, k) => array.set(old.subarray(i * size, (i + 1) * size), k * size));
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

// old and new from `views` other directions: the share of pixels that show another place, and the worst such view
function compare(a, b, views) {
  let seed = 7,
    off = 0,
    all = 0,
    worst = 0;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let v = 0; v < views; v++) {
    const polar = 0.32 + random() * 0.9,
      turn = random() * 2 * Math.PI,
      dir = [Math.sin(polar) * Math.cos(turn), Math.cos(polar), Math.sin(polar) * Math.sin(turn)];
    const ca = camera(a, dir, 0.0004, 1200),
      cb = camera(b, dir, 0, 1, ca);
    let bad = 0,
      full = 0;
    // everything, and what stands behind the glass
    for (const everything of a.covers.includes(0) ? [true, false] : [true]) {
      const da = picture(a, ca, everything),
        db = picture(b, cb, everything);
      for (let k = 0; k < da.length; k++) {
        if (da[k] > -1e3) full++;
        if (Math.abs(da[k] - db[k]) > 1e-4) bad++;
      }
    }
    off += bad;
    all += full;
    worst = Math.max(worst, bad / full);
  }
  return { share: off / all, worst };
}

const boxOf = xyz => {
  const box = [
    [Infinity, Infinity, Infinity],
    [-Infinity, -Infinity, -Infinity],
  ];
  xyz.forEach((v, i) => {
    box[0][i % 3] = Math.min(box[0][i % 3], v);
    box[1][i % 3] = Math.max(box[1][i % 3], v);
  });
  return box.map(p => p.map(v => +v.toFixed(4) + 0));
};

const areaOf = mesh =>
  mesh.listPrimitives().reduce((sum, p) => {
    const P = p.getAttribute('POSITION'),
      I = p.getIndices().getArray(),
      a = [],
      b = [],
      c = [];
    for (let i = 0; i < I.length; i += 3) {
      P.getElement(I[i], a);
      P.getElement(I[i + 1], b);
      P.getElement(I[i + 2], c);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    }
    return sum;
  }, 0);

module.exports = { triangles, compare };
if (require.main === module)
  (async () => {
    const [source, dest] = process.argv.slice(2);
    if (!source || !dest) {
      console.error('usage: node blender/trim_unseen.cjs <scene folder> <out folder>');
      process.exit(1);
    }
    const st = JSON.parse(fs.readFileSync(path.join(source, 'stream.json'), 'utf8'));
    await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
    fs.mkdirSync(path.join(dest, 'stream'), { recursive: true });
    const only = process.env.ONLY ? process.env.ONLY.split(',') : Object.keys(st.models);
    for (const id of only) {
      if (KEEP.test(id)) continue;
      const m = st.models[id],
        was = m.tris.slice(),
        weight = m.bytes.slice(),
        notes = [];
      const hide = m.hide && new RegExp(m.hide);
      for (let L = 0; L < m.files.length; L++) {
        if (process.env.LEVEL && +process.env.LEVEL !== L) continue;
        const file = m.files[L],
          doc = await io.read(path.join(source, 'stream', file)),
          sizes = d =>
            d
              .getRoot()
              .listAccessors()
              .reduce((s, a) => s + a.getCount() * a.getElementSize() * 4, 0) +
            d
              .getRoot()
              .listTextures()
              .reduce((s, t) => s + Math.ceil((t.getSize()[0] * t.getSize()[1] * 16) / 3), 0), // (with its smaller copies)
          before = sizes(doc);
        let changed = false;
        for (const node of doc.getRoot().listNodes()) {
          const mesh = node.getMesh();
          if (!mesh) continue;
          assert(mesh.listParents().filter(p => p.propertyType === 'Node').length === 1, file + ': a mesh in two places');
          const hidden = hide && (hide.test(threeName(node.getName())) || hide.test(threeName(mesh.getName())));
          for (const p of mesh.listPrimitives()) {
            const mt = p.getMaterial();
            if (hidden || (GONE[id] && mt && GONE[id].test(mt.getName()))) {
              p.dispose();
              changed = true;
            } else if (
              !mt ||
              !['BaseColor', 'Normal', 'Occlusion', 'Emissive', 'MetallicRoughness'].some(k => mt[`get${k}Texture`]())
            )
              for (const name of p.listSemantics())
                if (name.startsWith('TEXCOORD')) {
                  p.setAttribute(name, null);
                  changed = true;
                }
          }
          if (!mesh.listPrimitives().length) mesh.dispose();
        }
        const old = triangles(doc);
        if (GONE[id] && !L) m.box = boxOf(old.xyz);
        if (L < m.files.length - 1) {
          const keep = seenQuads(old);
          if (keep.includes(0)) changed = true;
          for (const { p, I, first } of old.parts) {
            const stay = Array.from(I).filter((_, k) => keep[(first + Math.floor(k / 3)) >> 1]);
            if (!stay.length) p.dispose();
            else if (stay.length < I.length) cut(doc, p, stay);
          }
          for (const mesh of doc.getRoot().listMeshes()) if (!mesh.listPrimitives().length) mesh.dispose();
        }
        if (!changed) {
          notes.push('same');
          continue; // the file in use stays
        }
        for (const mt of doc.getRoot().listMaterials()) if (mt.listParents().every(p => p.propertyType === 'Root')) mt.dispose();
        for (const t of doc.getRoot().listTextures()) if (t.listParents().every(p => p.propertyType === 'Root')) t.dispose();
        for (const a of doc.getRoot().listAccessors()) if (a.listParents().every(p => p.propertyType === 'Root')) a.dispose();
        const areas = doc.getRoot().listMeshes().map(areaOf),
          out = path.join(dest, 'stream', file);
        await io.write(out, doc);
        const back = await io.read(out);
        m.tris[L] = check(back, file, areas);
        m.bytes[L] = fs.statSync(out).size;
        m.vram[L] += sizes(back) - before;
        if (st.urls) delete st.urls[file];
        const { share, worst } = compare(old, triangles(back), 24);
        notes.push(`${(1e6 * share).toFixed(1)}/${(1e6 * worst).toFixed(0)}`);
        assert(share < 2e-5 && worst < 2e-4, `${file}: ${share} of the picture changed, ${worst} in one view`);
      }
      console.log(
        id.padEnd(34),
        was.join('/').padEnd(26),
        '->',
        m.tris.join('/').padEnd(26),
        weight.map(b => b >> 10).join('/') + ' KB ->',
        m.bytes.map(b => b >> 10).join('/'),
        '| pixels per million that differ, mean/worst view:',
        notes.join(' '),
      );
      if (process.env.ONLY) fs.writeFileSync(path.join(dest, `${id}.${process.env.LEVEL || 'all'}.json`), JSON.stringify(m));
    }
    if (!process.env.ONLY) fs.writeFileSync(path.join(dest, 'stream.json'), JSON.stringify(st) + '\n');
  })().catch(e => {
    console.error(e);
    process.exit(1);
  });
