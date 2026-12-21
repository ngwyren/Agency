"""Lighter meshes for the office's furniture, made in Blender, that look the same as the originals.

The finest level of each streamed model (app/scene/stream/<id>.0.glb) is the author's mesh, every triangle of it: a
keyboard is 300,000 triangles, a calculator 100,000, most of them in bevels and curves rounder than a screen pixel can
show. This makes each of its parts lighter with Blender's own tools and keeps only a result that passes every check:

  1. the part comes in as retopo_io.cjs dumped it (one primitive per material) and its copies of one vertex (split by the
     export wherever a normal, a UV or a colour changes) are welded back into one, so each corner carries its own normal,
     UV and colour;
  2. every vertex on an edge where those change (a UV seam, a hard edge, a colour edge) or on an open edge is locked: the
     Decimate modifier (Collapse) leaves it where it is, so seams cannot tear and outlines cannot move;
  3. Decimate runs at the lowest ratio that still passes, found by halving (each step tried on a fresh copy);
  4. Tris to Quads joins what it can into quads ("lưới 4"): the result is kept as a quad mesh in a .blend to work on;
  5. the checks, on the triangles the app will draw:
       - surface: no point of the new surface is further than --tol (default 0.3 mm) from the original, and no vertex of
         the original further than that from the new one (the app's closest zoom shows 1.5 mm a pixel);
       - shading: the normal the new surface carries, wherever an original vertex lies on it, is within --deg (default 4)
         degrees of the original's on every face of at least half a pixel at the closest zoom (smaller ones cannot be
         seen), and off by more than half that on at most --off (default 0.2 %) of the part's area;
       - texture: the UV there is within --texel (default 0.5) of a texel of the largest picture the material reads;
       - colour: vertex colours within 2/255.
A part that fails at every ratio, or is too small to gain (under --min triangles), keeps its original mesh.

Run (blender 5.x), after `node retopo_io.cjs dump <id>.0.glb <dir>`:
  blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P retopo_furniture.py -- <dir> [--tol 0.0003]
          [--deg 4] [--texel 0.5] [--min 2000] [--blend <dir>/retopo.blend]
It writes <dir>/retopo.json (per part: triangles before and after, quads, the measured errors) and, for each part that
passed, <name>.out.*.bin for `node retopo_io.cjs apply`. The .blend keeps the models: it stays out of the public repository.
"""
import json
import math
import os
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

A = sys.argv[sys.argv.index('--') + 1:]
DIR = A[0]


def opt(k, d):
    return type(d)(A[A.index(k) + 1]) if k in A else d


TOL, DEG, TEXEL, MIN = opt('--tol', 0.0003), opt('--deg', 4.0), opt('--texel', 0.5), opt('--min', 2000)
PX = 0.0015                 # metres: a screen pixel at the app's closest zoom (stream_lods.cjs PX_MIN)
OFF = opt('--off', 0.002)   # the share of a part's area whose normal may be off by more than half of --deg
FLAT = opt('--flat', 40.0)  # degrees: two triangles become a quad only if they lie this flat together (a bent quad is drawn
                            # along its own diagonal, which may not be the original's)
BLEND = opt('--blend', os.path.join(DIR, 'retopo.blend'))
index = json.load(open(os.path.join(DIR, 'index.json')))
ATTR_K = {'POSITION': 3, 'NORMAL': 3, 'TEXCOORD_0': 2, 'COLOR_0': 4}


def load(name, a, k, dt=np.float32):
    return np.fromfile(os.path.join(DIR, '%s.%s.bin' % (name, a)), dtype=dt).reshape(-1, k)


MEASURE = '--measure' in A  # only measure the .out files already in DIR (made by another tool) against the originals


