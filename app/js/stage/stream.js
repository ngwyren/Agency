/* The streamed office: each model at the detail a screen pixel can show, loaded and freed on demand. */
import { $ } from '../lib/dom.js';
import { G, T, camera, renderer } from './core.js';
import { disposeTree, finiteGeometry, texturesOf } from './geometry.js';
import { dpr } from './graphics.js';
import { SHADOW_LAYER } from './lighting.js';
import { wake } from './loop.js';
import { C, prepMaterials, tameMaterials } from './materials.js';
import { makeHob } from './hob.js';
import { NAMES, parseGlb } from './office.js';
import { engine } from './pipeline.js';

/* streamed office: every model at its original detail, drawn at the detail a screen pixel can show:
   The office comes as a light room shell plus a set of files per model (stream.json, made by blender/stream_lods.cjs):
   level 0 is the original mesh with every triangle, levels 1-3 stay within 1.5 / 5 / 12 mm of it. On each new view the
   coarsest level whose error is under half a device pixel is drawn, so the picture matches the original; only the copies
   on screen are drawn, all copies of a model in one draw per material (instancing). A finer level loads when you zoom in,
   and levels no view needs are let go when GPU memory runs short. Shadows and the walking grid use level 3. */
/* Small things (a phone, headphones, a monitor: under SMALL metres across) cast shadows on High only. They are a third of
   the office's triangles (thirteen iMacs alone, 290 thousand), and a shadow map draws every caster again; on Medium and Low
   ambient occlusion still darkens where they stand. */
