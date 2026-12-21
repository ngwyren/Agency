"""The office's models as quad meshes, in one .blend, with proof that nothing broke on the way.

A browser draws triangles, so the app's files (scene/stream/*.glb, the character files) are triangle soup: every quad of the
original models was cut in two on export, and every vertex was split wherever its normals or UVs differ. This puts the
quads back for work in Blender. It never moves a vertex and never changes the surface: it only (1) welds the copies of
one vertex that the export split, (2) drops triangles two of whose corners are one place and (3) dissolves the diagonal between two
triangles that lie flat together (Blender's Tris to Quads, at its own limits) and agree in everything a corner carries
(normal, every UV map, colours, material). Bone weights and shape keys ride on the vertices and are never touched.

A triangle with no area (three corners on one line) stays a triangle: it draws nothing, but it stitches its neighbours
together. A triangle the file lists twice on the same three vertices gets vertices of its own for the copy, because Blender
holds one face on three vertices.

Then it checks its own work on the finished mesh, object by object, and one that fails any check keeps its original mesh:
  - every vertex stands where its original stood, with the same bone weights, shape keys and vertex attributes;
  - no face has more than four corners, and the open edges are the same set as before: no hole was torn, none closed;
  - every corner has the UVs and colours its original had, exactly, and its normal to within a degree (Blender keeps
    normals in a packed form; the report counts the corners over half a degree); every face has its material;
  - Blender draws each quad as the very two triangles it was made of (a quad's corners are numbered so that Blender's
    own diagonal, corner 0 to corner 2, is the original one), so what is drawn is the original, triangle for triangle;
  - for a skinned mesh, in every sampled frame of every animation and with each shape key fully on, the skeleton moves the
    new mesh's vertices exactly as it moved the old one's, and the triangles drawn stay those same triangles.

Run (scene = the app's scene folder, with stream.json, stream/ and the character files):
  blender -b --factory-startup --disable-autoexec -P quad_meshes.py -- <scene> <out.blend> [--report out.json]
  [--face 40] [--shape 40] [--flat metres] [--step 2] [--only key,key] [--parts] [--no-people]
--face and --shape are Blender's own Tris to Quads limits. --flat also sends back to triangles any quad whose two diagonals
are further apart than that in some pose (off by default: drawn along its own diagonal, a bent quad is the original surface).
<out.blend> is the office as stream.json lays it out (room, every copy of every model, each character file scene.json
names, with its skeleton and animations, sun, sky, camera). --no-people leaves the characters out. --parts leaves the models unplaced,
one collection each. The .blend holds the
models themselves, so it stays out of the public repository.
"""
import bpy, bmesh, json, math, os, re, sys, time
import numpy as np
from mathutils import Matrix

ARGS = sys.argv[sys.argv.index('--') + 1:]
SCENE, OUT = ARGS[0], ARGS[1]
def opt(k, d): return ARGS[ARGS.index(k) + 1] if k in ARGS else d
FLAT, STEP = float(opt('--flat', 0)), int(opt('--step', 2))
FACE, SHAPE = math.radians(float(opt('--face', 40))), math.radians(float(opt('--shape', 40)))
ONLY = set(filter(None, opt('--only', '').split(',')))
REPORT = opt('--report', os.path.splitext(OUT)[0] + '.json')
DIR = os.path.join(SCENE, 'stream')
st = json.load(open(os.path.join(SCENE, 'stream.json')))

F32, I32 = np.float32, np.int32
FLOATS = {'FLOAT': ('value', 1), 'FLOAT_VECTOR': ('vector', 3), 'FLOAT_COLOR': ('color', 4), 'BYTE_COLOR': ('color', 4),
          'FLOAT2': ('vector', 2), 'QUATERNION': ('value', 4)}
INTS = {'INT': ('value', 1), 'INT8': ('value', 1), 'INT32_2D': ('value', 2), 'BOOLEAN': ('value', 1)}
OWN = {'position', 'custom_normal', 'sharp_edge', 'sharp_face', 'material_index', 'uv_seam', 'q_wid', 'q_nor', 'q_keep'}


def unit(v):
    """Directions of length one; a vector with no length stays as it is."""
    n = np.linalg.norm(v, axis=1, keepdims=True)
    return np.where(n > 1e-6, v / np.maximum(n, 1e-30), 0)


def get(coll, prop, k, dtype=F32):
    a = np.empty(len(coll) * k, dtype); coll.foreach_get(prop, a)
    return a.reshape(-1, k) if k > 1 else a


