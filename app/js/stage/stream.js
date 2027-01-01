/* The streamed office: each model at the detail a screen pixel can show, loaded and freed on demand. */
import { $ } from '../lib/dom.js';
import { G, T, camera, renderer } from './core.js';
import { finiteGeometry, texturesOf, unquantize } from './geometry.js';
import { dpr } from './graphics.js';
import { SHADOW_LAYER } from './lighting.js';
import { wake } from './loop.js';
import { C, atRest, prepMaterials, tameMaterials } from './materials.js';
import { studioMaterials } from './studio.js';
import { makeHob } from './hob.js';
import { NAMES, parseGlb } from './office.js';
import { engine } from './pipeline.js';

/* streamed office: every model at its original detail, drawn at the detail a screen pixel can show:
   The office comes as a light room shell plus a set of files per model (stream.json, made by blender/stream_lods.cjs):
   level 0 is the original mesh with every triangle, levels 1-3 stay within 1.5 / 5 / 12 mm of it. On each new view the
   coarsest level whose error is under half a device pixel is drawn, so the picture matches the original (a small thing of
   many triangles takes a coarser one: see worth); only the copies on screen are drawn, all copies of a model in one draw
   per material (instancing). A finer level loads when you zoom in, and levels no view needs are let go when GPU memory
   runs short. Shadows and the walking grid use level 3. */
/* A finer level costs the main thread time: its meshes are unpacked, its materials fixed, its pictures sent to the GPU.
   Done in the middle of a pinch, that is the stutter of zooming in: a zoom passes a level's threshold for every model in
   view at once (level 1 is 71 megapixels of pictures). So that work waits for the view to hold still (REST ms with the
   picture sliding under SLIP pixels a frame; the files are fetched meanwhile), and then goes one piece every PIECE ms:
   one a frame at 60 frames a second, a few a frame on a machine whose frames are long anyway. A move longer than LONG ms
   (following someone across the office) lets one piece through every TRICKLE ms. Nothing is skipped: what the resting
   view shows is the same, the detail arrives a moment after the fingers stop. */
const REST = 150,
  SLIP = 0.75,
  LONG = 1500,
  TRICKLE = 300,
  PIECE = 1000 / 60;
/* A new mesh costs a shader the first time it is drawn, a few to tens of milliseconds each, and a zoom used to bring one for
   every part of every model: each level was meshes and materials of its own. The levels of a model wear the same finishes
   (studio.js), so they now share their meshes as well: a level is only its geometries, and showing it hangs those on the
   meshes that stand there already. A part only the finer level has gets a mesh when it first arrives.
   Models the opening view does not show would still meet their shader when a zoom out or a drag brings them in. So while
   nothing else is going on one of them every WARM ms is drawn for a single frame where it stands, out of view. */
const WARM = 250,
  SLICE = 60e3; // vertices made ready in one piece of work: a keyboard's 120 thousand at once was a long frame
// a decoded picture let go: the GPU has its own copy by then, or it will never be drawn (an <img> has nothing to close)
const shut = t => {
  const im = t.image;
  if (im && typeof im.close === 'function') im.close();
};
/* Small things (a phone, headphones, a monitor: under SMALL metres across) can be a third of an office's triangles, and a
   shadow map draws every caster again. In a heavy office they cast shadows on High only; where all the casters together are
   under LIGHT triangles (the studio furniture: 123 thousand) on Medium too. Elsewhere ambient occlusion still darkens
   where they stand. */
const SMALL = 0.6,
  LIGHT = 250e3;
/* Small things are modelled as finely as large ones: a keyboard has up to 57 thousand triangles, and in a view of the whole
   office it covers two thousand pixels. Where a copy has more triangles than DENSE of the pixels it covers, and the next
   level has less than half of them and stays within CLOSE pixels of the original, that level is drawn instead. On a retina
   screen the furniture goes from 290 to 170 thousand triangles with the whole office in view, and from 482 to 200 thousand
   zoomed in on a desk, where six models fewer have their finest level unpacked. A level that spares less is not worth it: a
   mouse would lose its gap and an apple its leaf. */
const DENSE = 0.5,
  CLOSE = 1.1;
