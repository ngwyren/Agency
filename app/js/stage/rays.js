/* Short rays against the office, quickly. three.js tests a ray against every triangle of every mesh whose box it crosses:
   one ray past the director's desk is 80 000 triangle tests, and finding which way one chair faces took a tenth of a
   second. Here each mesh's triangles are sorted once into a grid of boxes (in the mesh's own space), and a ray tests only
   the triangles in the boxes it passes. The arithmetic of a hit is three's own (the same ray in the mesh's space, the same
   triangle test, the same distance in the world), so the answers are the same to the last digit; test/rays-test.cjs checks
   that against three on the real office. */
import { T } from './core.js';

const BRUTE = 48, // a mesh of fewer triangles is tested whole
  PER_AXIS = 96;
const grids = new WeakMap(), // geometry -> its triangles in a grid (null: leave it to three)
  shapes = new WeakMap(); // mesh -> where its copies are in the world
const vA = new T.Vector3(),
  vB = new T.Vector3(),
  vC = new T.Vector3(),
  pt = new T.Vector3(),
  p0 = new T.Vector3(),
  p1 = new T.Vector3(),
  la = new T.Vector3(),
  lb = new T.Vector3(),
  wr = new T.Ray(), // the ray in the world
  lr = new T.Ray(), // and in a mesh's own space
  inv = new T.Matrix4(),
  M = new T.Matrix4(),
  L = new T.Matrix4(),
  bx = new T.Box3(),
  seg = new Float64Array(6), // the box round the ray's stretch, in the world
  tr = new T.Raycaster(), // for what the grid does not cover
  hits = [];

// a geometry's triangles, sorted into boxes; built on the first ray that comes near it and again if the geometry changes
function gridOf(geo) {
  const pos = geo.attributes.position,
    index = geo.index,
    dr = geo.drawRange;
  const pv = pos ? pos.version : 0,
    iv = index ? index.version : 0;
  let g = grids.get(geo);
  if (g && g.pos === pos && g.pv === pv && g.index === index && g.iv === iv && g.ds === dr.start && g.dc === dr.count)
    return g.grid;
  g = { pos, pv, index, iv, ds: dr.start, dc: dr.count, grid: null };
  grids.set(geo, g);
  if (!pos || (geo.morphAttributes.position && geo.morphAttributes.position.length)) return null;
  const start = Math.max(0, dr.start),
    end = Math.min(index ? index.count : pos.count, dr.start + dr.count),
    n = Math.max(0, Math.floor((end - start) / 3)),
    tri = new Uint32Array(n * 3),
    box = new Float32Array(n * 6),
    min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < n; t++) {
    const o = t * 6;
    box[o] = box[o + 1] = box[o + 2] = Infinity;
    box[o + 3] = box[o + 4] = box[o + 5] = -Infinity;
    for (let k = 0; k < 3; k++) {
      const v = index ? index.getX(start + t * 3 + k) : start + t * 3 + k;
      tri[t * 3 + k] = v;
      const p = [pos.getX(v), pos.getY(v), pos.getZ(v)];
      for (let a = 0; a < 3; a++) {
        if (p[a] < box[o + a]) box[o + a] = p[a];
        if (p[a] > box[o + 3 + a]) box[o + 3 + a] = p[a];
      }
    }
    for (let a = 0; a < 3; a++) {
      // a box held as 32-bit numbers may round inwards: widen it by one step so it still holds its triangle
      box[o + a] -= Math.abs(box[o + a]) * 1e-6 + 1e-9;
      box[o + 3 + a] += Math.abs(box[o + 3 + a]) * 1e-6 + 1e-9;
      if (box[o + a] < min[a]) min[a] = box[o + a];
      if (box[o + 3 + a] > max[a]) max[a] = box[o + 3 + a];
    }
  }
  const size = [0, 1, 2].map(a => (n ? max[a] - min[a] : 0)),
    grid = { pos, tri, n, min, max, pad: 1e-6 * Math.max(1, Math.hypot(...size)), dims: null };
  g.grid = grid;
  const wide = size.filter(s => s > 1e-9);
  if (n <= BRUTE || !wide.length) return grid;
  // about two triangles a box, the boxes as near cubes as the shape allows
  const cell = Math.pow(wide.reduce((p, s) => p * s, 1) / (n / 2), 1 / wide.length),
    dims = size.map(s => (s > 1e-9 ? Math.max(1, Math.min(PER_AXIS, Math.ceil(s / cell))) : 1)),
    step = size.map((s, a) => s / dims[a]),
    per = size.map((s, a) => (s > 1e-9 ? dims[a] / s : 0)),
    at = (v, a) => Math.max(0, Math.min(dims[a] - 1, Math.floor((v - min[a]) * per[a]))),
    count = new Uint32Array(dims[0] * dims[1] * dims[2] + 1);
  const each = (t, fn) => {
    const o = t * 6;
    for (let i = at(box[o], 0), i1 = at(box[o + 3], 0); i <= i1; i++)
      for (let j = at(box[o + 1], 1), j1 = at(box[o + 4], 1); j <= j1; j++)
        for (let k = at(box[o + 2], 2), k1 = at(box[o + 5], 2); k <= k1; k++) fn((i * dims[1] + j) * dims[2] + k);
  };
  for (let t = 0; t < n; t++) each(t, c => count[c + 1]++);
  for (let c = 1; c < count.length; c++) count[c] += count[c - 1];
  const items = new Uint32Array(count[count.length - 1]),
    fill = count.slice(0, -1);
  for (let t = 0; t < n; t++) each(t, c => (items[fill[c]++] = t));
  Object.assign(grid, { dims, step, per, first: count, items, seen: new Uint32Array(n), q: 0, half: Math.hypot(...step) / 2 });
  return grid;
}

