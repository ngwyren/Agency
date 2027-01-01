/* Loading an office: a .glb file or the streamed office, its anchors, zones and walking grid. */
import { $ } from '../lib/dom.js';
import { clamp } from '../lib/util.js';
import { stageInfo } from './api.js';
import { resetView } from './camera.js';
import { chars } from './characters.js';
import { G, T, api, pinsEl, renderer, world } from './core.js';
import { buildDefault } from './default-office.js';
import { placeHome, seatOf } from './errands.js';
import { thinFlutes } from './flutes.js';
import { dropSides } from './fresh.js';
import { boundsOf, disposeTree, mergeStatic, skinned, unquantize } from './geometry.js';
import { gfxCalm } from './graphics.js';
import { fitLights, lookFor } from './lighting.js';
import { wake } from './loop.js';
import { bakedFloor, catchShadows, lumFrom, mat, prepMaterials, shadowCatcher, tameMaterials } from './materials.js';
import { buildNav } from './nav.js';
import { inbox } from './particles.js';
import { placeZoneTags } from './pins.js';
import { engine } from './pipeline.js';
import { rc, rcD, rcO, real, seatCache } from './seating.js';
import { makeStreamer } from './stream.js';
import { studioNav } from './studio-routes.js';
import { studioBase, studioFloor, studioMaterials, studioWall, throughGlass } from './studio.js';
import { A } from '../state.js';
import { STAFF } from '../team/team.js';

function openSpots(n, cx, cz) {
  // free floor cells nearest to (cx, cz), at least 1.1 m apart, with room around them
  const nav = G.nav,
    out = [],
    c0 = nav.nearestFree(...nav.cellOf({ x: cx, z: cz }));
  if (!c0) return out;
  const key = (i, j) => i * 65536 + j,
    visited = new Set([key(...c0)]),
    queue = [c0];
  for (let q = 0; q < queue.length && out.length < n && q < 200000; q++) {
    const [i, j] = queue[q],
      p = nav.centre(i, j);
    if (
      [
        [2, 0],
        [-2, 0],
        [0, 2],
        [0, -2],
      ].every(([a, b]) => nav.free(i + a, j + b)) &&
      out.every(o => Math.hypot(o.x - p.x, o.z - p.z) > 1.1)
    )
      out.push(p);
    for (const [a, b] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const k = key(i + a, j + b);
      if (!visited.has(k) && nav.free(i + a, j + b)) {
        visited.add(k);
        queue.push([i + a, j + b]);
      }
    }
  }
  return out;
}
/* a kitchen against an open edge of the floor showed its bare cabinet sides: close that edge with a wall, from the corner
   to a little past the kitchen, as tall as the office's own walls. Only where no wall stands already. */