def kind(a):
    if a.data_type in FLOATS: return FLOATS[a.data_type] + (F32,)
    if a.data_type in INTS: return INTS[a.data_type] + (np.bool_ if a.data_type == 'BOOLEAN' else I32,)
    raise RuntimeError('attribute %s of a kind this tool does not carry: %s' % (a.name, a.data_type))


def layers(me, domain):
    """Every attribute the mesh carries on that domain (UV maps and colours among them), by name."""
    out = {}
    for a in me.attributes:
        if a.domain != domain or a.name in OWN or a.name.startswith('.') or a.is_internal: continue
        prop, k, dt = kind(a)
        out[a.name] = get(a.data, prop, k, dt).reshape(len(a.data), k).astype(np.float64)
    return out


def weights(o):
    """Each vertex's bone weights, exactly as stored."""
    if not o.vertex_groups: return None
    return [tuple(sorted((g.group, g.weight) for g in v.groups)) for v in o.data.vertices]


def shapes(me):
    return np.hstack([get(k.data, 'co', 3) for k in me.shape_keys.key_blocks]) if me.shape_keys else np.zeros((len(me.vertices), 0), F32)


def pack(a, b, c, n):
    """One number for a triangle of welded vertices, whatever corner it starts at and whichever way it turns."""
    s = np.sort(np.stack([a, b, c], 1).astype(np.int64), 1)
    return (s[:, 0] * n + s[:, 1]) * n + s[:, 2]


def canon(t, n):
    """One number for a triangle that does tell which way it turns, and the corner it was read from."""
    r = t.argmin(1); i = np.arange(len(t)); t = t.astype(np.int64)
    return (t[i, r] * n + t[i, (r + 1) % 3]) * n + t[i, (r + 2) % 3], r


def pair(a, b, n):
    a, b = a.astype(np.int64), b.astype(np.int64)
    return np.minimum(a, b) * n + np.maximum(a, b)


class Original:
    """What a mesh was before anything touched it."""

    def __init__(self, o):
        me = o.data
        self.co = get(me.vertices, 'co', 3) + F32(0)                    # + 0: a minus zero is the same place as a zero
        self.lv = get(me.loops, 'vertex_index', 1, I32)
        ls, lt = get(me.polygons, 'loop_start', 1, I32), get(me.polygons, 'loop_total', 1, I32)
        if len(lt) and not ((lt == 3).all() and (ls == 3 * np.arange(len(lt))).all()):
            raise RuntimeError('not a triangle mesh')
        self.tri = self.lv.reshape(-1, 3)
        self.nor = unit(get(me.corner_normals, 'vector', 3).astype(np.float64))   # Blender hands some out shorter than one
        self.mat = get(me.polygons, 'material_index', 1, I32)
        self.corner, self.point = layers(me, 'CORNER'), layers(me, 'POINT')
        self.w, self.keys = weights(o), shapes(me)
        p = self.co.astype(np.float64)[self.tri]; e = [p[:, (i + 1) % 3] - p[:, i] for i in range(3)]
        area = np.linalg.norm(np.cross(e[0], -e[2]), axis=1) / 2
        self.thin = area <= 1e-7 * np.max([np.einsum('ij,ij->i', x, x) for x in e], 0)   # no area: it draws nothing
        self.classes()

    def classes(self):
        """Which vertices are one vertex that the export split: the same place, the same bone weights, shape keys and vertex
        attributes. Two triangles on the same three places (the two faces of a double-sided sheet) keep their own."""
        nv = len(self.co)
        key = np.ascontiguousarray(np.hstack([self.co, self.keys + F32(0)] + [v.astype(F32) for v in self.point.values()]))
        _, cls = np.unique(key.view(np.dtype((np.void, key.dtype.itemsize * key.shape[1]))).ravel(), return_inverse=True)
        if self.w:
            seen = {}; cls = np.array([seen.setdefault((int(c), s), len(seen)) for c, s in zip(cls, self.w)], np.int64)
        sheet = np.zeros(nv, np.int64)
        for turn in range(4):
            _, c = np.unique(np.stack([cls, sheet], 1), axis=0, return_inverse=True); c = c.ravel(); n = int(c.max()) + 1 if nv else 1
            tw = c[self.tri]; alive = (tw[:, 0] != tw[:, 1]) & (tw[:, 1] != tw[:, 2]) & (tw[:, 0] != tw[:, 2])
            k = pack(tw[:, 0], tw[:, 1], tw[:, 2], n)
            ids = np.nonzero(alive)[0]; order = ids[np.argsort(k[ids], kind='stable')]
            again = np.zeros(len(tw), bool); again[order[1:][k[order[1:]] == k[order[:-1]]]] = True
            if not again.any() or turn == 3: break
            used = self.tri[again].ravel()
            sheet[used] = 1 if turn == 0 else 2 + used             # a second sheet; if that is not enough, no welding at all
        rep = np.zeros(n, np.int64); rep[c[::-1]] = np.arange(nv)[::-1]             # the first vertex of each class
        if again.any():           # the same three vertices listed twice: Blender holds one face on them, so the copy gets its own
            ids = np.nonzero(again)[0]; tw = tw.copy(); tw[ids] = n + np.arange(3 * len(ids)).reshape(-1, 3)
            rep = np.concatenate([rep, self.tri[ids].ravel()]); n += 3 * len(ids)
            k = pack(tw[:, 0], tw[:, 1], tw[:, 2], n)
        if n >= 2 ** 21: raise RuntimeError('too many vertices for this tool')
        self.cls, self.n, self.tw, self.alive, self.key, self.again, self.rep = c, n, tw, alive, k, again, rep