// one triangle of a mesh against the ray, as three does it: the nearest so far, or this hit if it is nearer
function tryTri(g, t, side, world, near, far, best) {
  const tri = g.tri,
    pos = g.pos;
  vA.fromBufferAttribute(pos, tri[t * 3]);
  vB.fromBufferAttribute(pos, tri[t * 3 + 1]);
  vC.fromBufferAttribute(pos, tri[t * 3 + 2]);
  const hit =
    side === T.BackSide ? lr.intersectTriangle(vC, vB, vA, true, pt) : lr.intersectTriangle(vA, vB, vC, side === T.FrontSide, pt);
  if (!hit) return best;
  const d = wr.origin.distanceTo(pt.applyMatrix4(world));
  return d >= near && d <= far && d < best ? d : best;
}
// the nearest hit on one mesh (or one copy of an instanced one) standing in the world at `world`
function probe(g, side, world, near, far, best) {
  inv.copy(world).invert();
  lr.copy(wr).applyMatrix4(inv);
  if (!g.dims) {
    for (let t = 0; t < g.n; t++) best = tryTri(g, t, side, world, near, far, best);
    return best;
  }
  // the ray's stretch in the mesh's own space, and the boxes of the grid it may pass
  la.copy(p0).applyMatrix4(inv);
  lb.copy(p1).applyMatrix4(inv);
  const { dims, min, max, per, step, first, items, seen, pad } = g,
    a = [la.x, la.y, la.z],
    b = [lb.x, lb.y, lb.z],
    lo = [0, 0, 0],
    hi = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const s0 = Math.min(a[k], b[k]) - pad,
      s1 = Math.max(a[k], b[k]) + pad;
    if (s1 < min[k] || s0 > max[k]) return best;
    lo[k] = Math.max(0, Math.min(dims[k] - 1, Math.floor((s0 - min[k]) * per[k])));
    hi[k] = Math.max(0, Math.min(dims[k] - 1, Math.floor((s1 - min[k]) * per[k])));
  }
  if (++g.q > 4e9) {
    seen.fill(0);
    g.q = 1;
  }
  const q = g.q,
    dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2],
    len2 = dx * dx + dy * dy + dz * dz,
    reach = (g.half + pad) * (g.half + pad);
  for (let i = lo[0]; i <= hi[0]; i++)
    for (let j = lo[1]; j <= hi[1]; j++)
      for (let k = lo[2]; k <= hi[2]; k++) {
        // a box whose middle is further from the stretch than its own corner cannot be on it
        const cx = min[0] + (i + 0.5) * step[0] - a[0],
          cy = min[1] + (j + 0.5) * step[1] - a[1],
          cz = min[2] + (k + 0.5) * step[2] - a[2],
          u = len2 > 0 ? Math.max(0, Math.min(1, (cx * dx + cy * dy + cz * dz) / len2)) : 0,
          ex = cx - dx * u,
          ey = cy - dy * u,
          ez = cz - dz * u;
        if (ex * ex + ey * ey + ez * ez > reach) continue;
        const c = (i * dims[1] + j) * dims[2] + k;
        for (let s = first[c], e = first[c + 1]; s < e; s++) {
          const t = items[s];
          if (seen[t] === q) continue;
          seen[t] = q;
          best = tryTri(g, t, side, world, near, far, best);
        }
      }
  return best;
}

