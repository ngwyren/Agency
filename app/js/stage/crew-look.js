/* What the crew are made of in the cobalt studio: glazed white porcelain with a coloured glass visor. All of it is worked
   out in the material itself, from the way the surface faces, so it costs a few instructions a pixel on the eight people
   and no pass, texture or light of its own.
   Everything painted on a part is placed in the model's own bind coordinates: it follows the head through every pose. */
import { T, sunFall } from './core.js';
import { studioHues } from './studio.js';

const TO_SUN = sunFall.clone().negate().normalize(),
  OFF_SUN = new T.Vector3(-0.62, 0.5, 0.6).normalize(); // a second, lower window across the room

/* How open each spot of the suit is (1: nothing near it, 0: deep in a fold): the gap round the backpack, between the legs,
   under the visor's frame. The screen's own contact shadows are half resolution, reach half a metre and are off on Low, so
   they miss folds this small. Worked out once per model, while the office opens: the surface is gathered into some thousand small
   patches, and each corner counts those that rise over its horizon and face it. */
const CELL = 0.028,
  REACH = 0.15,
  BLOCK = 0.06; // corners in the same block of space, this many metres a side, share the list of patches near enough to count
function creases(meshes) {
  if (meshes.every(o => o.geometry.attributes.crease)) return;
  // the patches, each as seven sums: middle (3) and direction (3), weighed by area, then the area
  const cells = new Map(),
    N = 7;
  for (const { geometry: g } of meshes) {
    const at = g.attributes.position,
      ix = g.index,
      count = ix ? ix.count : at.count,
      v = new Float64Array(9);
    for (let i = 0; i + 2 < count; i += 3) {
      for (let k = 0; k < 3; k++) {
        const c = ix ? ix.getX(i + k) : i + k;
        v[k * 3] = at.getX(c);
        v[k * 3 + 1] = at.getY(c);
        v[k * 3 + 2] = at.getZ(c);
      }
      const ax = v[3] - v[0],
        ay = v[4] - v[1],
        az = v[5] - v[2],
        bx = v[6] - v[0],
        by = v[7] - v[1],
        bz = v[8] - v[2],
        nx = ay * bz - az * by,
        ny = az * bx - ax * bz,
        nz = ax * by - ay * bx,
        area = Math.hypot(nx, ny, nz) / 2;
      if (!(area > 0)) continue;
      const x = (v[0] + v[3] + v[6]) / 3,
        y = (v[1] + v[4] + v[7]) / 3,
        z = (v[2] + v[5] + v[8]) / 3,
        cell = q => Math.floor(q / CELL) + 64,
        key = ((cell(x) * 128 + cell(y)) * 128 + cell(z)) * 8 + (nx > 0) * 4 + (ny > 0) * 2 + (nz > 0);
      let s = cells.get(key);
      if (!s) cells.set(key, (s = new Float64Array(N)));
      s[0] += x * area;
      s[1] += y * area;
      s[2] += z * area;
      s[3] += nx;
      s[4] += ny;
      s[5] += nz;
      s[6] += area;
    }
  }
  const P = new Float64Array(cells.size * N);
  let at0 = 0;
  for (const s of cells.values()) {
    const l = Math.hypot(s[3], s[4], s[5]) || 1;
    for (let k = 0; k < 3; k++) {
      P[at0 + k] = s[k] / s[6];
      P[at0 + 3 + k] = s[3 + k] / l;
    }
    P[at0 + 6] = s[6];
    at0 += N;
  }
  const lists = new Map();
  function patchesNear(x, y, z) {
    const block = q => Math.floor(q / BLOCK),
      [i, j, k] = [block(x), block(y), block(z)],
      key = ((i + 64) * 128 + j + 64) * 128 + k + 64;
    let list = lists.get(key);
    if (list) return list;
    const off = (q, n) => Math.max(0, n * BLOCK - q, q - (n + 1) * BLOCK), // how far outside the block, along one axis
      most = REACH * REACH * 1.0001;
    list = [];
    for (let n = 0; n < P.length; n += N) {
      const dx = off(P[n], i),
        dy = off(P[n + 1], j),
        dz = off(P[n + 2], k);
      if (dx * dx + dy * dy + dz * dz <= most) list.push(n);
    }
    lists.set(key, list);
    return list;
  }
  for (const { geometry: g } of meshes) {
    const at = g.attributes.position,
      nor = g.attributes.normal,
      open = new Float32Array(at.count);
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i),
        y = at.getY(i),
        z = at.getZ(i),
        nx = nor.getX(i),
        ny = nor.getY(i),
        nz = nor.getZ(i);
      let shut = 0;
      for (const j of patchesNear(x, y, z)) {
        const dx = P[j] - x,
          dy = P[j + 1] - y,
          dz = P[j + 2] - z,
          r2 = dx * dx + dy * dy + dz * dz;
        if (r2 > REACH * REACH) continue;
        const up = dx * nx + dy * ny + dz * nz;
        if (up <= 0.002) continue;
        const faces = -(dx * P[j + 3] + dy * P[j + 4] + dz * P[j + 5]);
        if (faces > 0) shut += (P[j + 6] * up * faces) / (r2 * (Math.PI * r2 + P[j + 6]));
      }
      open[i] = Math.max(0, 1 - shut);
    }
    g.setAttribute('crease', new T.BufferAttribute(evened(g, open), 1));
  }
}

