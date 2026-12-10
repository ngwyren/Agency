/* The streamed office: each model at the detail a screen pixel can show, loaded and freed on demand. */
import { $ } from '../lib/dom.js';
import { G, T, camera } from './core.js';
import { disposeTree, finiteGeometry } from './geometry.js';
import { dpr } from './graphics.js';
import { SHADOW_LAYER } from './lighting.js';
import { wake } from './loop.js';
import { C, prepMaterials, tameMaterials } from './materials.js';
import { NAMES, parseGlb } from './office.js';
import { engine } from './pipeline.js';

/* streamed office: every model at its original detail, drawn at the detail a screen pixel can show:
   The office comes as a light room shell plus a set of files per model (stream.json, made by blender/stream_lods.cjs):
   level 0 is the original mesh with every triangle, levels 1-3 stay within 1.5 / 5 / 12 mm of it. On each new view the
   coarsest level whose error is under half a device pixel is drawn, so the picture matches the original; only the copies
   on screen are drawn, all copies of a model in one draw per material (instancing). A finer level loads when you zoom in,
   and levels no view needs are let go when GPU memory runs short. Shadows and the walking grid use level 3. */
function makeStreamer(st, fetchFile, root) {
  const LV = st.levels,
    group = new T.Group(),
    models = [],
    byId = {},
    hits = [],
    queue = [];
  const GPU_BUDGET = 700e6,
    LOADS = 3;
  let dirty = true,
    stopped = false,
    running = 0,
    key = '',
    gpu = 0;
  const inflight = new Set(); // files being fetched and parsed right now (stats().pending)
  group.name = 'STREAM';
  root.add(group);
  for (const [id, info] of Object.entries(st.models)) {
    const m = { id, info, inst: [], lv: [], failed: [], want: LV.length - 1, shown: -1, vis: 0 };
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
        if (o.isMesh && o.geometry && o.material && !Array.isArray(o.material)) parts.push(o);
      });
      const moved = new Set();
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
        if (L === LV.length - 1) {
          // the coarsest level also casts every copy's shadow and gives the walking grid its obstacles
          const sh = new T.InstancedMesh(o.geometry, o.material, n);
          sh.frustumCulled = false;
          sh.castShadow = !(o.material.transparent && o.material.opacity < 0.9);
          sh.receiveShadow = false;
          sh.layers.set(SHADOW_LAYER);
          m.inst.forEach((it, i) => sh.setMatrixAt(i, it.M));
          sh.instanceMatrix.needsUpdate = true;
          sh.userData = { keep: true, shadowOf: m.id };
          group.add(sh);
          e.meshes.push(sh);
        }
      }
      e.ready = true;
      gpu += e.gpu;
      dirty = true;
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
  function drop(m, L) {
    const e = m.lv[L];
    if (!e) return;
    m.lv[L] = null;
    if (e.ready) gpu -= e.gpu;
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
      for (const k in mt) {
        const v = mt[k];
        if (v && v.isTexture) v.dispose();
      }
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
    const ps = G.unit / Math.max(0.01, camera.zoom) / dpr; // metres of floor per device pixel (orthographic: the same everywhere)
    const k = camera.projectionMatrix.elements.join() + camera.matrixWorld.elements.join() + dpr + (engine ? engine.level : 0);
    if (k === key && !dirty) return false;
    key = k;
    dirty = false;
    const err = ps * (engine && engine.level < 1 ? 1 : 0.5); // allowed error: half a pixel (a whole one on Low)
    let want = LV.length - 1;
    while (want > 0 && LV[want] > err) want--;
    fr.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const m of models) {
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
          if (e && e.ready && L !== LV.length - 1 && L !== m.shown && L !== m.want) spare.push([e.used, m, L]);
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
        loading: running + queue.length,
        pending: [...inflight],
      };
    },
  };
}

export { makeStreamer };