// the level model m is drawn at: fit (by its error alone, the same for every model) or coarser. ps: metres per device pixel
const worth = (m, fit, ps, errors) => {
  const [[x0, y0, z0], [x1, y1, z1]] = m.info.box,
    [w, h, d] = [x1 - x0, y1 - y0, z1 - z0],
    wide = m.inst.length ? m.inst[0].M.getMaxScaleOnAxis() / ps : 1 / ps, // pixels to one of its units
    pixels = 0.6 * (w * h + h * d + w * d) * wide * wide, // its box as seen from a corner of the room
    tris = m.info.tris;
  let L = fit;
  while (L < errors.length - 1 && tris[L] > DENSE * pixels && tris[L + 1] < tris[L] / 2 && errors[L + 1] <= CLOSE * ps) L++;
  return L;
};
// before the effects are made it is decided once they are (engine null), and plain rendering (false) goes without
const smallWanted = light => (engine ? engine.level >= (light ? 1 : 2) : engine === null);
// how big a model is: its longest side, as placed (metres)
const size = m => {
  const [a, b] = m.info.box;
  return Math.max(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * (m.inst.length ? m.inst[0].M.getMaxScaleOnAxis() : 1);
};
/* The shadow casters of one model: [geometry, material] pairs. Solid parts (opaque, no cut-out) facing the same way are
   merged into one geometry holding only positions, drawn with a plain material on that side; the rest stay as they are. */
const solidShadow = new Map();
function shadowSets(parts) {
  const out = [],
    merge = new Map();
  for (const o of parts) {
    const mt = o.material;
    if (mt.transparent || mt.alphaTest > 0 || mt.alphaMap || !o.geometry.attributes.position) out.push([o.geometry, mt]);
    else (merge.get(mt.side) || merge.set(mt.side, []).get(mt.side)).push(o.geometry);
  }
  for (const [side, gs] of merge) {
    if (!solidShadow.has(side)) solidShadow.set(side, new T.MeshBasicMaterial({ side }));
    out.push([gs.length === 1 ? gs[0] : mergePositions(gs), solidShadow.get(side)]);
  }
  return out;
}
function mergePositions(gs) {
  let nv = 0,
    ni = 0;
  for (const g of gs) {
    nv += g.attributes.position.count;
    ni += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(nv * 3),
    idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0,
    k = 0;
  for (const g of gs) {
    const p = g.attributes.position,
      c = p.count;
    for (let i = 0; i < c; i++) {
      pos[(v + i) * 3] = p.getX(i);
      pos[(v + i) * 3 + 1] = p.getY(i);
      pos[(v + i) * 3 + 2] = p.getZ(i);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[k++] = g.index.getX(i) + v;
    else for (let i = 0; i < c; i++) idx[k++] = v + i;
    v += c;
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  out.setIndex(new T.BufferAttribute(idx, 1));
  out.userData.finite = true;
  out.computeBoundingSphere();
  return out;
}
function makeStreamer(st, fetchFile, root) {
  const LV = st.levels,
    group = new T.Group(),
    models = [],
    byId = {},
    hits = [],
    queue = [];
  const GPU_BUDGET = 700e6,
    LOADS = 3,
    TEX_PIXELS = 4e6; // texture pixels sent to the GPU a frame at most, for the finer levels that arrived (see update)
  // every caster together, at the coarsest level, which is the one that casts
  const light = st.instances.reduce((n, r) => n + ((st.models[r.m] && st.models[r.m].tris[LV.length - 1]) || 0), 0) < LIGHT;
  let dirty = true,
    stopped = false,
    running = 0,
    key = '',
    gpu = 0,
    standing = 0,
    smallOn = smallWanted(light),
    movedAt = -1e9, // when the view last moved (update)
    moveFrom = -1e9, // when that move began
    slidLast = false, // the picture slid in the last update
    workAt = -1e9, // when a piece of work last went through
    seenAt = 0, // when update last ran
    pass = 0, // counts the passes over the models (update)
    guest = null, // the model drawn out of view this frame, for its shaders
    warmAt = 0, // when the last one was
    waiting = false; // the view is moving: finer levels are on hold
  const inflight = new Set(), // files being fetched and parsed right now (stats().pending)
    arrived = [], // finer levels loaded but not drawn yet
    starting = [], // finer levels whose file is here, waiting for a turn to be unpacked (see REST)
    ending = [], // and those unpacked, waiting for a turn to be made ready to draw
    moved = new Set(); // models with a copy moved since the last pass (a chair rolled or turned: chairs.js)
  group.name = 'STREAM';
  root.add(group);
  for (const [id, info] of Object.entries(st.models)) {
    // hide: parts of the model not drawn (their names), when something drawn here stands in for them (hob.js)
    const m = { id, info, inst: [], lv: [], failed: [], want: LV.length - 1, shown: -1, vis: 0 };
    m.finishes = new Map(); // its materials, and
    m.slots = new Map(); // the meshes its levels take turns on (see WARM)
    m.on = []; // the copies in view, and a number that changes with them or their places
    m.stamp = 0;
    m.warm = null; // the graphics level its shaders were last built for
    m.hide = typeof info.hide === 'string' ? new RegExp(info.hide) : null;
    models.push(m);
    byId[id] = m;
  }
  const box = new T.Box3();
  for (const r of st.instances) {
    const m = byId[r.m];
    if (!m || !Array.isArray(r.t) || r.t.length !== 16) continue;
    const M = new T.Matrix4().fromArray(r.t);
    box.set(new T.Vector3(...m.info.box[0]), new T.Vector3(...m.info.box[1]));
    m.inst.push({ M, s: box.getBoundingSphere(new T.Sphere()).applyMatrix4(M) });
    if (m.info.hob) {
      // the kitchen's hob, drawn here in place of the model's own (hob.js)
      const h = makeHob(m.info.hob);
      h.matrixAutoUpdate = false;
      h.matrix.copy(M).multiply(new T.Matrix4().makeTranslation(h.position.x, h.position.y, h.position.z));
      group.add(h);
    }
    const d = /^DESK[_\s.-]+(.+)$/i.exec(r.n || ''),
      id = d && NAMES[d[1].replace(/(?:[._]?\d{3}|_\d+)$/, '').toLowerCase()];
    if (id) {
      // a desk you click to pick its person: an invisible box the size of the desk
      const sz = box.getSize(new T.Vector3()),
        c = box.getCenter(new T.Vector3());
      const h = new T.Mesh(new T.BoxGeometry(sz.x, sz.y, sz.z), C.hit);
      h.matrixAutoUpdate = false;
      h.matrix.copy(M).multiply(new T.Matrix4().makeTranslation(c.x, c.y, c.z));
      h.userData = { agent: id, keep: true, noNav: true };
      group.add(h);
      hits.push(h);
    }
  }
  // a turn on the main thread: given out by update while the view holds still
  const turn = line => new Promise(res => line.push(res));
  const instanced = (m, o, L) => {
    const im = new T.InstancedMesh(o.geometry, o.material, m.inst.length);
    im.matrixAutoUpdate = false; // it stands at the origin; its copies carry their own places
    im.frustumCulled = false;
    im.castShadow = false;
    im.receiveShadow = true;
    im.count = 0;
    im.visible = false;
    im.userData = { keep: true, noNav: true, stream: m.id, level: L };
    group.add(im);
    return im;
  };
  async function load(m, L) {
    // meshes: those of this level alone; parts: [shared mesh, this level's geometry for it]
    const e = (m.lv[L] = { ready: false, meshes: [], parts: [], used: performance.now(), gpu: m.info.vram[L] || 0 }),
      fine = L !== LV.length - 1; // the coarsest level builds the office at the start: nothing to wait for
    try {
      const buf = await fetchFile(m.info.files[L]);
      if (fine) {
        await turn(starting);
        if (stopped || m.lv[L] !== e) return;
        if (L !== m.want || !m.vis) {
          m.lv[L] = null; // the zoom went on past this level meanwhile, or the model left the view: not unpacked at all
          return;
        }
      }
      const g = await parseGlb(buf, { bitmaps: true, raw: fine });
      // every picture the file brought (taken before a material drops one it has no use for)
      const pictures = new Set();
      g.scene.traverse(o => {
        if (o.isMesh) for (const mt of [].concat(o.material)) if (mt) for (const t of texturesOf(mt)) pictures.add(t);
      });
      const left = () => {
        const gone = stopped || m.lv[L] !== e;
        if (!gone && !(fine && (L !== m.want || !m.vis))) return false;
        if (!gone) m.lv[L] = null; // the view went elsewhere while the file was read: asked for again when one needs it
        g.scene.traverse(o => o.geometry && o.geometry.dispose()); // (its materials may be the ones the other levels wear)
        pictures.forEach(shut);
        return true;
      };
      if (fine) await turn(ending);
      if (left()) return;
      let done = 0; // vertices made ready in this turn
      const breath = async geo => {
        if (!fine || !geo.attributes.position) return;
        done += geo.attributes.position.count;
        if (done < SLICE) return;
        done = 0;
        await turn(ending);
      };
      if (fine) {
        const meshes = [];
        g.scene.traverse(o => o.isMesh && meshes.push(o));
        for (const o of meshes) {
          unquantize(o);
          await breath(o.geometry);
          if (left()) return;
        }
      }
      prepMaterials(g.scene);
      const cobalt = st.look === 'cobalt';
      if (cobalt) studioMaterials(g.scene, m.id, m.finishes);
      else tameMaterials(g.scene);
      g.scene.updateMatrixWorld(true);
      const parts = [];
      g.scene.traverse(o => {
        if (!o.isMesh || !o.geometry || !o.material || Array.isArray(o.material)) return;
        if (m.hide && m.hide.test(o.name)) o.geometry.dispose();
        else {
          atRest(o.material);
          parts.push(o);
        }
      });
      const moved = new Set(),
        shadowParts = [];
      for (const o of parts) {
        if (moved.has(o.geometry)) continue;
        moved.add(o.geometry);
        if (!o.matrixWorld.equals(new T.Matrix4())) o.geometry.applyMatrix4(o.matrixWorld); // the meshopt dequantize transform, folded in
        if (o.material.userData.lift) o.geometry.translate(0, 0, o.material.userData.lift); // off what it lies against (studio.js)
        if (!finiteGeometry(o.geometry)) console.warn('stream: skipped a part with broken vertices in', m.info.files[L]);
        await breath(o.geometry);
        if (left()) return;
      }
      // (from here on in one go: what is added to the office is all of the level or nothing)
      const common = new Set(m.finishes.values()),
        taken = new Map(), // how many parts of this level wear the same finish so far
        fresh = []; // shared meshes this level is the first to need
      // The studio finishes read no UVs, save a cut-out's picture. Some levels' files carry them and some do not, and a mesh
      // whose geometry changes its make-up has its shader built again: without them all are alike (and smaller)
      if (cobalt) {
        const pictured = new Set(parts.filter(o => o.material.alphaTest > 0).map(o => o.geometry));
        for (const { geometry } of parts)
          if (!pictured.has(geometry))
            for (const k of Object.keys(geometry.attributes)) if (/^uv\d*$/.test(k)) geometry.deleteAttribute(k);
      }
      for (const o of parts) {
        if (!o.geometry.userData.finite) continue;
        if (!fine) shadowParts.push(o);
        if (!common.has(o.material)) {
          e.meshes.push(instanced(m, o, L));
          continue;
        }
        const like = [o.material.uuid, !!o.geometry.index, ...Object.keys(o.geometry.attributes).sort()].join(),
          nth = taken.get(like) || 0,
          slot = like + '#' + nth;
        taken.set(like, nth + 1);
        if (!m.slots.has(slot)) {
          const im = instanced(m, o, L);
          m.slots.set(slot, im);
          fresh.push(im);
        }
        e.parts.push([m.slots.get(slot), o.geometry]);
      }
      // the coarsest level also casts every copy's shadow and gives the walking grid its obstacles: the solid parts of a
      // model as one mesh (a shadow has no colour, so one draw a model, not one a material), the see-through and
      // cut-out ones (glass, leaves) each on their own with their material
      for (const [g, mt] of shadowSets(shadowParts)) {
        const sh = new T.InstancedMesh(g, mt, m.inst.length),
          casts = !(mt.transparent && mt.opacity < 0.9),
          small = size(m) < SMALL;
        sh.matrixAutoUpdate = false;
        sh.frustumCulled = false;
        sh.castShadow = casts && (!small || smallOn);
        sh.receiveShadow = false;
        sh.layers.set(SHADOW_LAYER);
        m.inst.forEach((it, i) => sh.setMatrixAt(i, it.M));
        sh.instanceMatrix.needsUpdate = true;
        sh.userData = { keep: true, shadowOf: m.id, smallCaster: casts && small };
        group.add(sh);
        e.meshes.push(sh);
      }
      /* A decoded picture is as large again in memory as on the GPU, so each is let go as soon as every texture showing
         it has been sent up (three calls onUpdate then), and at once when no part drawn here uses it. The page is opened
         again if the GPU loses them (core.js), so they are never sent a second time. */
      const used = (e.tex = levelTextures([...e.meshes, ...fresh])), // still to be sent up (update)
        own = (e.own = new Set([...pictures].map(t => t.source))), // the file's pictures: only those are this level's to let go
        owing = new Map();
      for (const t of used) if (own.has(t.source)) owing.set(t.source, (owing.get(t.source) || 0) + 1);
      for (const t of pictures) if (!owing.has(t.source)) shut(t);
      for (const t of used)
        if (owing.has(t.source))
          t.onUpdate = () => {
            t.onUpdate = null;
            const n = owing.get(t.source) - 1;
            owing.set(t.source, n);
            if (!n) shut(t);
          };
      if (!fine) {
        e.ready = dirty = true;
        standing++;
      } else arrived.push([m, L, e]); // drawn once its textures are up (update), which is when the view needs a new pass
      gpu += e.gpu;
      e.counted = true;
      wake();
      settle();
    } catch (err) {
      if (m.lv[L] === e) m.lv[L] = null;
      m.failed[L] = performance.now();
      console.warn('stream: could not load', m.info.files[L], err);
    }
  }
  // a newly loaded model just gets drawn. (Its first frames used to drop the anti-aliasing history, against a dark smear that
  // turned out to be glow, fixed with finite(). While zoomed in, models load one after another, and every drop restarted the
  // anti-aliasing: the picture stayed grainy and blurred.)
  const settle = () => {
    if (!stopped) wake(1500);
  };
  // the pictures these meshes' materials use, each once
  const levelTextures = meshes => [...new Set(meshes.flatMap(im => [...texturesOf(im.material)]))];
  function drop(m, L) {
    const e = m.lv[L];
    if (!e) return;
    m.lv[L] = null;
    if (e.counted) gpu -= e.gpu;
    for (const [, geometry] of e.parts) geometry.dispose(); // (the shared mesh stays, for the other levels)
    for (const im of e.meshes) {
      group.remove(im);
      im.dispose();
    }
    const seen = new Set();
    for (const im of e.meshes) {
      if (!seen.has(im.geometry)) {
        seen.add(im.geometry);
        im.geometry.dispose();
      }
      const mt = im.material;
      if (seen.has(mt)) continue;
      seen.add(mt);
      for (const t of texturesOf(mt)) {
        t.dispose();
        if (e.own && e.own.has(t.source)) shut(t);
      }
      mt.dispose();
    }
  }
  function pump() {
    while (running < LOADS && queue.length) {
      queue.sort((a, b) => b.p - a.p);
      const q = queue.shift(),
        m = q.m;
      // already there, or a finer level no longer wanted or whose model left the view
      if (m.lv[q.L] || (q.L !== LV.length - 1 && (q.L !== m.want || !m.vis)) || stopped) continue;
      const file = m.info.files[q.L];
      running++;
      inflight.add(file);
      load(m, q.L).finally(() => {
        running--;
        inflight.delete(file);
        pump();
      });
    }
  }
  const request = (m, L, p) => {
    if (!m.lv[L] && !(performance.now() - (m.failed[L] || -1e9) < 30000) && !queue.some(q => q.m === m && q.L === L)) {
      queue.push({ m, L, p });
      pump();
    }
  }; // a failed file is tried again after 30 s
  const fr = new T.Frustum(),
    pv = new T.Matrix4(),
    pvWas = new T.Matrix4(),
    mid = new T.Vector3(),
    ray = new T.Vector3(),
    at = new T.Vector3(),
    viewSize = new T.Vector2();
  let pvKnown = false;
  // how far the picture slid since the last frame, in CSS pixels: three points of the floor in view (the middle of the
  // screen, and half a screen from it along x and along z), each where it was drawn then and where it is drawn now
  function slide() {
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    let far = 0;
    if (pvKnown) {
      mid.set(0, 0, -1).unproject(camera);
      ray.set(0, 0, 1).unproject(camera).sub(mid);
      if (Math.abs(ray.y) > 1e-6) mid.addScaledVector(ray, (G.floorY - mid.y) / ray.y);
      const half = (camera.right - camera.left) / (2 * Math.max(0.01, camera.zoom));
      renderer.getSize(viewSize);
      for (let i = 0; i < 3; i++) {
        const x = mid.x + (i === 1 ? half : 0),
          z = mid.z + (i === 2 ? half : 0);
        at.set(x, mid.y, z).applyMatrix4(pv);
        const nx = at.x,
          ny = at.y;
        at.set(x, mid.y, z).applyMatrix4(pvWas);
        far = Math.max(far, Math.hypot((nx - at.x) * viewSize.x, (ny - at.y) * viewSize.y) / 2);
      }
    }
    pvWas.copy(pv);
    pvKnown = true;
    return far;
  }
  // the copies in view, on one mesh: their places are sent again only when they changed. (They were sent every frame of a
  // zoom, for every part of the office, and three.js then refreshed each part from scratch: see atRest in materials.js)
  function place(im, m) {
    if (im.userData.stamp !== m.stamp) {
      im.userData.stamp = m.stamp;
      m.on.forEach((it, i) => im.setMatrixAt(i, it.M));
      im.instanceMatrix.needsUpdate = true;
    }
    im.count = m.on.length;
    im.visible = true;
  }
  const hide = im => {
    im.count = 0;
    im.visible = false;
  };
  // every mesh of a level, the shared ones wearing its geometries
  function* dressed(e) {
    for (const im of e.meshes) if (!im.userData.shadowOf) yield im;
    for (const [im, geometry] of e.parts) {
      if (im.geometry !== geometry) im.geometry = geometry;
      yield im;
    }
  }
  // the view rests and nothing is arriving: one more model gets its shaders before a zoom or a drag needs them (WARM)
  function warmUp(now) {
    const level = engine ? engine.level : -1;
    if (now - movedAt < 800 || now - warmAt < WARM || standing < models.length) return;
    if (running || queue.length || arrived.length || starting.length || ending.length) return;
    const m = models.find(m => !m.vis && m.warm !== level && m.inst.length && m.lv[LV.length - 1]?.ready);
    if (!m) return;
    warmAt = now;
    m.warm = level;
    guest = m;
    for (const im of dressed(m.lv[LV.length - 1])) {
      im.setMatrixAt(0, m.inst[0].M);
      im.instanceMatrix.needsUpdate = true;
      im.userData.stamp = -1; // not the copies in view: sent again when there are some
      im.count = 1;
      im.visible = true;
    }
  }
  function update(now) {
    if (stopped) return false;
    if (guest) {
      for (const im of dressed(guest.lv[LV.length - 1])) hide(im);
      guest = null;
    }
    const slid = slide() > SLIP;
    if (slid) {
      // a new move only after a frame that held still: on a slow machine (frames over REST ms) a view that keeps moving,
      // such as one following someone who walks, used to start a "new move" every frame and never reached the trickle
      if (!slidLast && now - movedAt >= REST) moveFrom = now;
      movedAt = now;
    }
    slidLast = slid;
    const still = now - movedAt >= REST,
      go = still || (now - moveFrom > LONG && now - workAt >= TRICKLE),
      turns = still ? Math.min(6, Math.max(1, Math.round((now - seenAt) / PIECE))) : 1;
    seenAt = now;
    waiting = !go;
    if (go) {
      let worked = false;
      for (let k = 0; k < turns; k++) {
        const next = ending.shift() || starting.shift(); // a level unpacked or made ready, those nearly done first
        if (!next) break;
        next();
        worked = true;
      }
      /* A level's first draw uploads its textures and vertices and builds its shaders: several models arriving together
         cost a frame of 50-400 ms (mostly the textures), a visible hitch. So their textures go up a few a frame, and a
         level is drawn once all of its are there, one level a frame; until then the nearest level already drawn stands in. */
      for (let px = 0, shown = false; arrived.length;) {
        const [m, L, e] = arrived[0];
        if (m.lv[L] !== e) {
          arrived.shift(); // let go meanwhile
          continue;
        }
        if (L < m.want || m.vis === 0) {
          // finer than this view needs now (zoomed back out), or off screen, before it was ever drawn: let go at once,
          // for its decoded pictures take as much memory as they would on the GPU. A view that needs it asks again
          drop(m, L);
          arrived.shift();
          continue;
        }
        while (e.tex.length && px < TEX_PIXELS) {
          const t = e.tex.pop(),
            im = t.image;
          px += im && im.width ? im.width * im.height : 1e6; // counted first: the picture is let go once it is up
          try {
            renderer.initTexture(t);
          } catch (err) {
            console.warn('stream: texture upload deferred to the first draw', err);
          }
          worked = true;
        }
        if (e.tex.length || shown) break;
        e.ready = shown = dirty = worked = true;
        arrived.shift();
      }
      if (worked) workAt = now;
    }
    if (arrived.length || starting.length || ending.length) wake(); // more to do: a level still going up, or on hold
    const ps = G.unit / Math.max(0.01, camera.zoom) / dpr; // metres of floor per device pixel (orthographic: the same everywhere)
    if (smallWanted(light) !== smallOn) {
      smallOn = !smallOn; // the graphics level changed: small things' shadows on or off
      for (const o of group.children) if (o.userData.smallCaster) o.castShadow = smallOn;
    }
    const k = camera.projectionMatrix.elements.join() + camera.matrixWorld.elements.join() + dpr + (engine ? engine.level : 0);
    if (k === key && !dirty && !moved.size) {
      warmUp(now);
      return false;
    }
    // the same view with only a chair or two moved: just their models are drawn again
    const todo = k === key && !dirty ? [...moved] : models;
    moved.clear();
    key = k;
    dirty = false;
    const err = ps * (engine && engine.level < 1 ? 1 : 0.5); // allowed error: half a pixel (a whole one on Low)
    let fit = LV.length - 1;
    while (fit > 0 && LV[fit] > err) fit--;
    fr.setFromProjectionMatrix(pv);
    pass++;
    for (const m of todo) {
      const vis = m.inst.filter(i => fr.intersectsSphere(i.s));
      if (vis.length !== m.on.length || vis.some((it, i) => it !== m.on[i])) m.stamp++;
      m.on = vis;
      const want = (m.want = worth(m, fit, ps, LV));
      m.vis = vis.length;
      if (vis.length && !m.lv[want]) request(m, want, vis.length * (m.info.tris[want] || 1));
      let show = m.lv[want] && m.lv[want].ready ? want : -1; // until it arrives: the nearest level already here, finer first
      for (let d = 1; show < 0 && d < LV.length; d++)
        for (const L of [want - d, want + d]) if (show < 0 && m.lv[L] && m.lv[L].ready) show = L;
      if (vis.length && show >= 0) {
        m.lv[show].used = now;
        m.warm = engine ? engine.level : -1;
        for (const im of dressed(m.lv[show])) {
          place(im, m);
          im.userData.pass = pass;
        }
      }
      for (const im of m.slots.values()) if (im.userData.pass !== pass) hide(im);
      for (const e of m.lv) if (e) for (const im of e.meshes) if (!im.userData.shadowOf && im.userData.pass !== pass) hide(im);
      m.shown = show;
    }
    if (gpu > GPU_BUDGET) {
      // over budget: let go of the levels no model is drawing or waiting for, least recently drawn first
      const spare = [];
      for (const m of models)
        m.lv.forEach((e, L) => {
          if (e && e.counted && L !== LV.length - 1 && L !== m.shown && L !== m.want) spare.push([e.used, m, L]); // loaded, drawn or not
        });
      spare.sort((a, b) => a[0] - b[0]);
      for (const [, m, L] of spare) {
        if (gpu <= GPU_BUDGET) break;
        drop(m, L);
      }
    }
    return true;
  }
  // first the coarsest level of every model (small files), so the office stands complete before anything finer streams in
  const coarse = LV.length - 1,
    note = $('#stage-note');
  let got = 0;
  const ready = (async () => {
    const todo = models.slice();
    const worker = async () => {
      for (let m; (m = todo.shift());) {
        await load(m, coarse);
        got++;
        if (note) {
          note.hidden = false;
          note.textContent = `Đang dựng nội thất… ${got}/${models.length}`;
        }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    if (note) note.hidden = true;
  })();
  return {
    ready,
    hits,
    update,
    stop() {
      stopped = true;
      queue.length = 0;
      arrived.length = 0;
      for (const go of starting.splice(0).concat(ending.splice(0))) go(); // those on hold see `stopped` and let go
      // the geometries on no mesh now: whoever clears the office away finds only those that are
      for (const m of models) for (const e of m.lv) if (e) for (const [im, g] of e.parts) if (im.geometry !== g) g.dispose();
    },
    // the copies of the models whose name passes `test`: which (model id, index), where (a copy of its matrix) and their box
    copies(test) {
      const out = [];
      for (const m of models)
        if (test(m.info.key || m.id))
          m.inst.forEach((it, i) => out.push({ id: m.id, key: m.info.key || m.id, i, M: it.M.clone(), box: m.info.box }));
      return out;
    },
    // one copy put somewhere else (a chair rolled or turned): drawn there from the next pass, its shadow and rays with it
    move(id, i, M) {
      const m = byId[id],
        it = m && m.inst[i];
      if (!it || it.M.equals(M)) return;
      it.M.copy(M);
      m.stamp++;
      box.set(new T.Vector3(...m.info.box[0]), new T.Vector3(...m.info.box[1]));
      box.getBoundingSphere(it.s).applyMatrix4(M);
      const e = m.lv[LV.length - 1];
      if (e)
        for (const sh of e.meshes)
          if (sh.userData.shadowOf) {
            sh.setMatrixAt(i, M);
            sh.instanceMatrix.needsUpdate = true;
            sh.boundingSphere = sh.boundingBox = null; // rays (seating.js) work them out again
          }
      moved.add(m);
      wake();
    },
    // every copy's box in world space (the physics test checks that nothing floats or sinks)
    boxes() {
      const out = [],
        b = new T.Box3(),
        M = new T.Matrix4();
      group.updateMatrixWorld(true);
      for (const m of models)
        m.inst.forEach((it, i) => {
          b.set(new T.Vector3(...m.info.box[0]), new T.Vector3(...m.info.box[1])).applyMatrix4(
            M.multiplyMatrices(group.matrixWorld, it.M),
          );
          // (fits: a seat's own word on how wide a body it takes, places.js)
          out.push({ model: m.id, key: m.info.key || m.id, i, min: b.min.toArray(), max: b.max.toArray(), fits: m.info.fits });
        });
      return out;
    },
    // how many models have their stand-ins so far: what rays meet (seating.js). It only grows, as the furniture arrives
    standing: () => standing,
    // furniture is arriving right now: a file being fetched or read, or a level waiting for its textures to go up. Frames
    // stall meanwhile (graphics.js does not hold them against the machine). Not while it is all on hold for a moving view:
    // those frames are the machine's own
    busy: () => !waiting && (running > 0 || arrived.some(([m, L]) => L >= m.want && m.vis !== 0)),
    stats() {
      const lv = LV.map(() => 0);
      let drawn = 0,
        full = 0;
      for (const m of models) {
        if (m.shown >= 0) {
          lv[m.shown]++;
          drawn += m.vis * (m.info.tris[m.shown] || 0);
        }
        if (m.lv[0] && m.lv[0].ready) full++;
      }
      return {
        models: models.length,
        copies: st.instances.length,
        levels: lv,
        drawnTris: drawn,
        fullLoaded: full,
        gpuMB: Math.round(gpu / 1e6),
        loading: running + queue.length + arrived.filter(([m, L]) => L >= m.want && m.vis !== 0).length, // not those about to be let go
        pending: [...inflight],
        held: starting.length + ending.length, // of those: waiting for the view to hold still, or for their turn
      };
    },
  };
}

export { makeStreamer };