// each corner's value evened out with its neighbours', so the patches do not show; corners split by a texture seam stay equal
function evened(g, v, rounds = 5) {
  const at = g.attributes.position,
    ix = g.index,
    ids = new Map(),
    one = new Uint32Array(at.count);
  for (let i = 0; i < at.count; i++) {
    const near = q => Math.round(q * 1e4) + 16384,
      key = (near(at.getX(i)) * 32768 + near(at.getY(i))) * 32768 + near(at.getZ(i));
    if (!ids.has(key)) ids.set(key, ids.size);
    one[i] = ids.get(key);
  }
  let now = new Float32Array(ids.size);
  one.forEach((k, i) => (now[k] = v[i]));
  const corners = ix ? ix.count : at.count,
    corner = i => one[ix ? ix.getX(i) : i];
  for (let n = 0; n < rounds; n++) {
    const sum = now.slice(),
      count = new Float32Array(ids.size).fill(1);
    for (let i = 0; i + 2 < corners; i += 3)
      for (let e = 0; e < 3; e++) {
        const p = corner(i + e),
          q = corner(i + ((e + 1) % 3));
        sum[p] += now[q];
        sum[q] += now[p];
        count[p]++;
        count[q]++;
      }
    now = sum.map((q, i) => q / count[i]);
  }
  return v.map((_, i) => now[one[i]]);
}

// the ray the eye sees mirrored here, in the room's directions (the camera is orthographic: it looks one way everywhere)
function mirrored() {
  const F = T.TSL,
    n = F.normalView;
  return F.cameraWorldMatrix.mul(F.vec4(n.mul(n.z.mul(2)).sub(F.vec3(0, 0, 1)), 0)).xyz.normalize();
}
// a window or light panel seen in that ray: a rounded rectangle that way off, its half width and height as slopes
function panel(ray, way, w, h, soft, round = 0.08) {
  const F = T.TSL,
    x = new T.Vector3(0, 1, 0).cross(way).normalize(),
    y = way.clone().cross(x),
    along = v => ray.dot(F.vec3(v.x, v.y, v.z)),
    ahead = along(way),
    out = F.vec2(along(x), along(y))
      .div(ahead.max(0.05))
      .abs()
      .sub(F.vec2(w - round, h - round)),
    far = out.max(0).length().add(out.x.max(out.y).min(0)).sub(round);
  return F.float(1)
    .sub(F.smoothstep(-soft, soft, far))
    .mul(F.step(0.05, ahead));
}