def world(o, co):
    M = np.array(o.matrix_world, np.float64)
    return co.astype(np.float64) @ M[:3, :3].T + M[:3, 3]


def poses(o, actions, drawn=None):
    """Where the object's vertices stand in the world: at rest, with each shape key fully on, and, under a skeleton, in every
    STEP-th frame of every animation. With `drawn` (the triangles Blender draws at rest), also the poses in which it draws
    other triangles."""
    S = bpy.context.scene

    def snap(label):
        bpy.context.view_layer.update()
        e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = e.to_mesh()
        if len(m.vertices) != len(o.data.vertices): raise RuntimeError('a modifier changes the vertex count')
        out.append((label, world(o, get(m.vertices, 'co', 3))))
        if drawn is not None:
            m.calc_loop_triangles()
            if not np.array_equal(get(m.loop_triangles, 'loops', 3, I32), drawn): other.append(label)
        e.to_mesh_clear()
    out, other = [], []; arm = o.find_armature(); keys = o.data.shape_keys
    ad = arm.animation_data if arm else None
    if ad:
        was = (ad.action, [t.mute for t in ad.nla_tracks]); ad.action = None
        for t in ad.nla_tracks: t.mute = True
    def rest():
        if arm:
            for b in arm.pose.bones: b.matrix_basis.identity()
    rest(); snap('rest')
    if keys:
        for kb in keys.key_blocks[1:]:
            v = kb.value; kb.value = 1; snap('shape key ' + kb.name); kb.value = v
    if ad:
        for act in actions:
            rest(); ad.action = act
            if hasattr(ad, 'action_slot') and getattr(act, 'slots', None) and ad.action_slot is None: ad.action_slot = act.slots[0]
            a, b = (int(round(x)) for x in act.frame_range)
            for f in sorted(set(range(a, b + 1, STEP)) | {b}):
                S.frame_set(f); snap('%s @%d' % (act.name, f))
        ad.action = None; rest(); S.frame_set(0)
        ad.action = was[0]
        for t, m in zip(ad.nla_tracks, was[1]): t.mute = m
    return out, other


def at_rest(o, co): return [('rest', world(o, co))], []
def moves(o): return bool(o.find_armature() or o.data.shape_keys)


def bend(P, quads):
    """How far apart a quad's two diagonals are, at worst over the poses: 0 for a flat quad. The surface differs by no more
    than this whichever diagonal it is drawn with."""
    worst = np.zeros(len(quads))
    for _, X in P:
        A, B, C, D = (X[quads[:, i]] for i in range(4))
        n = np.cross(C - A, D - B); ln = np.linalg.norm(n, axis=1)
        d = np.abs(np.einsum('ij,ij->i', B - A, n)) / np.maximum(ln, 1e-30)
        worst = np.maximum(worst, np.where(ln > 1e-20, d, 0))
    return worst


def folds(P, quads):
    """The quads that fold over their corner-0-to-2 diagonal in some pose: there Blender would draw the other diagonal."""
    out = np.zeros(len(quads), bool)
    for _, X in P:
        A, B, C, D = (X[quads[:, i]] for i in range(4))
        a, b = np.cross(B - A, C - A), np.cross(D - A, C - A)
        out |= np.einsum('ij,ij->i', a, b) > -.05 * np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1) - 1e-30
    return out