function kitchenWalls(root, stream) {
  const B = G.bounds,
    y0 = G.floorY,
    hgt = clamp(B.max.y - y0, 2.4, 3.2),
    m = mat(0xf1f2f4, { roughness: 0.92 });
  root.updateMatrixWorld(true);
  world.updateMatrixWorld(true);
  const WB = new T.Box3(); // the room's own walls (the shell's baked walls)
  root.traverse(o => o.isMesh && /^BAKED_.*wall/i.test(o.name) && WB.expandByObject(o));
  const has = (x, z, dx, dz) => {
    rcO.set(x, y0 + hgt - 0.25, z);
    rc.set(rcO, rcD.set(dx, 0, dz));
    rc.near = 0;
    rc.far = 1.6;
    return rc.intersectObject(root, true).some(real);
  };
  for (const b of stream.boxes()) {
    if (!/kitchen/i.test(b.key)) continue;
    const [x0, , z0] = b.min,
      [x1, , z1] = b.max,
      cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2;
    const sides = [
      [B.max.x - x1, 'x', B.max.x, 1],
      [x0 - B.min.x, 'x', B.min.x, -1],
      [B.max.z - z1, 'z', B.max.z, 1],
      [z0 - B.min.z, 'z', B.min.z, -1],
    ];
    for (const [gap, ax, at, sg] of sides) {
      // looked for from the kitchen's own side, not its middle: a long kitchen's middle is too far from the wall it stands at
      // (turned into a corner, a ray from its middle fell short of the window wall and put a wall outside the glass)
      const face = (sg > 0 ? (ax === 'x' ? x1 : z1) : ax === 'x' ? x0 : z0) - sg * 0.05;
      if (gap > 0.8 || (ax === 'x' ? has(face, cz, sg, 0) : has(cx, face, 0, sg))) continue;
      // along the edge: from the floor's corner nearest the kitchen to 0.6 m past its far end
      const lo = ax === 'x' ? z0 : x0,
        hi = ax === 'x' ? z1 : x1,
        bl = ax === 'x' ? B.min.z : B.min.x,
        bh = ax === 'x' ? B.max.z : B.max.x;
      const a = lo - bl < bh - hi ? bl : Math.max(bl, lo - 0.6),
        e = lo - bl < bh - hi ? Math.min(bh, hi + 0.6) : bh,
        L = e - a,
        // as thick as the gap between the floor's edge and where the room's own walls end, so its top meets theirs
        // flush at the corner (0.12 m where they run to the edge)
        end = WB.isEmpty() ? at : ax === 'x' ? (sg > 0 ? WB.max.x : WB.min.x) : sg > 0 ? WB.max.z : WB.min.z,
        th = clamp(Math.abs(at - end), 0.12, 0.4);
      const w = new T.Mesh(new T.BoxGeometry(ax === 'x' ? th : L, hgt, ax === 'x' ? L : th).translate(0, hgt / 2, 0), m);
      const along = (a + e) / 2,
        across = at - (sg * th) / 2;
      w.position.set(ax === 'x' ? across : along, y0, ax === 'x' ? along : across);
      w.castShadow = w.receiveShadow = true;
      w.name = 'kitchen wall';
      root.add(w);
    }
  }
}
function useOffice(built) {
  gfxCalm(4000); // the new office compiles its materials over the next frames
  seatCache.clear();
  if (G.stream && G.stream !== built.stream) G.stream.stop();
  G.stream = built.stream || null;
  if (G.office) {
    world.remove(G.office);
    disposeTree(G.office);
  }
  Object.values(G.screenTex).forEach(dropSides);
  G.screenTex = {};
  if (built.custom) {
    G.trayPos = built.trayPos || null;
    G.signTex = null; // not tvTex: the studio's TV has come with the furniture by now, and set it (studio.js)
  }
  Object.assign(G, {
    office: built.root,
    standing: !!built.standing,
    cobalt: !!built.cobalt,
    anchors: built.anchors,
    pois: built.pois,
    screens: built.screens,
    keys: built.keys || {}, // where each person's keyboard is (fitScreens)
    hits: built.hits,
    boards: built.boards || [],
    name: built.name,
    custom: built.custom,
    floorY: built.floorY || 0,
    found: built.found || [],
    missing: built.missing || [],
  });
  world.add(built.root);
  lookFor(!!built.custom);
  $('#app').classList.toggle('cobalt', G.cobalt);
  G.bounds.copy(boundsOf(built.root));
  if (G.bounds.isEmpty()) G.bounds.set(new T.Vector3(-10, 0, -8), new T.Vector3(10, 3, 8));
  G.bounds.getCenter(G.center);
  G.center.y = G.floorY;
  const size = G.bounds.getSize(new T.Vector3());
  G.radius = Math.max(4, Math.hypot(size.x, size.z) / 2);
  if (built.stream) kitchenWalls(built.root, built.stream);
  if (G.cobalt) studioBase(built.root, built.stream?.boxes() || []);
  let tris = 0,
    meshes = 0;
  built.root.traverse(o => {
    if (o.isMesh && !o.userData.noNav && o.geometry && o.geometry.attributes.position) {
      meshes++;
      const g = o.geometry;
      tris += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
    }
  });
  G.tris = Math.round(tris);
  G.meshes = meshes;
  fitLights();
  G.rugs = built.stream && G.standing ? built.stream.boxes().filter(b => /rug/i.test(b.model)) : [];
  G.nav = buildNav(built.root, G.bounds, G.floorY);
  if (G.cobalt) G.nav = studioNav(G.nav);
  G.zoneCenter = {};
  for (const z of built.zones) G.zoneCenter[z.key] = { x: z.x, z: z.z };
  G.fallback = {};
  const need = ['Michael', ...STAFF, 'You'].filter(id => !G.anchors['SEAT_' + id] && !G.anchors['STAND_' + id]);
  const spots = openSpots(need.length, G.center.x, G.center.z);
  need.forEach((id, i) => {
    const p = spots[i] || { x: G.center.x + i * 0.8, z: G.center.z };
    G.fallback[id] = { x: p.x, z: p.z, yaw: Math.PI / 4, sit: false };
  });
  if (!G.anchors.STAND_Report) {
    const y = seatOf('You'),
      cell = G.nav.nearestFree(...G.nav.cellOf({ x: y.x + 1.2, z: y.z }));
    const p = cell ? G.nav.centre(...cell) : { x: y.x + 1.2, z: y.z };
    G.anchors.STAND_Report = { x: p.x, z: p.z, yaw: Math.atan2(y.x - p.x, y.z - p.z), sit: false };
  }
  placeZoneTags(built.zones);
  for (const id in chars) {
    placeHome(id);
    api.agent(id, A[id]);
  }
  for (const id in chars) if (A[id]) api.agent(id, A[id]);
  G.fc = null;
  resetView(false, G.cobalt);
  $('#stage-note').hidden = true;
  pinsEl.style.visibility = '';
  api.boards(api.lastBoards || []);
  api.tv(api.lastTv || null);
  inbox(api.lastInbox || 0);
  wake(3000);
  clearTimeout(useOffice.reset); // drop the anti-aliasing history while the new office finishes compiling (gfxCalm above)
  const reset = n => {
    if (engine) engine.resetHistory(3);
    wake(1500);
    if (n) useOffice.reset = setTimeout(reset, 1500, n - 1);
  };
  useOffice.reset = setTimeout(reset, 600, 3);
}
function useDefaultOffice() {
  useOffice(buildDefault());
}
/* A model's pictures. three's loader hands them to <img> elements, and those are unpacked on the main thread, the first
   time a picture is measured or sent to the GPU: a sharper level of furniture brings tens of megapixels at once, and the
   view froze while they were unpacked. With `bitmaps`, each picture packed in the file is unpacked away from the main
   thread instead (createImageBitmap, with the options three's own loader uses, so the texels are the file's own). Asked
   for only where no picture carries a colour profile (the streamed furniture, all WebP): a bitmap made this way ignores
   one, an <img> on WebGPU does not. It stays an <img> where bitmaps come out premultiplied (Safari before 17, Firefox
   before 98, as in three), and for a picture that cannot be unpacked this way.
   A surface's colour picture is also asked how bright it is overall (materials.js: dark tops get a satin finish). That
   used to draw the whole picture small and read it back, on the main thread; here a copy 8 pixels across is made beside
   the full one, also away from the main thread, premultiplied as an <img> is, so the answer comes out the same.
   `raw` leaves the meshes as the file packs them: the caller calls unquantize itself, when it suits the frame. */