function suit(m, lens) {
  const F = T.TSL,
    n = F.normalWorld,
    facing = F.normalView.z.clamp(0, 1),
    rim = F.pow(F.float(1).sub(facing), 2.6),
    open = F.attribute('crease', 'float'),
    ray = mirrored();
  // cool bounce on the turned-away side, whiter towards the top; the white stops short of full, so the glaze has somewhere to go
  const sky = F.smoothstep(-0.62, 0.67, n.y),
    height = F.smoothstep(0, 0.48, F.positionWorld.y),
    white = F.mix(F.color(0x99b3e2), F.color(0xfdfeff), sky.mul(0.68).add(height.mul(0.32))),
    edge = F.smoothstep(0.08, 0.87, rim).mul(sky),
    fold = F.float(1).sub(F.smoothstep(0.3, 0.86, open));
  m.colorNode = F.mix(F.mix(white, F.color(0xa6badb), edge.mul(0.88)), F.color(0x5673c4), fold.mul(0.62));
  m.aoNode = open;
  // the white floor's light from below
  const bounce = F.float(1).sub(n.y).mul(0.5).mul(height.mul(0.6).add(0.4));
  let glow = F.mix(F.color(0x597edb), F.color(0xb2c4de), sky)
    .mul(rim.mul(0.3).add(0.024))
    .add(white.mul(F.vec3(0.19, 0.2, 0.215)).mul(bounce))
    .mul(open.mul(0.75).add(0.25));
  // light passes a little way into the glaze: where the sun just stops reaching, the shade starts softly and bluer
  const sun = n.dot(F.vec3(TO_SUN.x, TO_SUN.y, TO_SUN.z));
  glow = glow.add(
    F.color(0x6d8dff).mul(
      F.smoothstep(-0.35, 0.02, sun)
        .mul(F.float(1).sub(F.smoothstep(0.02, 0.4, sun)))
        .mul(0.04),
    ),
  );
  // the visor's colour on the white around it
  if (lens) {
    const { min, max } = lens,
      mid = min.clone().add(max).multiplyScalar(0.5),
      half = max.clone().sub(min).multiplyScalar(0.5),
      away = F.positionGeometry
        .sub(F.vec3(mid.x, mid.y, mid.z))
        .div(F.vec3(half.x, half.y, half.z * 2))
        .length(),
      near = F.float(1).sub(F.smoothstep(0.85, 1.75, away));
    glow = glow.add(F.materialColor.rgb.mul(near.mul(near).mul(0.14)));
  }
  // the glaze: two windows of the room, soft, stronger towards the edge as on any glossy thing
  const gloss = F.pow(F.float(1).sub(facing), 4).mul(0.5).add(0.2);
  m.emissiveNode = glow.add(
    F.vec3(1, 1, 1).mul(
      panel(ray, TO_SUN, 0.5, 0.34, 0.13)
        .mul(1.5)
        .add(panel(ray, OFF_SUN, 0.26, 0.6, 0.16).mul(0.7))
        .mul(gloss)
        .mul(open),
    ),
  );
}

function bezel(m) {
  const F = T.TSL,
    n = F.normalWorld,
    ray = mirrored(),
    open = F.attribute('crease', 'float');
  m.colorNode = F.mix(
    F.mix(F.color(0x8196be), F.color(0xfcffff), F.smoothstep(-0.63, 0.64, n.y)),
    F.color(0x5673c4),
    F.float(1)
      .sub(F.smoothstep(0.3, 0.86, open))
      .mul(0.5),
  );
  m.aoNode = open;
  // the visor lights the inside of its frame
  const inside = F.float(1).sub(F.smoothstep(0.1, 0.8, F.normalGeometry.z));
  m.emissiveNode = F.materialColor.rgb
    .mul(inside.mul(0.16))
    .add(F.vec3(1, 1, 1).mul(panel(ray, TO_SUN, 0.42, 0.3, 0.1).mul(0.5)));
}

