/* Mesh housekeeping: instancing and merging static meshes, freeing them, bounds, de-quantizing, finite checks. */
import { T } from './core.js';
import { shared } from './materials.js';

const skinned = root => {
  let k = false;
  root.traverse(o => {
    if (o.isSkinnedMesh || (o.morphTargetInfluences && o.morphTargetInfluences.length)) k = true;
  });
  return k;
};
function mergeStatic(root) {
  root.updateMatrixWorld(true);
  // a model placed many times (12 chairs, 13 iMacs) arrives as one shared geometry: draw all its copies in one call
  // (instancing) instead of copying its triangles once per copy
  const users = new Map();
  root.traverse(o => {
    if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !o.userData.keep && o.material && !Array.isArray(o.material)) {
      const k = o.geometry.uuid + '|' + o.material.uuid,
        l = users.get(k);
      if (l) l.push(o);
      else users.set(k, [o]);
    }
  });
  for (const list of users.values()) {
    if (list.length < 2) continue;
    const { geometry: g, material: m } = list[0],
      im = new T.InstancedMesh(g, m, list.length);
    list.forEach((o, i) => {
      im.setMatrixAt(i, o.matrixWorld);
      o.parent.remove(o);
    });
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingBox();
    im.computeBoundingSphere();
    im.castShadow = !m.transparent;
    im.receiveShadow = !m.transparent;
    root.add(im);
  }
  const buckets = new Map(),
    drop = [];
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.keep || !o.material || Array.isArray(o.material)) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    // keep what the material reads: the UV set its textures use (moved to the first set) and vertex colours
    const m = o.material,
      ch = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap']
        .map(k => m[k])
        .filter(Boolean)
        .map(t => t.channel || 0)
        .find(c => c > 0);
    if (ch && g.attributes['uv' + ch]) g.setAttribute('uv', g.attributes['uv' + ch]);
    if (ch)
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap']) if (m[k]) m[k].channel = 0;
    for (const k of Object.keys(g.attributes))
      if (k !== 'position' && k !== 'normal' && k !== 'uv' && !(k === 'color' && m.vertexColors)) g.deleteAttribute(k);
    if (!g.attributes.uv)
      g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (m.vertexColors && !g.attributes.color)
      g.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
    else if (m.vertexColors && g.attributes.color.itemSize === 4) {
      const c = g.attributes.color,
        a3 = new Float32Array(c.count * 3);
      for (let i = 0; i < c.count; i++) {
        a3[i * 3] = c.getX(i);
        a3[i * 3 + 1] = c.getY(i);
        a3[i * 3 + 2] = c.getZ(i);
      }
      g.setAttribute('color', new T.Float32BufferAttribute(a3, 3));
    } else if (m.vertexColors && g.attributes.color.normalized)
      g.setAttribute(
        'color',
        new T.Float32BufferAttribute(
          Float32Array.from({ length: g.attributes.color.count * 3 }, (_, i) =>
            g.attributes.color.getComponent(Math.floor(i / 3), i % 3),
          ),
          3,
        ),
      );
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(o.matrixWorld);
    let b = buckets.get(o.material);
    if (!b) buckets.set(o.material, (b = []));
    b.push(g);
    drop.push(o);
  });
  for (const o of drop) {
    o.parent.remove(o);
    o.geometry.dispose();
  }
  for (const [m, gs] of buckets) {
    const merged = T.BufferGeometryUtils.mergeGeometries(gs, false);
    gs.forEach(g => g.dispose());
    if (!merged) continue;
    const mesh = new T.Mesh(merged, m);
    mesh.castShadow = !m.transparent;
    mesh.receiveShadow = !m.transparent; // no shadow shows on clear glass, and its panes lie several deep
    root.add(mesh);
  }
}
// the pictures a material uses, each once
function texturesOf(m) {
  const out = new Set();
  for (const k in m) {
    const v = m[k];
    if (v && v.isTexture) out.add(v);
  }
  return out;
}
function disposeTree(root) {
  root.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) {
      if (shared.has(m)) continue;
      for (const t of texturesOf(m)) t.dispose();
      m.dispose();
    }
  });
}
function boundsOf(root) {
  const box3 = new T.Box3(),
    tmp = new T.Box3();
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh || o.userData.noNav || !o.geometry || !o.geometry.attributes.position) return;
    for (let p = o; p; p = p.parent) if (p.visible === false) return;
    if (o.isInstancedMesh || o.isSkinnedMesh) {
      o.computeBoundingBox();
      tmp.copy(o.boundingBox);
    } else {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      tmp.copy(o.geometry.boundingBox);
    }
    tmp.applyMatrix4(o.matrixWorld);
    box3.union(tmp);
  });
  return box3;
}