const UA = navigator.userAgent || '',
  SAFARI = /^((?!chrome|android).)*safari/i.test(UA) ? +(/Version\/(\d+)/.exec(UA) || [0, 0])[1] : 99,
  FIREFOX = +(/Firefox\/(\d+)/.exec(UA) || [0, 999])[1],
  BITMAPS = typeof createImageBitmap === 'function' && SAFARI >= 17 && FIREFOX >= 98;
function parseGlb(buf, { bitmaps = false, raw = false } = {}) {
  const loader = new T.GLTFLoader();
  loader.register(parser => {
    const tl = new T.TextureLoader(parser.options.manager);
    tl.setCrossOrigin(parser.options.crossOrigin);
    parser.textureLoader = tl;
    if (bitmaps && BITMAPS) {
      const viaImg = parser.loadImageSource.bind(parser),
        json = parser.json,
        colours = new Set(); // the pictures that colour a surface
      for (const m of json.materials || []) {
        const ref = m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture,
          tex = ref && (json.textures || [])[ref.index],
          webp = tex && tex.extensions && tex.extensions.EXT_texture_webp;
        if (tex) colours.add(webp ? webp.source : tex.source);
      }
      parser.loadImageSource = (i, ldr) => {
        const def = json.images[i];
        if (parser.sourceCache[i] !== undefined || def.bufferView === undefined) return viaImg(i, ldr); // a second use: a clone
        const made = parser
          .getDependency('bufferView', def.bufferView)
          .then(bytes => {
            const blob = new Blob([bytes], { type: def.mimeType }),
              small = { resizeWidth: 8, resizeHeight: 8, resizeQuality: 'medium', colorSpaceConversion: 'none' };
            return Promise.all([
              createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }),
              colours.has(i) ? createImageBitmap(blob, small).catch(() => null) : null,
            ]);
          })
          .then(
            ([bitmap, small]) => {
              const t = new T.Texture(bitmap);
              t.needsUpdate = true;
              if (def.extras && typeof def.extras === 'object') Object.assign(t.userData, def.extras);
              t.userData.mimeType = def.mimeType;
              if (small) {
                lumFrom(t, small);
                small.close();
              }
              return t;
            },
            () => {
              delete parser.sourceCache[i];
              return viaImg(i, ldr);
            },
          );
        parser.sourceCache[i] = made;
        return made;
      };
    }
    return { name: 'dmc_image_textures' };
  });
  if (T.MeshoptDecoder) loader.setMeshoptDecoder(T.MeshoptDecoder); // offices exported with meshopt compression (about half the size)
  return new Promise((res, rej) => loader.parse(buf, '', res, rej)).then(g => {
    if (g.scene && !raw) unquantize(g.scene);
    return g;
  });
}
const NAMES = {
  michael: 'Michael',
  tommy: 'Tommy',
  cj: 'CJ',
  niko: 'Niko',
  franklin: 'Franklin',
  jason: 'Jason',
  trevor: 'Trevor',
  daniel: 'Michael',
  mia: 'Tommy',
  olivia: 'Niko',
  peter: 'Franklin',
  lucia: 'Trevor',
  leo: 'CJ',
  lucas: 'Jason',
  ava: 'Trevor',
  director: 'Michael',
  you: 'You',
  ban: 'You',
  user: 'You',
  me: 'You',
};
const ZONE_LABEL = {
  meeting: 'Phòng họp',
  meet: 'Phòng họp',
  hop: 'Phòng họp',
  director: 'Khu Giám đốc',
  daniel: 'Khu Giám đốc',
  michael: 'Khu Giám đốc',
  staff: 'Khu nhân viên',
  team: 'Khu nhân viên',
  approval: 'Bàn duyệt của bạn',
  you: 'Bàn duyệt của bạn',
  pantry: 'Pantry',
  coffee: 'Pantry',
  lounge: 'Góc nghỉ',
};
const ZONE_KEY = {
  meeting: 'meet',
  meet: 'meet',
  hop: 'meet',
  approval: 'you',
  you: 'you',
  director: 'dir',
  daniel: 'dir',
  michael: 'dir',
  staff: 'staff',
  team: 'staff',
};
/* Each person's computer, found from their seat: the monitor that looks at it (stream.json gives every computer model its
   display box and its keys box, in the model's own space, looking along +z). The live picture is laid exactly on that
   display, 5 mm in front of the glass and leaning back with it (the boxes can sit a millimetre or two inside a leaning
   glass, as the Mac Studio's does, and closer than that the glass wins the depth test and the picture is lost). Returns each person's keys: where a typing Minion's hands
   go (reach.js). */