def start_at(me, shift):
    """Each face's corners renumbered to start `shift` (0 or 1) corners later, with everything the corners carry."""
    ls = get(me.polygons, 'loop_start', 1, I32).astype(np.int64)[shift > 0]
    perm = np.arange(len(me.loops))
    for i in range(4): perm[ls + i] = ls + (i + 1) % 4
    for a in me.attributes:
        if a.domain != 'CORNER': continue
        prop, k, dt = kind(a); x = get(a.data, prop, k, dt).reshape(len(a.data), -1)[perm]
        a.data.foreach_set(prop, np.ascontiguousarray(x).ravel())


def corner_readers(bm, skip):
    L = bm.loops.layers; out = []
    for u in L.uv.values(): out.append(lambda l, u=u: tuple(l[u].uv))
    for name in ('color', 'float_color', 'float_vector'):
        for x in getattr(L, name, {}).values() if hasattr(L, name) else []:
            if x.name not in skip: out.append(lambda l, x=x: tuple(l[x]))
    for name in ('float', 'int'):
        for x in getattr(L, name).values():
            if x.name not in skip: out.append(lambda l, x=x: (l[x],))
    return out


def quadify(o, A, P):
    """The object's mesh with its split vertices welded and its flat, matching triangle pairs joined into quads."""
    me = o.data
    me.attributes.new('q_wid', 'INT', 'POINT').data.foreach_set('value', A.cls.astype(I32))
    me.attributes.new('q_nor', 'FLOAT_VECTOR', 'CORNER').data.foreach_set('vector', A.nor.astype(F32).ravel())
    me.attributes.new('q_keep', 'INT', 'FACE').data.foreach_set('value', A.again.astype(I32))
    bm = bmesh.new(); bm.from_mesh(me)
    if len(bm.faces) != len(me.polygons): bm.free(); raise RuntimeError('Blender could not hold every face')
    wid, ln, keep = bm.verts.layers.int['q_wid'], bm.loops.layers.float_vector['q_nor'], bm.faces.layers.int['q_keep']
    bm.faces.ensure_lookup_table()
    for f, t in [(bm.faces[t], t) for t in np.nonzero(A.again)[0].tolist()]:       # a face listed twice: off onto vertices of its own
        new = dict(zip(A.cls[A.tri[t]].tolist(), A.tw[t].tolist()))
        f = next(g for g in bmesh.ops.split(bm, geom=[f])['geom'] if isinstance(g, bmesh.types.BMFace))
        for v in f.verts: v[wid] = new[v[wid]]
    first, target = {}, {}
    for v in bm.verts:
        t = first.setdefault(v[wid], v)
        if t is not v: target[v] = t
    bmesh.ops.weld_verts(bm, targetmap=target)

    # an edge is a line the surface breaks on (sharp) when the two faces' normals differ at either end, and a line something
    # painted on it breaks on (seam) when any UV map or colour does: no quad is made across either
    readers = corner_readers(bm, {'q_nor'})
    def differ(p, q, tol): return any(abs(a - b) > tol for a, b in zip(p, q))
    for e in bm.edges:
        e.smooth = True; e.seam = False
        if len(e.link_faces) != 2: continue
        l1, l2 = e.link_loops
        p1, q1 = l1, l1.link_loop_next
        p2, q2 = (l2, l2.link_loop_next) if l2.vert == l1.vert else (l2.link_loop_next, l2)
        e.smooth = not (differ(p1[ln], p2[ln], 1e-3) or differ(q1[ln], q2[ln], 1e-3))
        e.seam = any(differ(r(p1), r(p2), 1e-6) or differ(r(q1), r(q2), 1e-6) for r in readers)

    def thin(f):                                                      # no area: three corners on one line
        a = f.calc_area(); m = max(e.calc_length() for e in f.edges)
        return a <= 1e-7 * m * m
    tris = []
    for f in bm.faces:
        if thin(f):                    # it stays (it stitches its neighbours together) but must not lend them its direction:
            for e in f.edges: e.smooth = False                         # Blender works a corner's normal out from the faces around
        elif not f[keep]: tris.append(f)
    bmesh.ops.join_triangles(bm, faces=tris, cmp_seam=True, cmp_sharp=True, cmp_uvs=True, cmp_vcols=True, cmp_materials=True,
                             angle_face_threshold=FACE, angle_shape_threshold=SHAPE, topology_influence=1.0)

    # a quad goes back to the two triangles it was, cut along the diagonal it had, if in some pose it folds over that
    # diagonal (Blender would draw the other one) or, with --flat, is bent by more than that
    quads = [f for f in bm.faces if len(f.verts) == 4]
    had = np.sort(A.key[A.alive])
    def original(Q):                                                  # which quads had their diagonal from corner 0 to 2
        def was(i, j, k):
            x = pack(Q[:, i], Q[:, j], Q[:, k], A.n); at = np.minimum(np.searchsorted(had, x), len(had) - 1)
            return had[at] == x
        d02 = was(0, 1, 2) & was(0, 2, 3)
        if not (d02 | (was(0, 1, 3) & was(1, 2, 3))).all(): raise RuntimeError('a quad that is not two of the original triangles')
        return d02
    back = 0
    if quads:
        Q = np.array([[v[wid] for v in f.verts] for f in quads], np.int64)
        try: d02 = original(Q)
        except RuntimeError: bm.free(); raise
        Qr = np.where(d02[:, None], Q, np.roll(Q, -1, 1))             # corners in the order they will be numbered
        # A concave quad can make the tessellator choose the other diagonal and
        # invert a corner. Check both before letting a quad into the editable mesh.
        undo = folds(P, A.rep[Qr]) | folds(P, A.rep[np.roll(Qr, 1, axis=1)])
        if FLAT > 0: undo |= bend(P, A.rep[Qr]) > FLAT
        for i in np.nonzero(undo)[0]:
            f = quads[i]; va, vb = (f.verts[0], f.verts[2]) if d02[i] else (f.verts[1], f.verts[3])
            old = [next(l for l in f.loops if l.vert == v) for v in (va, vb)]
            f2, _ = bmesh.utils.face_split(f, va, vb)
            for l0 in old:
                for g in (f, f2):
                    for l in g.loops:
                        if l.vert == l0.vert and l != l0: l.copy_from(l0)
            back += 1
    bm.to_mesh(me); bm.free()
    # number each quad's corners so that its own diagonal is the one Blender draws
    lt = get(me.polygons, 'loop_total', 1, I32); ls = get(me.polygons, 'loop_start', 1, I32).astype(np.int64)
    fw = get(me.attributes['q_wid'].data, 'value', 1, I32)[get(me.loops, 'vertex_index', 1, I32)]
    shift = np.zeros(len(lt), I32); qd = np.nonzero(lt == 4)[0]
    if len(qd):
        shift[qd] = ~original(np.stack([fw[ls[qd] + i] for i in range(4)], 1))
        start_at(me, shift)
    me.update()
    normals(me, lt, ls)
    return back