def build(e, out=False):
    """The part as one Blender mesh, its glTF vertices welded: each corner keeps its own normal, UV and colour."""
    name = e['name'] + ('.out' if out else '')
    pos = load(name, 'POSITION', 3)
    tri = load(name, 'indices', 3, np.uint32).astype(np.int64)
    corner = tri.ravel()
    # weld: one Blender vertex per position (exactly equal: they are copies made by the export)
    _, first, inv = np.unique(pos, axis=0, return_index=True, return_inverse=True)
    inv = inv.ravel()
    faces = inv[tri]
    keep = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
    me = bpy.data.meshes.new(name)
    me.from_pydata(pos[first].tolist(), [], faces[keep].tolist())
    if not out:  # (a mesh made by another tool, only measured, may list a triangle twice: kept as it is)
        me.validate(clean_customdata=False)
    if len(me.polygons) != int(keep.sum()):
        return None, None  # a triangle listed twice: leave this part as it is
    corners = corner.reshape(-1, 3)[keep].ravel()  # the glTF vertex behind each Blender corner, in corner order
    data = {}
    for a, k in ATTR_K.items():
        if a in e['attrs'] and a != 'POSITION':
            data[a] = load(name, a, k)[corners]
    if 'TEXCOORD_0' in data:
        uv = me.uv_layers.new(name='UVMap')
        uv.data.foreach_set('uv', data['TEXCOORD_0'].ravel())
    if 'NORMAL' in data:
        at = me.attributes.new('onrm', 'FLOAT_VECTOR', 'CORNER')
        at.data.foreach_set('vector', data['NORMAL'].ravel())
    if 'COLOR_0' in data:
        at = me.attributes.new('ocol', 'FLOAT_COLOR', 'CORNER')
        at.data.foreach_set('color', data['COLOR_0'].ravel())
    return me, data


def corner_arrays(me):
    out = {}
    n = len(me.loops)
    if me.uv_layers:
        a = np.empty(n * 2, np.float32)
        me.uv_layers[0].data.foreach_get('uv', a)
        out['TEXCOORD_0'] = a.reshape(-1, 2)
    if 'onrm' in me.attributes:
        a = np.empty(n * 3, np.float32)
        me.attributes['onrm'].data.foreach_get('vector', a)
        out['NORMAL'] = a.reshape(-1, 3)
    if 'ocol' in me.attributes:
        a = np.empty(n * 4, np.float32)
        me.attributes['ocol'].data.foreach_get('color', a)
        out['COLOR_0'] = a.reshape(-1, 4)
    return out


def locked(me):
    """Vertices on an open edge or where a corner attribute changes around them (seams, hard edges, colour edges)."""
    nv = len(me.vertices)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get('vertex_index', lv)
    lock = np.zeros(nv, bool)
    for a in corner_arrays(me).values():
        q = np.round(a / (1e-4 if a.shape[1] != 3 else 2e-3)).astype(np.int64)  # UV, colour to 1e-4; normals to ~0.1 degree
        key = np.unique(np.column_stack([lv, q]), axis=0)
        lock |= np.bincount(key[:, 0], minlength=nv) > 1
    bm = bmesh.new()
    bm.from_mesh(me)
    for ed in bm.edges:
        if not ed.is_manifold:
            lock[ed.verts[0].index] = lock[ed.verts[1].index] = True
    bm.free()
    return lock


def triangles(ob):
    """The triangles the app will draw (quads cut along Blender's own diagonal), with each corner's attributes."""
    me = ob.data
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    lt = np.empty(nt * 3, np.int64)
    me.loop_triangles.foreach_get('loops', lt)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get('vertex_index', lv)
    co = np.empty(len(me.vertices) * 3, np.float64)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3), lv[lt].reshape(-1, 3), lt.reshape(-1, 3), corner_arrays(me)