/* Marks moved since the shell was made (stream.json "marks": name → [x, z] on the floor, still facing the way it did, or
   [x, z, degrees] to face a new way too, 0 along +z and 90 along +x, as a desk turned round; or name → another mark's
   name, to take that one's place and facing as the shell had it, as people trading meeting chairs do): the furniture list
   moves the desks, and the seats and labels that go with them move here. */
function moveMarks(marks, anchors, zones, pois) {
  if (!marks || typeof marks !== 'object') return;
  // a person's mark by any of their names, as the shell's are read (SEAT_Daniel is Michael's seat)
  const key = name => {
    const m = /^(SEAT|STAND|MEET)[_\s.-]+(.+)$/i.exec(name),
      id = m && NAMES[m[2].toLowerCase()];
    return id ? m[1].toUpperCase() + '_' + id : name;
  };
  const was = {};
  for (const k in anchors) was[k] = { x: anchors[k].x, z: anchors[k].z, yaw: anchors[k].yaw };
  for (const [name, at] of Object.entries(marks)) {
    if (typeof at === 'string') {
      const o = anchors[key(name)],
        p = was[key(at)];
      if (o && p) Object.assign(o, p.yaw === undefined ? { x: p.x, z: p.z } : p);
      continue;
    }
    if (!Array.isArray(at) || at.length < 2 || at.length > 3 || !at.every(Number.isFinite)) continue;
    const z = /^ZONE[_\s.-]+(.+)$/i.exec(name),
      p = /^POI[_\s.-]+(.+?)(?:\.(\d{3}))?$/i.exec(name); // POI_coffee, POI_coffee.001: the first and second coffee spots
    const o = z
      ? zones.find(q => q.key === (ZONE_KEY[z[1].toLowerCase()] || z[1].toLowerCase()))
      : p
        ? pois.filter(q => q.key.toLowerCase() === p[1].toLowerCase())[p[2] ? +p[2] : 0]
        : anchors[key(name)];
    if (!o) continue;
    o.x = at[0];
    o.z = at[1];
    if (at.length === 3 && !z) o.yaw = (at[2] * Math.PI) / 180;
  }
}
/* Parts of the shell changed since it was made, by their node names as Blender wrote them. "shellHide": taken away, such
   as a screen divider left standing where a desk island was cleared (out of the scene, so nothing draws them or walks round
   them). "shellMove": name → [dx, dz, optional dy] metres, such as the divider of a desk island that moved. */