def normals(me, lt, ls):
    """Every corner gets the normal it had (q_nor). Blender stores a corner's normal against the direction it works out from the
    faces that meet there smoothly, and where those faces fold onto each other (specks of a tenth of a millimetre do) it has
    no direction to store against: such a corner is cut loose from its neighbours with sharp edges, and then it holds."""
    want = unit(get(me.attributes['q_nor'].data, 'vector', 3).astype(np.float64)); nl = len(want)
    le = get(me.loops, 'edge_index', 1, I32); prv = np.arange(nl) - 1; prv[ls] = ls + lt - 1
    for turn in range(24):
        me.normals_split_custom_set(want.tolist()); me.update()
        got = unit(get(me.corner_normals, 'vector', 3).astype(np.float64))
        off = (np.einsum('ij,ij->i', got, want) < math.cos(math.radians(.2))) & (np.linalg.norm(want, axis=1) > .5)
        if not off.any() or turn == 23: break
        a = me.attributes.get('sharp_edge') or me.attributes.new('sharp_edge', 'BOOLEAN', 'EDGE')
        sharp = get(a.data, 'value', 1, np.bool_); sharp[le[off]] = True; sharp[le[prv[off]]] = True
        a.data.foreach_set('value', sharp); me.update()


def verify(o, A, P, actions):
    """Every check of the header on the finished mesh; returns the numbers and the list of what failed (empty: all good)."""
    me = o.data; bad = []; R = {}
    def need(ok, what):
        if not ok: bad.append(what)
    co = get(me.vertices, 'co', 3) + F32(0); wid = get(me.attributes['q_wid'].data, 'value', 1, I32).astype(np.int64)
    nv = len(co)
    need(len(np.unique(wid)) == nv, 'two vertices are the same original vertex')
    need(np.array_equal(co, A.co[A.rep[wid]]), 'a vertex moved')
    need(np.array_equal(shapes(me) + F32(0), (A.keys + F32(0))[A.rep[wid]]), 'a shape key changed')
    pt = layers(me, 'POINT')
    need(set(pt) == set(A.point) and all(np.array_equal(pt[k], A.point[k][A.rep[wid]]) for k in A.point), 'a vertex attribute changed')
    if A.w is not None:
        w = weights(o); need(all(w[i] == A.w[A.rep[wid[i]]] for i in range(nv)), 'a bone weight changed')
        R['weighted'] = sum(1 for x in w if x)

    need(not me.validate(), 'Blender found the mesh inconsistent')
    ls, lt = get(me.polygons, 'loop_start', 1, I32).astype(np.int64), get(me.polygons, 'loop_total', 1, I32)
    lv = get(me.loops, 'vertex_index', 1, I32); fw = wid[lv]; n = A.n; nl = len(lv)
    other = int((lt > 4).sum()); need(other == 0, '%d faces with more than four corners' % other)

    # what Blender draws is the original, triangle for triangle, each once and facing the same way
    me.calc_loop_triangles()
    dl, dp = get(me.loop_triangles, 'loops', 3, I32).astype(np.int64), get(me.loop_triangles, 'polygon_index', 1, I32)
    to = np.nonzero(A.alive)[0]; ko, ro = canon(A.tw[to], n); kd, rd = canon(fw[dl], n) if len(dl) else (np.zeros(0, np.int64), np.zeros(0, np.int64))
    io, idr = np.argsort(ko, kind='stable'), np.argsort(kd, kind='stable')
    same = len(ko) == len(kd) and np.array_equal(ko[io], kd[idr])
    need(same, 'the triangles drawn are not the original ones: %d before, %d now' % (len(ko), len(kd)))

    # every original corner against the corner that now stands for it
    if same and len(ko):
        t, r1, d, r2 = to[io], ro[io], idr, rd[idr]
        fn = unit(get(me.corner_normals, 'vector', 3).astype(np.float64)); cl = layers(me, 'CORNER')
        need(set(cl) == set(A.corner), 'a UV map or colour layer went missing')
        ang, off, uvd = 0.0, 0, 0.0
        for cnr in range(3):
            L, l = dl[d, (r2 + cnr) % 3], 3 * t + (r1 + cnr) % 3
            real = (np.linalg.norm(A.nor[l], axis=1) > .5) & ~A.thin[t]
            dot = np.clip(np.einsum('ij,ij->i', fn[L], A.nor[l]), -1, 1)[real]
            if len(dot): ang = max(ang, float(np.degrees(np.arccos(dot.min())))); off += int((dot < math.cos(math.radians(.5))).sum())
            for k in A.corner:
                if k in cl: uvd = max(uvd, float(np.abs(cl[k][L] - A.corner[k][l]).max()))
        R['normalDeg'], R['normalOver'], R['uvDiff'] = round(ang, 4), off, uvd
        need(ang <= 1, 'a normal turned by %.3f degrees (%d corners over half a degree)' % (ang, off))
        need(uvd <= 1e-6, 'a UV or colour changed by %g' % uvd)
        need(np.array_equal(get(me.polygons, 'material_index', 1, I32)[dp[d]], A.mat[t]), 'a face changed material')

    # the open edges are the ones that were open: no hole was torn, none was closed
    def edges(x):
        u, cnt = np.unique(x, return_counts=True)
        return u[cnt == 1], u[cnt > 2]
    tw = A.tw[A.alive]; nxt = np.arange(nl) + 1; nxt[ls + lt - 1] = ls
    o1, m1 = edges(np.concatenate([pair(tw[:, i], tw[:, (i + 1) % 3], n) for i in range(3)]))
    o2, m2 = edges(pair(fw, fw[nxt], n))
    need(np.array_equal(o1, o2) and np.array_equal(m1, m2), 'the open edges changed: %d before, %d after' % (len(o1), len(o2)))
    R['openEdges'] = int(len(o2))

    # the skeleton still moves each vertex as before, and in no pose does Blender draw other triangles
    P2, changed = poses(o, actions, dl.astype(I32)) if moves(o) else at_rest(o, co)
    need(len(P) == len(P2), 'the poses could not be played again')
    moved = max((float(np.abs(X2 - X[A.rep[wid]]).max()) for (_, X), (_, X2) in zip(P, P2)), default=0.0) if nv else 0.0
    need(moved <= 1e-5, 'the skeleton moves a vertex %.4f mm differently' % (moved * 1000))
    need(not changed, 'other triangles are drawn in %d poses (%s ...)' % (len(changed), ', '.join(changed[:3])))
    reach = max((float(np.abs(X - P[0][1]).max()) for _, X in P[1:]), default=0.0)   # how far the poses took the mesh from rest
    if o.find_armature() and actions: need(reach > 1e-3, 'the animations did not move the mesh: nothing was tested')
    R['poseReachMm'] = round(reach * 1000, 1)
    qd = np.nonzero(lt == 4)[0]
    if len(qd):
        b = bend(P, A.rep[np.stack([fw[ls[qd] + i] for i in range(4)], 1)]); R['bendMm'] = round(float(b.max()) * 1000, 3)
        if FLAT > 0: need(b.max() <= FLAT * 1.001 + 1e-9, 'a quad is bent by %.3f mm' % (b.max() * 1000))
    R.update(poses=len(P), poseDiffMm=round(moved * 1000, 6), verts=nv, quads=int(len(qd)), tris=int((lt == 3).sum()), thin=int((A.thin & A.alive).sum()))
    return R, bad