def measure(orig, new, tex, most=40000):
    """Two-sided surface distance, and normal/UV/colour error where the original's corners land on the new surface
    (at most `most` of them, spread evenly over the part)."""
    oco, otri, olt, oat = orig
    nco, ntri, nlt, nat = new
    obvh = BVHTree.FromPolygons(oco.tolist(), otri.tolist(), all_triangles=True)
    nbvh = BVHTree.FromPolygons(nco.tolist(), ntri.tolist(), all_triangles=True)
    far = 0.0
    # the new surface: its vertices and the middle of each triangle, against the original
    for p in np.vstack([nco, nco[ntri].mean(1)]):
        d = obvh.find_nearest(p)[3]
        if d is None:
            return {'far': 1e9}
        far = max(far, d)
    # the original's corners, slightly inside their triangle (a seam's two sides are told apart), against the new surface
    step = max(1, len(otri) * 3 // most)
    sel = np.arange(0, len(otri) * 3, step)
    t, c = sel // 3, sel % 3
    oc = oco[otri]
    inner = oc[t, c] * 0.9 + oc[t].mean(1) * 0.1
    # every new triangle within reach of each point is a candidate (thin parts and sheets that lie on one another have
    # several): the point is judged by the one that matches it best
    rows, loc, f = [], [], []
    for i, p in enumerate(inner):
        d = nbvh.find_nearest(p)[3]
        far = max(far, d)
        for hit in nbvh.find_nearest_range(p, d + 2e-5):
            rows.append(i)
            loc.append(hit[0])
            f.append(hit[2])
    rows, loc, f = np.array(rows), np.array(loc), np.array(f, np.int64)
    t, c = t[rows], c[rows]
    v = nco[ntri[f]]
    v0, v1, v2 = v[:, 1] - v[:, 0], v[:, 2] - v[:, 0], loc - v[:, 0]
    d00, d01, d11 = (v0 * v0).sum(1), (v0 * v1).sum(1), (v1 * v1).sum(1)
    d20, d21 = (v2 * v0).sum(1), (v2 * v1).sum(1)
    den = d00 * d11 - d01 * d01
    den = np.where(den > 1e-30, den, 1)
    b1, b2 = (d11 * d20 - d01 * d21) / den, (d00 * d21 - d01 * d20) / den
    w = np.column_stack([1 - b1 - b2, b1, b2])
    ow = np.full((len(rows), 3), 0.1 / 3)
    ow[np.arange(len(rows)), c] += 0.9   # the original's own value at the inner point: attributes are linear on a triangle
    fl, tl = nlt[f], olt[t]
    best = lambda err: (lambda out: (np.minimum.at(out, rows, err), out)[1])(np.full(len(sel), np.inf))
    r = {'far': far}

    def at(arr, ix, wt):
        return (wt[:, :, None] * arr[ix]).sum(1)
    if 'NORMAL' in oat:
        a, b = at(nat['NORMAL'], fl, w), at(oat['NORMAL'], tl, ow)
        na, nb = np.linalg.norm(a, axis=1), np.linalg.norm(b, axis=1)
        cos = np.clip((a * b).sum(1) / np.maximum(na * nb, 1e-12), -1, 1)
        deg = best(np.degrees(np.arccos(cos)))
        fin = np.isfinite(deg)
        if fin.any():
            # what an eye can see: the normal on faces of at least half a pixel at the closest zoom (PX), and how much of
            # the part's area is off by more than half of DEG at all
            area = 0.5 * np.linalg.norm(np.cross(oc[:, 1] - oc[:, 0], oc[:, 2] - oc[:, 0]), axis=1)[sel // 3]
            seen = fin & (area >= (PX / 2) ** 2)
            r['deg'] = float(deg[seen].max()) if seen.any() else 0.0
            r['deg_all'] = float(deg[fin].max())
            r['off_area'] = float(area[fin & (deg > DEG / 2)].sum() / max(area[fin].sum(), 1e-30))
    if 'TEXCOORD_0' in oat and tex:
        r['texel'] = float(best(np.abs(at(nat['TEXCOORD_0'], fl, w) - at(oat['TEXCOORD_0'], tl, ow)).max(1)).max()) * tex
    if 'COLOR_0' in oat:
        r['col'] = float(best(np.abs(at(nat['COLOR_0'], fl, w) - at(oat['COLOR_0'], tl, ow)).max(1)).max()) * 255
    return r


def passes(m):
    return (m['far'] <= TOL and m.get('deg', 0) <= DEG and m.get('off_area', 0) <= OFF and m.get('texel', 0) <= TEXEL
            and m.get('col', 0) <= 2.0)


def reduce(ob0, lock, ratio):
    ob = ob0.copy()
    ob.data = ob0.data.copy()
    bpy.context.scene.collection.objects.link(ob)
    g = ob.vertex_groups.new(name='free')
    g.add(np.nonzero(~lock)[0].tolist(), 1.0, 'REPLACE')  # Decimate collapses freely only where the group's weight is 1
    m = ob.modifiers.new('Decimate', 'DECIMATE')
    m.decimate_type = 'COLLAPSE'
    m.ratio = ratio
    m.vertex_group = 'free'
    m.vertex_group_factor = 1000.0
    m.use_collapse_triangulate = True
    # the modifier applied (the mesh as evaluated): triangles, the very ones the app will draw
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    old = ob.data
    ob.modifiers.clear()
    ob.vertex_groups.clear()
    ob.data = me
    bpy.data.meshes.remove(old)
    return ob


def to_quads(ob):
    """Tris to Quads (bmesh's join_triangles, the operator's own code) for working in Blender: two triangles become a quad
    where they agree in UVs, colours, material and hard edges. A diagonal between two triangles whose corners disagree on a
    normal is a hard edge: marked sharp, it stays. (The app draws the triangles that were measured, not these quads.)"""
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    nl = bm.loops.layers.float_vector.get('onrm')
    if nl is not None:
        for ed in bm.edges:
            ls = ed.link_loops
            if len(ls) != 2:
                continue
            a, b = ls
            for la in (a, a.link_loop_next):
                lb = b if b.vert is la.vert else b.link_loop_next
                if (la[nl] - lb[nl]).length > 2e-3:
                    ed.smooth = False
                    break
    bmesh.ops.join_triangles(bm, faces=bm.faces[:], cmp_seam=True, cmp_sharp=True, cmp_uvs=True, cmp_vcols=True,
                             cmp_materials=True, angle_face_threshold=math.radians(FLAT),
                             angle_shape_threshold=math.radians(40))
    bm.to_mesh(me)
    bm.free()
    return sum(1 for p in me.polygons if len(p.vertices) == 4)


def transfer_normals(orig, ob):
    """Shading: each corner of the new mesh takes the original surface's own normal where it lies (on the original face
    that faces the same way as its own, so the two sides of a hard edge keep theirs), not the one Decimate averaged."""
    me = ob.data
    if 'onrm' not in me.attributes:
        return
    oco, otri, olt, oat = orig
    obvh = BVHTree.FromPolygons(oco.tolist(), otri.tolist(), all_triangles=True)
    ofn = np.cross(oco[otri[:, 1]] - oco[otri[:, 0]], oco[otri[:, 2]] - oco[otri[:, 0]])
    ofn /= np.maximum(np.linalg.norm(ofn, axis=1, keepdims=True), 1e-30)
    me.calc_loop_triangles()
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get('vertex_index', lv)
    lp = np.empty(len(me.loops), np.int64)
    for p in me.polygons:
        lp[p.loop_start:p.loop_start + p.loop_total] = p.index
    pc = np.empty(len(me.polygons) * 3)
    me.polygons.foreach_get('center', pc)
    pn = np.empty(len(me.polygons) * 3)
    me.polygons.foreach_get('normal', pn)
    pc, pn = pc.reshape(-1, 3), pn.reshape(-1, 3)
    pts = co[lv] * 0.9 + pc[lp] * 0.1
    out = np.empty((len(me.loops), 3), np.float32)
    on = oat['NORMAL']
    for i, p in enumerate(pts):
        d = obvh.find_nearest(p)[3]
        hits = obvh.find_nearest_range(p, d + 2e-5)
        f = max(hits, key=lambda h: float(ofn[h[2]] @ pn[lp[i]]))[2] if len(hits) > 1 else hits[0][2]
        v = oco[otri[f]]
        v0, v1, v2 = v[1] - v[0], v[2] - v[0], np.asarray(p) - v[0]
        d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
        den = d00 * d11 - d01 * d01
        if den <= 1e-30:
            out[i] = on[olt[f]].mean(0)
            continue
        b1 = (d11 * d20 - d01 * d21) / den
        b2 = (d00 * d21 - d01 * d20) / den
        n = (1 - b1 - b2) * on[olt[f][0]] + b1 * on[olt[f][1]] + b2 * on[olt[f][2]]
        out[i] = n / max(np.linalg.norm(n), 1e-12)
    me.attributes['onrm'].data.foreach_set('vector', out.ravel())


def write(name, tris_of, e):
    """Back to glTF vertices: one per distinct (vertex, normal, UV, colour), and the triangles over them."""
    co, tv, tl, at = tris_of
    cols = [tv.ravel()[:, None].astype(np.float64)]
    names = []
    for a in ('NORMAL', 'TEXCOORD_0', 'COLOR_0'):
        if a in at:
            cols.append(at[a][tl.ravel()].astype(np.float64))
            names.append(a)
    key = np.hstack(cols)
    uniq, inv = np.unique(key, axis=0, return_inverse=True)
    vid = uniq[:, 0].astype(np.int64)
    out = {'POSITION': co[vid].astype(np.float32)}
    o = 1
    for a in names:
        k = ATTR_K[a]
        v = uniq[:, o:o + k].astype(np.float32)
        if a == 'NORMAL':
            v /= np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-12)
        out[a] = v
        o += k
    for a, v in out.items():
        if a in e['attrs']:
            v.tofile(os.path.join(DIR, '%s.out.%s.bin' % (name, a)))
    inv.ravel().astype(np.uint32).tofile(os.path.join(DIR, '%s.out.indices.bin' % name))
    return len(uniq)


report = {'tol': TOL, 'deg': DEG, 'texel': TEXEL, 'prims': {}}
coll = bpy.data.collections.new('retopo')
bpy.context.scene.collection.children.link(coll)
for e in index:
    t0 = time.time()
    r = {'mesh': e['mesh'], 'material': e['material'], 'before': e['triangles'], 'ok': False}
    report['prims'][e['name']] = r
    if e['triangles'] < MIN:
        r['why'] = 'small'
        continue
    me, data = build(e)
    if me is None:
        r['why'] = 'duplicate triangles'
        continue
    ob0 = bpy.data.objects.new(e['name'] + '_orig', me)
    bpy.context.scene.collection.objects.link(ob0)
    orig = triangles(ob0)
    if MEASURE:
        me2, _ = build(e, out=True)
        ob = bpy.data.objects.new(e['name'] + '_out', me2)
        bpy.context.scene.collection.objects.link(ob)
        new = triangles(ob)
        m = measure(orig, new, e['tex'])
        r.update(ok=passes(m), after=len(new[1]), **{k: round(v, 6) for k, v in m.items()})
        print('RETOPO', e['name'], json.dumps(r), flush=True)
        continue
    lock = locked(me)
    r['locked'] = round(float(lock.mean()), 3)
    best, lo, hi = None, 0.0, 1.0
    for step in range(8):  # first the join alone (ratio 1), then halving on the ratio: 1/128 of the range at the end
        mid = 1.0 if step == 0 else (lo + hi) / 2
        ob = reduce(ob0, lock, mid)
        transfer_normals(orig, ob)
        new = triangles(ob)
        m = measure(orig, new, e['tex'])
        print('TRY', e['name'], round(mid, 4), len(new[1]), {k: round(v, 5) for k, v in m.items()}, flush=True)
        if step == 0:
            if not passes(m):
                bpy.data.objects.remove(ob, do_unlink=True)
                break
            bpy.data.objects.remove(ob, do_unlink=True)
            continue
        if passes(m) and len(new[1]) < 0.9 * e['triangles']:
            if best:
                bpy.data.objects.remove(best[0], do_unlink=True)
            best = (ob, new, m, mid)
            hi = mid
        else:
            bpy.data.objects.remove(ob, do_unlink=True)
            lo = mid
    if best:
        ob, new, m, ratio = best
        nv = write(e['name'], new, e)
        q = to_quads(ob)
        r.update(ok=True, ratio=round(ratio, 4), after=len(new[1]), faces=len(ob.data.polygons), quads=q,
                 vertices=nv, **{k: round(v, 6) for k, v in m.items()})
        ob.name = '%s %s' % (e['mesh'], e['material'])
        bpy.context.scene.collection.objects.unlink(ob)
        coll.objects.link(ob)
    else:
        r['why'] = 'no ratio passed'
    bpy.data.objects.remove(ob0, do_unlink=True)
    r['sec'] = round(time.time() - t0, 1)
    print('RETOPO', e['name'], json.dumps(r), flush=True)

json.dump(report, open(os.path.join(DIR, 'measure.json' if MEASURE else 'retopo.json'), 'w'), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
tb = sum(r['before'] for r in report['prims'].values())
ta = sum(r.get('after', r['before']) for r in report['prims'].values())
print('RETOPO total triangles', tb, '->', ta)