function fixShell(root, hide, move) {
  const gone = new Set(Array.isArray(hide) ? hide.filter(n => typeof n === 'string') : []),
    by = move && typeof move === 'object' ? move : {},
    drop = [];
  root.traverse(o => {
    const name = String((o.userData && o.userData.name) || o.name),
      d = by[name];
    if (gone.has(name)) drop.push(o);
    else if (Array.isArray(d) && (d.length === 2 || d.length === 3) && d.every(Number.isFinite)) {
      const k = o.parent ? o.parent.getWorldScale(new T.Vector3()).x || 1 : 1; // shell parts hang from the unrotated root
      o.position.x += d[0] / k;
      o.position.z += d[1] / k;
      o.position.y += (d[2] || 0) / k;
      o.updateMatrixWorld(true);
    }
  });
  for (const o of drop) o.removeFromParent();
}
// a picture file of the streamed office, decoded as the glTF loader decodes the shell's own (no flip, no premultiplying)
async function lightPicture(streamed, file) {
  if (!streamed || !file) return null;
  try {
    const buf = await streamed.fetchFile(file);
    return await createImageBitmap(new Blob([buf]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } catch (e) {
    console.warn('stream: could not load ' + String(file).slice(0, 60), e);
    return null;
  }
}
const KB_IN = 0.06; // how far in from the desk's front edge each keyboard set lies (place_keyboards.py: MARGIN)
function fitScreens(screens, st, anchors) {
  const keys = {},
    glass = {},
    mons = [];
  for (const r of st.instances) {
    const info = st.models[r.m];
    if (!info || !info.screen || !Array.isArray(r.t) || r.t.length !== 16) continue;
    const M = new T.Matrix4().fromArray(r.t),
      [a, b] = info.screen;
    mons.push({
      info,
      M,
      dc: new T.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2).applyMatrix4(M),
      n: new T.Vector3(0, 0, 1).transformDirection(M),
    });
  }
  for (const id in screens) {
    const seat = anchors['SEAT_' + id] || anchors['STAND_' + id];
    if (!seat) continue;
    let best = null,
      bd = 1.6;
    for (const o of mons) {
      const dx = seat.x - o.dc.x,
        dz = seat.z - o.dc.z,
        d = Math.hypot(dx, dz);
      if (dx * o.n.x + dz * o.n.z > 0.15 && d < bd) [bd, best] = [d, o]; // nearest of those that look at the seat
    }
    if (!best) continue;
    const { info, M, n } = best,
      [a, b] = info.screen,
      m = screens[id];
    // the display's bottom is at its front (b z), its top leans back (a z); a flat one has both the same
    const P = [
      [a[0], a[1], b[2]],
      [b[0], a[1], b[2]],
      [b[0], b[1], a[2]],
      [a[0], b[1], a[2]],
    ].map(([x, y, z]) => new T.Vector3(x, y, z + 0.005).applyMatrix4(M));
    const face = new T.Vector3().crossVectors(P[1].clone().sub(P[0]), P[2].clone().sub(P[0])).dot(n) > 0; // wound to face the viewer
    m.updateWorldMatrix(true, false);
    const toLocal = m.matrixWorld.clone().invert(),
      geo = new T.BufferGeometry();
    geo.setAttribute(
      'position',
      new T.Float32BufferAttribute(
        P.flatMap(p => p.clone().applyMatrix4(toLocal).toArray()),
        3,
      ),
    );
    geo.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex(face ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
    geo.computeVertexNormals();
    m.geometry = geo; // the file's own geometry may be shared, so it is left alone
    delete m.userData.panel;
    // the glass as a rectangle a typist's head must stay in front of (reach.js): a corner, its sides, its normal
    const ux = P[1].clone().sub(P[0]),
      uy = P[3].clone().sub(P[0]);
    glass[id] = {
      o: P[0],
      ux: ux.clone().normalize(),
      uy: uy.clone().normalize(),
      lx: ux.length(),
      ly: uy.length(),
      n: n.clone(),
    };
  }
  /* the keys the person types on: the nearest in front of their seat (the keyboard at the desk's front edge), with the
     desk's top and front edge (the keyboard lies KB_IN in from it: blender/place_keyboards.py) and the keyboard's own footprint,
     which a typing Minion's body and hands must stay out of (reach.js) */
  for (const id in screens) {
    const seat = anchors['SEAT_' + id] || anchors['STAND_' + id];
    if (!seat) continue;
    let best = null,
      bd = 1;
    for (const r of st.instances) {
      const info = st.models[r.m];
      if (!info || !info.keys || !Array.isArray(r.t) || r.t.length !== 16) continue;
      const M = new T.Matrix4().fromArray(r.t),
        [ka, kb] = info.keys,
        front = new T.Vector3((ka[0] + kb[0]) / 2, kb[1], kb[2]).applyMatrix4(M), // the middle of the keys' near edge, on top
        f = new T.Vector3(0, 0, -1).transformDirection(M).setY(0).normalize(), // the way the sitter looks at them
        dx = front.x - seat.x,
        dz = front.z - seat.z,
        d = Math.hypot(dx, dz);
      if (dx * f.x + dz * f.z > 0.1 && d < bd) {
        const [ba, bb] = info.box,
          near = new T.Vector3((ba[0] + bb[0]) / 2, 0, bb[2]).applyMatrix4(M); // the keyboard's front, on the desk
        bd = d;
        best = {
          front,
          f,
          w: kb[0] - ka[0],
          top: near.y,
          edge: near.addScaledVector(f, -KB_IN),
          // the mouse, beside the keys on the right, in the set's middle (a hand on it: reach.js)
          mouse: new T.Vector3((kb[0] + bb[0]) / 2, kb[1], (ba[2] + bb[2]) / 2).applyMatrix4(M),
          set: [bb[0] - ba[0], bb[2] - ba[2]],
        };
      }
    }
    if (best) keys[id] = { ...best, r: new T.Vector3().crossVectors(best.f, new T.Vector3(0, 1, 0)), glass: glass[id] || null }; // r: the sitter's right
  }
  return keys;
}
/* The older one-file DMC backup has no manifest of furniture. Its named groups are still separate before mergeStatic.
   Lower the desks from the floor, translating their equipment and screen panels together so their proportions stay intact. */
function standingBackup(root) {
  for (const o of [...root.children]) {
    const name = o.userData.name || o.name;
    if (/chair|sofa|stool|bench|couch|^plant[:-]/i.test(name) || /^kit:(coffee|rug|kitchen|dtable2?)$/i.test(name)) {
      o.removeFromParent();
    } else if (/^(desk|kit[:-]?(conf|dtable|reception))/i.test(name)) {
      o.scale.y *= 0.7;
    } else if (/^(Apple |SCREEN_|Divider)/i.test(name)) {
      o.position.y -= 0.22;
    }
  }
}
async function loadOffice(buf, name, streamed, standing = false) {
  // streamed: { st: stream.json, fetchFile } when the furniture comes as separate files
  let gltf;
  try {
    gltf = await parseGlb(buf);
  } catch (e) {
    const m = String((e && e.message) || e);
    throw new Error(
      /draco|meshopt|ktx|basis/i.test(m)
        ? 'File dùng nén Draco, Meshopt hoặc KTX2. Hãy xuất lại .glb không nén (trong Blender: bỏ chọn Compression).'
        : 'Không đọc được file .glb này: ' + m.slice(0, 140),
    );
  }
  const root = gltf.scene || (gltf.scenes && gltf.scenes[0]);
  if (!root) throw new Error('File không có cảnh 3D nào.');
  if (standing && !streamed) standingBackup(root);
  const rm = [];
  root.traverse(o => {
    if (o.isLight || o.isCamera) rm.push(o);
  });
  rm.forEach(o => o.parent && o.parent.remove(o));
  let bb = new T.Box3().setFromObject(root);
  const sz = bb.getSize(new T.Vector3());
  if (Math.max(sz.x, sz.z) > 300) {
    root.scale.multiplyScalar(0.01);
    root.updateMatrixWorld(true);
    bb = new T.Box3().setFromObject(root);
  }
  // a huge flat plane (a render backdrop or ground grid) must not decide the framing, the floor or the walking area
  const boxes = [],
    area = b => (b.max.x - b.min.x) * (b.max.z - b.min.z),
    thin = b => b.max.y - b.min.y < 0.12;
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (o.isMesh && o.geometry && o.geometry.attributes.position && !o.isSkinnedMesh) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      boxes.push([o, o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)]);
    }
  });
  const rest = new T.Box3();
  boxes.forEach(([, b]) => {
    if (!(thin(b) && area(b) > 400)) rest.union(b);
  });
  if (!rest.isEmpty())
    boxes.forEach(([o, b]) => {
      if (thin(b) && area(b) > 400 && area(b) > 2 * area(rest)) {
        o.userData.noNav = true;
        o.userData.backdrop = true;
      }
    });
  const content = rest.isEmpty() ? bb : rest;
  // the floor: the top of the largest flat slab near the bottom of the model
  let floorY = content.isEmpty() ? 0 : content.min.y > -2 && content.min.y < 0.3 ? 0 : content.min.y;
  const slabs = boxes.filter(
    ([o, b]) =>
      !o.userData.backdrop && b.max.y - b.min.y < 0.3 && area(b) >= 0.25 * area(content) && b.max.y <= content.min.y + 0.6,
  );
  if (slabs.length) floorY = Math.max(...slabs.map(([, b]) => b.max.y));
  const anchors = {},
    pois = [],
    zones = [],
    screens = {},
    hits = [],
    meetSlots = [],
    seen = new Set(),
    found = { push: n => seen.add(n), includes: n => seen.has(n) };
  root.updateMatrixWorld(true);
  root.traverse(o => {
    const full = String((o.userData && o.userData.name) || o.name || '').trim();
    if (streamed?.st.shellHide?.includes(full)) return;
    const m = /^(SEAT|STAND|MEET|POI|ZONE|DESK|SCREEN)[_\s.-]+(.+)$/i.exec(full);
    if (!m) return;
    const kind = m[1].toUpperCase(),
      raw = m[2].replace(/(?:[._]?\d{3}|_\d+)$/, '').trim() || m[2].trim(),
      id = NAMES[raw.toLowerCase()] || null;
    const p = o.getWorldPosition(new T.Vector3()),
      q = o.getWorldQuaternion(new T.Quaternion()),
      f = new T.Vector3(0, 0, -1).applyQuaternion(q),
      yaw = Math.atan2(f.x, f.z);
    const spot = { x: p.x, z: p.z, yaw, sit: !standing && kind !== 'STAND' };
    if ((kind === 'SEAT' || kind === 'STAND') && id) {
      anchors[kind + '_' + id] = spot;
      found.push(kind + '_' + id);
    } else if (kind === 'STAND' && /report/i.test(raw)) {
      anchors.STAND_Report = Object.assign(spot, { sit: false });
      found.push('STAND_Report');
    } else if (kind === 'MEET') {
      if (id) {
        anchors['MEET_' + id] = spot;
        found.push('MEET_' + id);
      } else meetSlots.push(spot);
    } else if (kind === 'POI') {
      pois.push({ key: raw, x: p.x, z: p.z, yaw });
      found.push('POI_' + raw);
    } else if (kind === 'ZONE') {
      const key = raw.toLowerCase();
      zones.push({
        key: ZONE_KEY[key] || key,
        label: ZONE_LABEL[key] || raw.replace(/[_-]+/g, ' '),
        x: p.x,
        y: Math.max(p.y, floorY + 0.3),
        z: p.z,
        color: ZONE_KEY[key] === 'you' ? '#f2a600' : '#2f5bff',
      });
      found.push('ZONE_' + raw);
    } else if (kind === 'DESK' && id) {
      o.traverse(n => {
        if (n.isMesh) {
          n.userData.agent = id;
          n.userData.keep = true;
          hits.push(n);
        }
      });
      found.push('DESK_' + id);
    } else if (kind === 'SCREEN' && id && !screens[id]) {
      let mesh = null;
      o.traverse(n => {
        if (!mesh && n.isMesh) mesh = n;
      });
      if (mesh) {
        const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const mm = src && src.emissive ? src.clone() : new T.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.35 });
        mm.emissive = new T.Color(0x2a3a5c);
        mm.emissiveIntensity = 0.6;
        mesh.material = mm;
        mesh.userData.keep = true;
        screens[id] = mesh;
        found.push('SCREEN_' + id);
      }
    }
  });
  const order = ['Michael', ...STAFF];
  meetSlots.forEach(s => {
    const id = order.find(x => !anchors['MEET_' + x]);
    if (id) {
      anchors['MEET_' + id] = s;
      found.push('MEET_' + id);
    }
  });
  if (streamed) {
    moveMarks(streamed.st.marks, anchors, zones, pois);
    fixShell(root, streamed.st.shellHide, streamed.st.shellMove);
  }
  prepMaterials(root);
  const cobalt = streamed?.st.look === 'cobalt';
  if (cobalt) studioMaterials(root);
  root.traverse(o => {
    if (o.isMesh) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      o.castShadow = !ms.some(m => m && m.transparent && m.opacity < 0.9);
      o.receiveShadow = true;
    }
  });
  // the floor's and walls' baked light made again since the shell was made, for furniture moved or taken away
  // (stream.json "floorLight", "wallLight": picture files of the same size and layout as the shell's own)
  const [floorLight, wallLight] = await Promise.all([
    lightPicture(streamed, streamed && streamed.st.floorLight),
    lightPicture(streamed, streamed && streamed.st.wallLight),
  ]);
  // surfaces with light baked in Blender (BAKED_…): show the baked picture as is, and catch only the moving people's shadows on top
  const baked = [];
  root.traverse(o => {
    if (o.isMesh && /^BAKED[_\s.-]/i.test(String((o.userData && o.userData.name) || o.name || (o.parent && o.parent.name) || '')))
      baked.push(o);
  });
  const glass = cobalt ? throughGlass(root) : null;
  for (const o of baked) {
    const src = Array.isArray(o.material) ? o.material[0] : o.material;
    const again = /floor/i.test(o.name) ? floorLight : /wall/i.test(o.name) ? wallLight : null;
    // stream.json "lightScale": the light was baked that many times dimmer, so an 8-bit picture holds sun and shade apart
    // instead of clipping both to white; multiplied back here, and the tone curve rolls the brightest off softly
    const map = (src && src.map) || null,
      tint = new T.Color(map ? 0xffffff : (src && src.color) || 0xffffff).multiplyScalar(
        (again && streamed && streamed.st.lightScale) || 1,
      );
    if (again && map) {
      map.image = again; // the same texture (its sampling, its colour space), a new picture
      map.needsUpdate = true;
    }
    o.material =
      /floor/i.test(o.name) || /floor/i.test((src && src.name) || '')
        ? // polished floor: the baked light shows as is (emissive), and the surface still reflects (light highlights + SSR)
          bakedFloor(map, tint)
        : cobalt
          ? studioWall(map, tint, glass)
          : new T.MeshBasicMaterial({ map, color: tint });
    if (cobalt && o.material.isMeshStandardNodeMaterial) studioFloor(o.material, glass);
    if (src) src.dispose();
    o.castShadow = o.receiveShadow = false;
    o.userData.keep = true;
    if (cobalt) {
      // The same blue as the shadows on the furniture (shadowTint in lighting.js); lit tiles stay white.
      const ground = o.material.emissiveNode;
      if (ground) o.material.emissiveNode = T.TSL.vec3(0);
      catchShadows(o, 0x5482cf, 0.355, ground);
      continue;
    }
    const catcher = new T.Mesh(o.geometry, shadowCatcher(0x1b2a4a, 0.4));
    // clear of the floor and of the two walls alike: lifted only upwards it lay in the walls' own plane, and shadows there
    // came and went as the view moved
    catcher.position.setScalar(0.002);
    catcher.receiveShadow = true;
    catcher.visible = renderer.shadowMap.enabled;
    catcher.userData = { keep: true, noNav: true };
    o.add(catcher);
  }
  tameMaterials(root, new Set(baked));
  // like a game engine: one draw call per material instead of one per object (desks and screens the app talks to stay separate)
  if (!skinned(root) && !window.__noMerge) mergeStatic(root);
  if (cobalt) thinFlutes(root);
  let stream = null,
    keys = {};
  if (streamed) {
    // the furniture: each model in its own files, at the level of detail the screen can show
    stream = makeStreamer(streamed.st, streamed.fetchFile, root);
    keys = fitScreens(screens, streamed.st, anchors);
    await stream.ready;
    for (const h of stream.hits) {
      hits.push(h);
      found.push('DESK_' + h.userData.agent);
    }
  }
  const wanted = [...['Michael', ...STAFF, 'You'].map(id => 'SEAT_' + id), ...order.map(id => 'MEET_' + id)];
  const missing = wanted.filter(n => !found.includes(n) && !(n.startsWith('SEAT_') && found.includes('STAND_' + n.slice(5))));
  useOffice({
    root,
    anchors,
    pois,
    zones,
    screens,
    hits,
    boards: [],
    name: name || 'Mô hình của bạn',
    custom: true,
    standing,
    cobalt,
    floorY,
    found: [...seen],
    missing,
    trayPos: null,
    stream,
    keys,
  });
  return stageInfo();
}

export { NAMES, loadOffice, openSpots, parseGlb, useDefaultOffice };