def convert(o, actions=()):
    """One mesh object through the whole thing. Its mesh changes only if every check passes."""
    me = o.data; t0 = time.time()
    row = dict(object=o.name, mesh=me.name, trisBefore=len(me.polygons), vertsBefore=len(me.vertices))
    if not me.polygons: row.update(ok=True, note='no faces'); return row
    keep = me.copy()
    try:
        A = Original(o); P = (poses(o, actions) if moves(o) else at_rest(o, A.co))[0]
        if 'custom_normal' in me.attributes: me.attributes.remove(me.attributes['custom_normal'])   # A.nor holds what it said
        row.update(collapsed=int((~A.alive).sum()), sheets=int(A.again.sum()))
        row['back'] = quadify(o, A, P)
        R, bad = verify(o, A, P, actions)
        row.update(R)
    except Exception as e:                                             # noqa: anything at all, and the model stays as it was
        bad = ['%s: %s' % (type(e).__name__, e)]
    if bad:
        users = [x for x in bpy.data.objects if x.data is me]
        for x in users: x.data = keep
        bpy.data.meshes.remove(me); keep.name = row['mesh']
        row.update(ok=False, failed=bad, quads=0, tris=row['trisBefore'], verts=row['vertsBefore'])
    else:
        for k in ('q_wid', 'q_nor', 'q_keep'): me.attributes.remove(me.attributes[k])
        bpy.data.meshes.remove(keep); row['ok'] = True
    row['sec'] = round(time.time() - t0, 1)
    return row