const SMALL = 0.6;
// on High; before the effects are made it is decided once they are (engine null), and plain rendering (false) goes without
const smallWanted = () => (engine ? engine.level >= 2 : engine === null);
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
  let dirty = true,
    stopped = false,
    running = 0,
    key = '',
    gpu = 0,
    standing = 0,
    smallOn = smallWanted();
  const inflight = new Set(), // files being fetched and parsed right now (stats().pending)
    arrived = [], // finer levels loaded but not drawn yet
    moved = new Set(); // models with a copy moved since the last pass (a chair rolled or turned: chairs.js)
  group.name = 'STREAM';
  root.add(group);
  for (const [id, info] of Object.entries(st.models)) {
    // hide: parts of the model not drawn (their names), when something drawn here stands in for them (hob.js)
    const m = { id, info, inst: [], lv: [], failed: [], want: LV.length - 1, shown: -1, vis: 0 };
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
  async function load(m, L) {
    const e = (m.lv[L] = { ready: false, meshes: [], used: performance.now(), gpu: m.info.vram[L] || 0 });
    try {
      const g = await parseGlb(await fetchFile(m.info.files[L]));
      if (stopped || m.lv[L] !== e) {
        disposeTree(g.scene);
        return;
      }
      prepMaterials(g.scene);
      tameMaterials(g.scene);
      g.scene.updateMatrixWorld(true);
      const parts = [];
      g.scene.traverse(o => {
        if (!o.isMesh || !o.geometry || !o.material || Array.isArray(o.material)) return;
        if (m.hide && m.hide.test(o.name)) o.geometry.dispose();
        else parts.push(o);
      });
      const moved = new Set(),
        shadowParts = [];
      for (const o of parts) {
        if (!moved.has(o.geometry)) {
          moved.add(o.geometry);
          if (!o.matrixWorld.equals(new T.Matrix4())) o.geometry.applyMatrix4(o.matrixWorld); // the meshopt dequantize transform, folded in
          if (!finiteGeometry(o.geometry)) {
            console.warn('stream: skipped a part with broken vertices in', m.info.files[L]);
            continue;
          }
        } else if (!o.geometry.userData.finite) continue;
        const n = m.inst.length,
          im = new T.InstancedMesh(o.geometry, o.material, n);
        im.frustumCulled = false;
        im.castShadow = false;
        im.receiveShadow = true;
        im.count = 0;
        im.visible = false;
        im.userData = { keep: true, noNav: true, stream: m.id, level: L };
        group.add(im);
        e.meshes.push(im);
        if (L === LV.length - 1) shadowParts.push(o);
      }
      // the coarsest level also casts every copy's shadow and gives the walking grid its obstacles: the solid parts of a
      // model as one mesh (a shadow has no colour, so one draw a model, not one a material), the see-through and
      // cut-out ones (glass, leaves) each on their own with their material
      for (const [g, mt] of shadowSets(shadowParts)) {
        const sh = new T.InstancedMesh(g, mt, m.inst.length),
          casts = !(mt.transparent && mt.opacity < 0.9),
          small = size(m) < SMALL;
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
      if (L === LV.length - 1) {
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
  // the pictures a level's materials use, each once
  const levelTextures = e => [...new Set(e.meshes.flatMap(im => [...texturesOf(im.material)]))];
  function drop(m, L) {
    const e = m.lv[L];
    if (!e) return;
    m.lv[L] = null;
    if (e.counted) gpu -= e.gpu;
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
      for (const t of texturesOf(mt)) t.dispose();
      mt.dispose();
    }
  }
  function pump() {
    while (running < LOADS && queue.length) {
      queue.sort((a, b) => b.p - a.p);
      const q = queue.shift(),
        m = q.m;
      if (m.lv[q.L] || (q.L !== m.want && q.L !== LV.length - 1) || stopped) continue; // no longer wanted, or already there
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
    pv = new T.Matrix4();
  function update(now) {
    if (stopped) return false;
    /* A level's first draw uploads its textures and vertices and builds its shaders: several models arriving together cost
       a frame of 50-400 ms (mostly the textures), a visible hitch while zooming. So their textures go up a few a frame, and
       a level is drawn once all of its are there, one level a frame; until then the nearest level already drawn stands in. */
    let i = 0;
    for (let px = 0, shown = false; i < arrived.length; ) {
      const [m, L, e] = arrived[i];
      if (m.lv[L] !== e) {
        arrived.splice(i, 1); // let go meanwhile
        continue;
      }
      if ((m.want != null && L < m.want) || m.vis === 0) {
        i++; // finer than this view needs now (zoomed back out), or off screen: sent up only once wanted, else let go when short
        continue;
      }
      if (!e.tex) e.tex = levelTextures(e);
      while (e.tex.length && px < TEX_PIXELS) {
        const t = e.tex.pop(),
          im = t.image;
        try {
          renderer.initTexture(t);
        } catch (err) {
          console.warn('stream: texture upload deferred to the first draw', err);
        }
        px += im && im.width ? im.width * im.height : 1e6;
      }
      if (e.tex.length || shown) break;
      e.ready = shown = dirty = true;
      arrived.splice(i, 1);
    }
    if (i < arrived.length) wake(); // stopped at a level still going up
    const ps = G.unit / Math.max(0.01, camera.zoom) / dpr; // metres of floor per device pixel (orthographic: the same everywhere)
    if (smallWanted() !== smallOn) {
      smallOn = !smallOn; // the graphics level changed: small things' shadows on or off
      for (const o of group.children) if (o.userData.smallCaster) o.castShadow = smallOn;
    }
    const k = camera.projectionMatrix.elements.join() + camera.matrixWorld.elements.join() + dpr + (engine ? engine.level : 0);
    if (k === key && !dirty && !moved.size) return false;
    // the same view with only a chair or two moved: just their models are drawn again
    const todo = k === key && !dirty ? [...moved] : models;
    moved.clear();
    key = k;
    dirty = false;
    const err = ps * (engine && engine.level < 1 ? 1 : 0.5); // allowed error: half a pixel (a whole one on Low)
    let want = LV.length - 1;
    while (want > 0 && LV[want] > err) want--;
    fr.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const m of todo) {
      const vis = m.inst.filter(i => fr.intersectsSphere(i.s));
      m.want = want;
      m.vis = vis.length;
      if (vis.length && !m.lv[want]) request(m, want, vis.length * (m.info.tris[want] || 1));
      let show = m.lv[want] && m.lv[want].ready ? want : -1; // until it arrives: the nearest level already here, finer first
      for (let d = 1; show < 0 && d < LV.length; d++)
        for (const L of [want - d, want + d]) if (show < 0 && m.lv[L] && m.lv[L].ready) show = L;
      for (let L = 0; L < LV.length; L++) {
        const e = m.lv[L];
        if (!e || !e.ready) continue;
        const n = L === show ? vis.length : 0;
        if (n) e.used = now;
        for (const im of e.meshes) {
          if (im.userData.shadowOf) continue;
          for (let i = 0; i < n; i++) im.setMatrixAt(i, vis[i].M);
          im.count = n;
          im.visible = n > 0;
          if (n) im.instanceMatrix.needsUpdate = true;
        }
      }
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
      for (let m; (m = todo.shift()); ) {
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
          out.push({ model: m.id, key: m.info.key || m.id, i, min: b.min.toArray(), max: b.max.toArray() });
        });
      return out;
    },
    // how many models have their stand-ins so far: what rays meet (seating.js). It only grows, as the furniture arrives
    standing: () => standing,
    // furniture is arriving right now: a file being fetched or read, or a level waiting for its textures to go up. Frames
    // stall meanwhile (graphics.js does not hold them against the machine)
    busy: () => running > 0 || arrived.some(([m, L]) => !(m.want != null && L < m.want) && m.vis !== 0),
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
        loading: running + queue.length + arrived.filter(([m, L]) => !(m.want != null && L < m.want) && m.vis !== 0).length, // not those set aside
        pending: [...inflight],
      };
    },
  };
}

export { makeStreamer };