/* The visor is drawn solid under a clear coat (glass that showed the white face would wash its colour out), and made to
   look thick: deep at the top, lit from inside towards the bottom, a bright line where light gathers along the lower edge,
   and marks on its face that slide a little against the ones deeper in as the view turns. */
function glass(m, box) {
  const F = T.TSL,
    { min, max } = box,
    n = F.normalView,
    facing = n.z.clamp(0, 1),
    rim = F.pow(F.float(1).sub(facing), 2.6),
    ray = mirrored(),
    at = F.positionGeometry.xy.sub(F.vec2(min.x, min.y)).div(F.vec2(max.x - min.x, max.y - min.y)),
    tint = F.materialColor.rgb,
    slide = n.xy.mul(0.05),
    deep = at.sub(slide.mul(1.6)); // seen through the glass
  const y = deep.y,
    turned = F.float(1).sub(F.normalGeometry.z.clamp(0, 1)), // 0 on its face, 1 at its edge
    low = F.smoothstep(0.62, 0.02, at.y);
  m.colorNode = tint.mul(y.mul(0.7).add(0.24)).mul(F.float(1).sub(F.smoothstep(0.35, 0.95, turned).mul(0.35)));
  const body = tint.mul(y.mul(0.34).add(0.2)),
    band = F.smoothstep(0.56, 0.74, deep.y.add(deep.x.mul(0.16))),
    line = F.smoothstep(0.3, 0.52, turned)
      .mul(F.float(1).sub(F.smoothstep(0.58, 0.86, turned)))
      .mul(low),
    // the one bright mark every crewmate has, and its small echo
    mark = (x0, y0, w, h, soft) => {
      const q = at.add(slide).sub(F.vec2(x0, y0)).div(F.vec2(w, h)).length();
      return F.float(1).sub(F.smoothstep(1 - soft, 1 + soft, q));
    };
  const windows = panel(ray, TO_SUN, 0.44, 0.3, 0.035)
    .mul(0.55)
    .add(panel(ray, OFF_SUN, 0.2, 0.5, 0.05).mul(0.3));
  // glass splits light at its edge: a hint of violet above, of cyan below
  const split = F.mix(F.vec3(0.45, 0.95, 1), F.vec3(0.72, 0.6, 1), F.smoothstep(-0.4, 0.5, n.y));
  m.emissiveNode = body
    .add(F.mix(tint, F.vec3(0.66, 0.82, 1), 0.3).mul(band.mul(0.42)))
    .add(F.mix(tint, F.vec3(1), 0.45).mul(line.mul(0.85)))
    .add(F.vec3(1.5, 1.7, 1.84).mul(mark(0.3, 0.74, 0.17, 0.1, 0.16).add(mark(0.53, 0.77, 0.035, 0.055, 0.25).mul(0.7))))
    .add(F.vec3(1).mul(windows.mul(rim.mul(0.8).add(0.5))))
    .add(F.mix(tint, split, 0.55).mul(rim.mul(0.34)));
}

/* Each person's own colour is the material's colour, and the finishes read it from there (materialColor). Written into them
   as a number it made every person's shader a different one: sixteen of the heaviest to build while the office opened,
   where two do. */
const FINISH = {
  BodyColor: { roughness: 0.46, clearcoat: 0.42, clearcoatRoughness: 0.24, envMapIntensity: 0.9 },
  VisorRim: { roughness: 0.28, clearcoat: 0.5, clearcoatRoughness: 0.16, envMapIntensity: 0.9 },
  Visor: { roughness: 0.2, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.7 },
};
/* From afar the crew's suits are drawn with a quarter of their faces. The mesh is a cage of quads each cut into 4 x 4, and
   the thinner one is the same cage cut into 2 x 2: every second corner of the full mesh, so it needs no corners, skin or
   materials of its own, only a second list of faces behind the first, and changing over is one number (drawRange). It lies
   half a millimetre from the full mesh on average, 97 % of it within two, where a pixel covers three and more. The visor
   and its frame stay whole: they have few faces and a shine that shows every one. Eight people drawn twice a frame, for the
   picture and for the sun's shadow, were four tenths of all the triangles in it. */