def convert_all(objs, actions=()):
    rows, seen = [], set()
    for o in objs:
        if o.type != 'MESH' or o.data.name in seen: continue
        seen.add(o.data.name)
        big = max((x for x in bpy.data.objects if x.data is o.data), key=lambda x: max(abs(s) for s in x.matrix_world.to_scale()))
        rows.append(convert(big, actions))
    return rows


def total(rows):
    t = dict(objects=len(rows), failed=[r['object'] for r in rows if not r['ok']])
    for k in ('trisBefore', 'vertsBefore', 'quads', 'tris', 'verts', 'collapsed', 'thin', 'back', 'openEdges', 'poses', 'normalOver'):
        t[k] = sum(r.get(k, 0) for r in rows)
    for k in ('bendMm', 'normalDeg', 'uvDiff', 'poseDiffMm', 'poseReachMm'): t[k] = max((r.get(k, 0) for r in rows), default=0)
    t['share'] = round(2 * t['quads'] / max(1, t['trisBefore'] - t['collapsed']), 4)
    return t


def say(name, t):
    print('QUAD %-42s %8d tris -> %7d quads + %7d tris  %5.1f%%  verts %7d -> %7d  bend %.3f mm  normal %.3f deg  %s' % (
        name, t['trisBefore'], t['quads'], t['tris'], 100 * t['share'], t['vertsBefore'], t['verts'], t['bendMm'], t['normalDeg'],
        'FAILED ' + ', '.join(t['failed']) if t['failed'] else 'ok'), flush=True)


# ---------- the file ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
VL = bpy.context.view_layer
report = dict(flatMm=FLAT * 1000 or None, faceDeg=math.degrees(FACE), shapeDeg=math.degrees(SHAPE), models={}, characters={}, room={})


def bring(name, path, parent=None):
    """A glb into a collection of its own; returns the collection and the animations that came with it."""
    col = bpy.data.collections.new(name); (parent or S.collection).children.link(col)
    def find(lc):
        if lc.collection == col: return lc
        for ch in lc.children:
            r = find(ch)
            if r: return r
    VL.active_layer_collection = find(VL.layer_collection)
    before = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=path)
    VL.active_layer_collection = VL.layer_collection
    return col, [a for a in bpy.data.actions if a not in before]


def group(name):
    c = bpy.data.collections.new(name); S.collection.children.link(c); return c