// where a mesh's copies are in the world: a box each (and one round them all), worked out again only when one has moved
function shapeOf(o, g) {
  const e = o.matrixWorld.elements,
    im = o.isInstancedMesh ? o.instanceMatrix : null,
    n = im ? o.count : 1;
  let s = shapes.get(o);
  if (s && s.g === g && s.im === im && s.n === n && (!im || s.iv === im.version)) {
    let same = true;
    for (let k = 0; k < 16 && same; k++) same = s.e[k] === e[k];
    if (same) return s;
  }
  s = { g, im, n, iv: im ? im.version : 0, e: Float64Array.from(e), boxes: new Float64Array(n * 6), all: new Float64Array(6) };
  s.all.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  for (let i = 0; i < n; i++) {
    bx.min.fromArray(g.min);
    bx.max.fromArray(g.max);
    bx.applyMatrix4(placeOf(o, i, !!im));
    const b = [bx.min.x, bx.min.y, bx.min.z, bx.max.x, bx.max.y, bx.max.z];
    for (let k = 0; k < 3; k++) {
      const w = 1e-6 * (1 + Math.abs(b[k]) + Math.abs(b[k + 3]));
      b[k] -= w;
      b[k + 3] += w;
      if (b[k] < s.all[k]) s.all[k] = b[k];
      if (b[k + 3] > s.all[k + 3]) s.all[k + 3] = b[k + 3];
    }
    s.boxes.set(b, i * 6);
  }
  shapes.set(o, s);
  return s;
}
// where copy i of a mesh stands in the world (the mesh itself when it is not instanced)
function placeOf(o, i, instanced) {
  if (!instanced) return o.matrixWorld;
  o.getMatrixAt(i, L);
  return M.multiplyMatrices(o.matrixWorld, L);
}
const apart = (b, o) =>
  seg[3] < b[o] || seg[0] > b[o + 3] || seg[4] < b[o + 1] || seg[1] > b[o + 4] || seg[5] < b[o + 2] || seg[2] > b[o + 5];

/* The nearest thing a ray meets under `root`, between `near` and `far` metres from (x, y, z) along (dx, dy, dz): its
   distance, the mesh and (an instanced mesh) which copy; null when it meets nothing. Only meshes on the ray's `layers` that
   `keep(mesh)` passes count, and not the copy `skip(mesh, copy)` names. What Raycaster.intersectObject(root, true) followed
   by a search for the first such hit gives, without the triangles the ray never comes near. */
function castRay(root, layers, x, y, z, dx, dy, dz, near, far, keep, skip) {
  wr.origin.set(x, y, z);
  wr.direction.set(dx, dy, dz).normalize();
  wr.at(near, p0);
  wr.at(Math.min(far, 1e5), p1); // (a ray with no end: as far as any office goes)
  for (let k = 0; k < 3; k++) {
    const u = p0.getComponent(k),
      v = p1.getComponent(k),
      w = 1e-6 * (1 + Math.abs(u) + Math.abs(v));
    seg[k] = Math.min(u, v) - w;
    seg[k + 3] = Math.max(u, v) + w;
  }
  let best = Infinity,
    object = null,
    instanceId;
  const visit = o => {
    let down = true;
    if (o.isMesh && o.layers.test(layers) && o.material !== undefined && keep(o)) {
      const own = o.isInstancedMesh ? T.InstancedMesh.prototype.raycast : T.Mesh.prototype.raycast,
        g =
          o.raycast === own && !Array.isArray(o.material) && o.geometry && o.geometry.isBufferGeometry
            ? gridOf(o.geometry)
            : null;
      if (!g) {
        // a mesh the grid does not cover (several materials, morphs, a skin, its own way of meeting a ray): three's own test
        tr.ray.copy(wr);
        tr.near = near;
        tr.far = far;
        tr.layers.mask = layers.mask;
        hits.length = 0;
        down = o.raycast(tr, hits) !== false;
        for (const h of hits)
          if (h.distance < best && !(skip && skip(o, h.instanceId))) {
            best = h.distance;
            object = h.object;
            instanceId = h.instanceId;
          }
      } else if (g.n) {
        const s = shapeOf(o, g);
        if (!apart(s.all, 0))
          for (let i = 0; i < s.n; i++) {
            if (apart(s.boxes, i * 6) || (skip && skip(o, s.im ? i : undefined))) continue;
            const d = probe(g, o.material.side, placeOf(o, i, !!s.im), near, far, best);
            if (d < best) {
              best = d;
              object = o;
              instanceId = s.im ? i : undefined;
            }
          }
      }
    }
    if (down) for (const c of o.children) visit(c);
  };
  visit(root);
  return object ? { distance: best, object, instanceId } : null;
}

export { castRay };