// compressed meshes store positions, normals and UVs as small integers; the app moves, merges and ray-casts geometry,
// so turn them back into plain floats once at load (the GPU cost is the same, the download stays small)
const WHOLE = {
  Int8Array: 127,
  Uint8Array: 255,
  Int16Array: 32767,
  Uint16Array: 65535,
  Uint32Array: 4294967295,
  Int32Array: 2147483647,
}; // what stands for 1 in a normalised integer
function unquantize(root) {
  const done = new Set();
  root.traverse(o => {
    const g = o.isMesh && o.geometry;
    if (!g || done.has(g)) return;
    done.add(g);
    for (const [k, a] of Object.entries(g.attributes)) {
      if (!/^(position|normal|tangent|color|uv\d*)$/.test(k)) continue; // skinIndex stays integer: GPU skinning reads it as uvec4
      if (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized) continue;
      // read straight from the array: a getX() for each number took several times as long, in the middle of a zoom
      const n = a.itemSize,
        f = new Float32Array(a.count * n),
        from = a.isInterleavedBufferAttribute ? a.data.array : a.array,
        stride = a.isInterleavedBufferAttribute ? a.data.stride : n,
        start = a.isInterleavedBufferAttribute ? a.offset : 0,
        whole = (a.normalized && WHOLE[from.constructor.name]) || 1;
      for (let i = 0, p = start, q = 0; i < a.count; i++, p += stride)
        for (let c = 0; c < n; c++) f[q++] = whole === 1 ? from[p + c] : Math.max(from[p + c] / whole, -1);
      g.setAttribute(k, new T.BufferAttribute(f, n));
    }
  });
}
// One bad vertex (a NaN position or a zero-length normal) turns its pixels into NaN, and the screen-space passes
// (reflections, TRAA) then smear it over the whole office as a black slab. Positions must be finite or the part is
// left out; normals that are not finite or not unit length are worked out again from the triangles.
function finiteGeometry(geo) {
  const P = geo.attributes.position;
  if (!P) return false;
  for (const v of P.array) if (!Number.isFinite(v)) return (geo.userData.finite = false);
  const N = geo.attributes.normal;
  let bad = !N;
  if (N && N.array instanceof Float32Array && !N.isInterleavedBufferAttribute) {
    const a = N.array;
    for (let i = 0; i < a.length && !bad; i += 3) {
      const l = a[i] * a[i] + a[i + 1] * a[i + 1] + a[i + 2] * a[i + 2];
      bad = !(l > 0.25 && l < 2);
    }
  } else if (N)
    for (let i = 0; i < N.count && !bad; i++) {
      const x = N.getX(i),
        y = N.getY(i),
        z = N.getZ(i),
        l = x * x + y * y + z * z;
      bad = !(l > 0.25 && l < 2);
    }
  if (bad) {
    geo.deleteAttribute('normal');
    geo.computeVertexNormals();
  }
  return (geo.userData.finite = true);
}

export { boundsOf, disposeTree, finiteGeometry, mergeStatic, skinned, texturesOf, unquantize };