want = lambda k: not ONLY or k in ONLY
T0 = time.time()

# the room
if want('room'):
    room, _ = bring('Room', os.path.join(DIR, st.get('shell', 'shell.glb')))
    hide, move = set(st.get('shellHide', [])), st.get('shellMove', {})
    for o in list(room.all_objects):
        if o.name in hide: bpy.data.objects.remove(o, do_unlink=True)
        elif o.name in move:
            dx, dz, *dy = move[o.name]
            o.location.x += dx; o.location.y -= dz  # plan z is Blender -y
            if dy: o.location.z += dy[0]
    rows = convert_all(list(room.all_objects)); report['room'] = dict(total=total(rows), objects=rows); say('room', report['room']['total'])

# the furniture: each model once, then every copy of it where stream.json puts it, sharing the one mesh
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # glTF (y up) to Blender (z up)
lib = {}
models = group('Models')
for key, info in st['models'].items():
    if not want(key): continue
    col, _ = bring(key, os.path.join(DIR, info['files'][0]), models)
    if info.get('hide'):
        rx = re.compile(info['hide'])
        for o in col.all_objects:
            if rx.search(o.name): o.hide_render = o.hide_viewport = True
    rows = convert_all(list(col.all_objects)); report['models'][key] = dict(total=total(rows), objects=rows); say(key, report['models'][key]['total'])
    lib[key] = col

if '--parts' not in ARGS and lib:
    office = group('Office'); count = {}
    for r in st['instances']:
        if r['m'] not in lib: continue
        t = r['t']; Mg = Matrix([[t[c * 4 + k] for c in range(4)] for k in range(4)]); M = C @ Mg @ C.inverted()
        count[r['m']] = count.get(r['m'], 0) + 1
        col = bpy.data.collections.new('%s %d' % (r['m'], count[r['m']])); office.children.link(col)
        twin = {}
        for o in lib[r['m']].all_objects:
            twin[o] = o.copy(); col.objects.link(twin[o])
        for o, c in twin.items():
            if o.parent in twin: c.parent = twin[o.parent]; c.matrix_parent_inverse = o.matrix_parent_inverse.copy()
            else: c.matrix_world = M @ o.matrix_world
    for col in lib.values():
        for o in list(col.all_objects): bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.collections.remove(col)
    bpy.data.collections.remove(models)
    print('placed', sum(count.values()), 'copies of', len(count), 'models')

# the people: each body scene.json names, with its skeleton and every animation (not with --no-people)
people = group('Characters') if '--no-people' not in ARGS else None
cast = os.path.join(SCENE, 'scene.json')
bodies = sorted(set((json.load(open(cast)).get('characters') or {}).values())) if os.path.exists(cast) else []
for i, f in enumerate(bodies if people else ()):
    if not want(f) or not os.path.exists(os.path.join(SCENE, f)): continue
    col, acts = bring(os.path.splitext(f)[0], os.path.join(SCENE, f), people)
    rows = convert_all(list(col.all_objects), acts)
    report['characters'][f] = dict(total=total(rows), objects=rows, animations=sorted(a.name for a in acts)); say(f, report['characters'][f]['total'])
    for o in col.all_objects:
        if o.parent is None: o.location.x += 5 + 1.2 * i; o.location.y -= 1.5      # side by side on the open floor east of the desks

# light and a camera, as the office was lit for its baked floor and walls
if '--parts' not in ARGS:
    w = bpy.data.worlds.new('Sky'); S.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.95, .95, .96, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.2
    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN')); sun.data.energy = 3.2; sun.data.angle = .2
    sun.rotation_euler = (math.radians(50), 0, math.radians(-35)); S.collection.objects.link(sun)
    cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera')); cam.data.type = 'ORTHO'; cam.data.ortho_scale = 27
    cam.rotation_euler = (math.radians(50), 0, math.radians(40)); S.collection.objects.link(cam); S.camera = cam
    VL.update(); cam.location = cam.matrix_world.to_quaternion() @ Matrix.Translation((0, 0, 60)).to_translation()
    S.render.engine = 'CYCLES'; S.view_settings.view_transform = 'AgX'

everything = [r for part in (report['models'], report['characters']) for m in part.values() for r in m['objects']] + report['room'].get('objects', [])
report['total'] = total(everything); report['sec'] = round(time.time() - T0)
say('ALL', report['total'])
json.dump(report, open(REPORT, 'w'), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(OUT), compress=True)
print('saved', OUT, round(os.path.getsize(OUT) / 1e6, 1), 'MB;', 'report', REPORT)