const FAR = 0.0035; // metres to a pixel of the picture
const thinned = new Set();
let far = false;
const facesFor = g => g.setDrawRange(far ? g.userData.full : 0, far ? g.index.count - g.userData.full : g.userData.full);
function thin(g) {
  const ix = g.index,
    n = ix ? ix.count : 0;
  if (g.userData.full || !n || n % 96) return;
  const list = [];
  for (let at = 0; at < n; at += 96) {
    // one quad of the cage: 16 small ones, each two triangles (a b c, a c d)
    const next = new Map(), // the rim of the patch, corner to corner in the order the faces turn
      seen = new Map(), // in how many of the 16 each corner lies
      quads = [];
    for (let i = at; i < at + 96; i += 6) {
      const [a, b, c, a2, c2, d] = [0, 1, 2, 3, 4, 5].map(k => ix.getX(i + k));
      if (a !== a2 || c !== c2) return; // not cut that way: another model, which is always drawn whole
      const q = [a, b, c, d];
      quads.push(q);
      q.forEach((v, k) => {
        seen.set(v, (seen.get(v) || 0) + 1);
        const w = q[(k + 1) % 4];
        if (next.get(w) && next.get(w).has(v)) next.get(w).delete(v);
        else (next.get(v) || next.set(v, new Set()).get(v)).add(w);
      });
    }
    const start = [...seen.keys()].find(v => seen.get(v) === 1),
      rim = [];
    for (let v = start; v !== undefined && rim.length < 17; [v] = next.get(v) || []) {
      if (rim.length && v === start) break;
      rim.push(v);
    }
    const onRim = new Set(rim),
      inner = quads.filter(q => !q.some(v => onRim.has(v))), // the four round the middle
      middle = inner.length === 4 && inner[0].find(v => inner.every(q => q.includes(v)));
    if (rim.length !== 16 || seen.size !== 25 || middle === false || middle === undefined) return;
    for (let k = 0; k < 16; k += 4) {
      const corner = rim[k],
        ahead = rim[k + 2],
        behind = rim[(k + 14) % 16];
      list.push(corner, ahead, middle, corner, middle, behind);
    }
  }
  const all = new ix.array.constructor(n + list.length);
  all.set(ix.array.subarray(0, n));
  all.set(list, n);
  g.setIndex(new T.BufferAttribute(all, 1));
  g.userData.full = n;
  thinned.add(g);
  g.addEventListener('dispose', () => thinned.delete(g));
  facesFor(g);
}
// each frame: how many metres one pixel of the picture covers
function crewDetail(perPixel) {
  if (far ? perPixel > FAR * 0.87 : perPixel < FAR) return;
  far = !far;
  thinned.forEach(facesFor);
}

// the finish for one part of a crewmate (null: not one of its three materials, so it keeps its own)
function studioCrew(o, id) {
  const src = o.material,
    finish = src && FINISH[src.name];
  if (!finish) return null;
  const parts = o.parent.children.filter(p => p.isMesh && p.geometry && p.material),
    lens = src.name === 'Visor' ? o : parts.find(p => p.material.name === 'Visor'),
    hue = studioHues[id];
  creases(parts);
  if (!/^Visor/.test(src.name)) thin(o.geometry);
  if (lens && !lens.geometry.boundingBox) lens.geometry.computeBoundingBox();
  const m = new T.MeshPhysicalNodeMaterial({ name: src.name, side: src.side, color: hue, ...finish });
  if (src.name === 'Visor') glass(m, o.geometry.boundingBox);
  else if (src.name === 'VisorRim') bezel(m);
  else suit(m, lens && lens.geometry.boundingBox);
  return m;
}

export { crewDetail, studioCrew };
