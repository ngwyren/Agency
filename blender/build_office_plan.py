"""Văn phòng DMC theo mặt bằng mới (phòng Giám đốc, phòng họp kính, 2 dãy bàn đôi, quầy duyệt, pantry, khu chờ).
Dùng nội thất thật: blender/assets/Assets.blend + mô hình miễn phí từ BlenderKit (thư mục KIT, file .glb).
Chạy:  blender -b -P build_office_plan.py [-- --render] [--glb đường/dẫn/office.glb]
Toạ độ ghi theo mặt bằng: x sang phải, z về phía trước (tường sau ở z = -8). Trong Blender y = -z.
Hướng nhìn: 'back' (về tường sau), 'front', 'left', 'right'.
"""
import bpy, re, math, os, sys, glob, random
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
LIB = os.path.join(HERE, 'assets', 'Assets.blend')
PLANTS = os.path.join(HERE, 'assets', 'plants')
KIT = os.environ.get('DMC_KIT', os.path.join(HERE, 'assets', 'kit'))
GLB = ARGS[ARGS.index('--glb') + 1] if '--glb' in ARGS else os.path.join(HERE, 'office.glb')
rnd = random.Random(7)
BUDGET = float(os.environ.get('DMC_BUDGET', 1.))   # share of each model's own face budget kept for the real-time app (1 = render quality)
# --stream DIR: every model at its original detail in its own file (DIR/models/<id>.glb), the room shell in --glb, and
# DIR/layout.json saying where each copy stands. tools/stream_lods.mjs then makes the levels of detail the app streams.
STREAM = ARGS[ARGS.index('--stream') + 1] if '--stream' in ARGS else None
KEEP_MAPS = True  # keep normal and roughness maps too: the WebGPU engine shades with them

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
FACE = {'back': 0., 'front': math.pi, 'left': math.pi / 2, 'right': -math.pi / 2}   # rotation that turns +Y to that side
P = lambda x, z, h=0.: Vector((x, -z, h))

# ---------- materials ----------
def lin(c): return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
_m = {}
def mat(name, hexc, rough=.6, metal=0., alpha=1.):
    if name in _m: return _m[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    rgb = [lin(int(hexc.lstrip('#')[i:i + 2], 16) / 255) for i in (0, 2, 4)]
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        try: m.surface_render_method = 'BLENDED'
        except Exception: m.blend_method = 'BLEND'
    m.diffuse_color = (*rgb, alpha); _m[name] = m; return m
FLOOR = mat('floor', '#e7e4de', .8)
WALL = mat('wall', '#f6f5f2', .9)
TRIM = mat('trim', '#93a6b8', .28, .75)          # satin blue-grey aluminium
GLASS = mat('glass', '#d9ecef', .05, alpha=.14)
FLUTE = mat('fluted_glass', '#bfdde3', .18, .1, alpha=.42)   # ribbed frosted glass with a blue-green tint
WIN = mat('window', '#cfe4ee', .05, alpha=.25)
POT = mat('pot', '#f1f0ec', .4)

def cube(name, size, loc, m, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc); o = bpy.context.object
    o.name = name; o.scale = size; bpy.ops.object.transform_apply(scale=True); o.data.materials.append(m)
    return o

# ---------- asset library: each model is loaded once, simplified, then placed as instances ----------
HOLD = bpy.data.collections.new('LIBRARY'); S.collection.children.link(HOLD)
def _hide_lib(v=True): bpy.context.view_layer.layer_collection.children['LIBRARY'].exclude = v
_lib = {}
LEAVE_OUT = {   # parts of a library model left out (with whatever hangs from them)
    'Modern White Conference Room Set': r'^(HME|tv75|Rally Bar)',      # its chairs become the office's shared Embody chairs; no TV floating mid-room
    'Mac Studio computer set': r'^(desk|wire_1|grid|ethernet|hdmi|jack|usb|pwer|tranche|onoff)',   # the backdrop box, a cable hanging into the desk, tiny ports
}
def _objs(c): return [o for o in c.all_objects if o.type == 'MESH' and not o.hide_render]
def _realize(c):
    """Every modifier applied as the model's author sees it in the viewport: bevels, solidify, mirror, arrays, subdivision,
    smoothing by angle. The exporter would otherwise drop them (paper-thin boards, half-mirrored parts, faceted shading)."""
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
    for o in _objs(c):
        if not o.modifiers: continue
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        o.modifiers.clear(); o.data = me
def _simplify(c, max_faces, tex):
    _realize(c)
    max_faces = max(60, int(max_faces * BUDGET))
    bpy.context.view_layer.update()
    objs = _objs(c)
    total = sum(len(o.data.polygons) for o in objs)
    ratio = 1. if STREAM else min(1., max_faces / max(1, total))   # streamed: the original mesh, the app picks the level of detail
    done = set()
    for o in objs:
        n = len(o.data.polygons)
        if ratio >= .98 or n < 48 or o.data in done: continue
        if o.data.users > 1: o.data = o.data.copy()
        bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = o; o.select_set(True)
        md = o.modifiers.new('dec', 'DECIMATE'); md.ratio = max(.015, ratio)
        bpy.ops.object.modifier_apply(modifier=md.name); done.add(o.data)
    for o in objs:
        for s in o.material_slots:
            if not (s.material and s.material.node_tree): continue
            for nd in list(s.material.node_tree.nodes):
                im = nd.image if nd.type == 'TEX_IMAGE' else None
                if im and im.source == 'FILE' and not im.packed_file and not os.path.exists(bpy.path.abspath(im.filepath)):
                    s.material.node_tree.nodes.remove(nd); continue
                if im and not KEEP_MAPS and not any(l.to_socket.name == 'Base Color' or l.to_node.type in ('MIX', 'MIX_RGB', 'HUE_SAT', 'BRIGHTCONTRAST', 'GAMMA', 'CURVE_RGB') for l in nd.outputs['Color'].links):
                    s.material.node_tree.nodes.remove(nd); continue
                base = im and any(l.to_socket.name == 'Base Color' or l.to_node.type in ('MIX', 'MIX_RGB', 'HUE_SAT', 'BRIGHTCONTRAST', 'GAMMA', 'CURVE_RGB') for l in nd.outputs['Color'].links)
                cap = tex if base else tex // 2              # detail maps read fine at half size
                if im and im.size[0] and max(im.size) > cap and not im.get('done') and not STREAM:   # streamed: original pictures
                    f = cap / max(im.size); im.scale(max(1, int(im.size[0] * f)), max(1, int(im.size[1] * f))); im['done'] = 1
# ---------- materials glTF can carry: a Principled BSDF fed straight by pictures ----------
# Many models colour their pictures with node chains (hue shift, curves, colour ramps) or cut leaves out with a Mix Shader
# and a Transparent BSDF. glTF cannot carry those, so the exporter drops them (white leaves, square leaf cards, grey wood).
# _flatten works the chain out on the pixels once and wires a single picture (colour + alpha) into the Principled BSDF.
import numpy as np
class _Bail(Exception): pass
def _lin(a): return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)
def _srgb(a): a = np.clip(a, 0, 1); return np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055)
def _up(s):
    """The socket feeding input s, through reroutes; None if unlinked."""
    while s.is_linked:
        l = s.links[0]
        if not l.is_valid or l.is_muted: return None
        f = l.from_socket
        if f.node.type != 'REROUTE': return f
        s = f.node.inputs[0]
    return None
def _plain(s):
    """True when the exporter can carry what feeds s: nothing, a picture, or one channel of a picture."""
    f = _up(s)
    if f is not None and f.node.type in ('SEPARATE_COLOR', 'SEPRGB'): f = _up(f.node.inputs[0])
    return f is None or (f.node.type == 'TEX_IMAGE' and f.node.image is not None)
def _sock(n, *names):
    for s in n.inputs:
        if s.enabled and (s.name in names or s.identifier in names): return s
    raise _Bail('no socket ' + names[0] + ' on ' + n.type)
def _vkey(nd):
    """Which UV placement a picture uses: None for the mesh's own UVs."""
    v = _up(nd.inputs['Vector'])
    return None if v is None or v.node.type in ('TEX_COORD', 'UVMAP') else v.node.name
def _first_image(s, seen=None):
    seen = seen if seen is not None else set(); f = _up(s)
    if f is None or f.node.name in seen: return None
    seen.add(f.node.name)
    if f.node.type == 'TEX_IMAGE' and f.node.image is not None and f.node.image.size[0]: return f.node
    for i in f.node.inputs:
        n = _first_image(i, seen)
        if n is not None: return n
    return None
class _Flat:
    def __init__(s, shape, vec): s.shape, s.vec, s.px, s.proc = shape, vec, {}, False
    def pixels(s, nd):
        im = nd.image
        if _vkey(nd) != s.vec: raise _Bail('pictures use different UV mappings')
        if im.name not in s.px:
            w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(h, w, 4)
            if not im.is_float and 'srgb' in im.colorspace_settings.name.lower(): a[..., :3] = _lin(a[..., :3])
            H, W = s.shape
            if (h, w) != (H, W): a = a[(np.arange(H) * h // H)[:, None], (np.arange(W) * w // W)[None, :]]
            s.px[im.name] = a
        return s.px[im.name]
    def const(s, sock, ch):
        v = sock.default_value
        v = np.array(list(v)[:3] if hasattr(v, '__len__') else [v], np.float32).reshape(1, 1, -1)
        return s.cast(v, ch)
    @staticmethod
    def cast(v, ch):
        if v.shape[-1] == ch: return v
        if ch == 1: return (v[..., :3] * np.array([.2126, .7152, .0722], np.float32)).sum(-1, keepdims=True)
        return np.repeat(v[..., :1], ch, -1)
    def inp(s, sock, ch):
        f = _up(sock)
        return s.const(sock, ch) if f is None else s.cast(s.out(f), ch)
    def out(s, f):
        n, t = f.node, f.node.type
        I = lambda k, ch: s.inp(_sock(n, *((k, 'Factor') if k == 'Fac' else (k,))), ch)
        if t == 'TEX_IMAGE':
            p = s.pixels(n); return p[..., 3:4] if f.name == 'Alpha' else p[..., :3]
        if t == 'RGB': return np.array(list(f.default_value)[:3], np.float32).reshape(1, 1, 3)
        if t == 'VALUE': return np.array([f.default_value], np.float32).reshape(1, 1, 1)
        if t == 'HUE_SAT':
            c = I('Color', 3); fac = I('Fac', 1)
            r, g, b = c[..., 0], c[..., 1], c[..., 2]; mx = c.max(-1); mn = c.min(-1); d = mx - mn; dz = np.where(d > 0, d, 1)
            h = np.where(d == 0, 0, np.where(mx == r, ((g - b) / dz) % 6, np.where(mx == g, (b - r) / dz + 2, (r - g) / dz + 4))) / 6
            sat = np.where(mx > 0, d / np.where(mx > 0, mx, 1), 0)
            h = (h + I('Hue', 1)[..., 0] + .5) % 1; sat = np.clip(sat * I('Saturation', 1)[..., 0], 0, 1); v = mx * I('Value', 1)[..., 0]
            i = np.floor(h * 6).astype(np.int32) % 6; fr = h * 6 - np.floor(h * 6)
            p, q, u = v * (1 - sat), v * (1 - fr * sat), v * (1 - (1 - fr) * sat)
            rgb = np.stack([np.choose(i, [v, q, p, p, u, v]), np.choose(i, [u, v, v, q, p, p]), np.choose(i, [p, p, u, v, v, q])], -1)
            return c + (rgb - c) * fac
        if t == 'CURVE_RGB':
            c = I('Color', 3); fac = I('Fac', 1); m = n.mapping; m.initialize(); xs = np.linspace(0, 1, 512)
            lut = [np.array([m.evaluate(m.curves[k], x) for x in xs], np.float32) for k in range(4)]
            o = np.stack([np.interp(np.interp(c[..., k], xs, lut[3]), xs, lut[k]) for k in range(3)], -1)
            return c + (o - c) * fac
        if t == 'VALTORGB':
            x = np.clip(I('Fac', 1)[..., 0], 0, 1); xs = np.linspace(0, 1, 512)
            lut = np.array([list(n.color_ramp.evaluate(v)) for v in xs], np.float32)
            return np.interp(x, xs, lut[:, 3])[..., None] if f.name == 'Alpha' else np.stack([np.interp(x, xs, lut[:, k]) for k in range(3)], -1)
        if t == 'BRIGHTCONTRAST':
            ct = I('Contrast', 1); return np.maximum((1 + ct) * I('Color', 3) + I('Bright', 1) - ct * .5, 0)
        if t == 'GAMMA': c = I('Color', 3); return np.where(c > 0, np.power(np.maximum(c, 1e-8), I('Gamma', 1)), c)
        if t == 'INVERT': c = I('Color', 3); return c + (1 - 2 * c) * I('Fac', 1)
        if t in ('MIX', 'MIX_RGB'):
            if t == 'MIX' and n.data_type not in ('RGBA', 'FLOAT'): raise _Bail('vector mix')
            ch = 1 if t == 'MIX' and n.data_type == 'FLOAT' else 3
            if t == 'MIX':
                pick = lambda nm: next(x for x in n.inputs if x.enabled and x.name == nm and x.type == ('VALUE' if ch == 1 else 'RGBA'))
                fs, sa, sb = n.inputs[0], pick('A'), pick('B')
            else: fs, sa, sb = n.inputs[0], n.inputs[1], n.inputs[2]
            fac = s.inp(fs, 1); a = s.inp(sa, ch); b = s.inp(sb, ch)
            if getattr(n, 'clamp_factor', True) or t == 'MIX_RGB': fac = np.clip(fac, 0, 1)
            bt = 'MIX' if ch == 1 else n.blend_type
            o = {'MULTIPLY': lambda: a * (1 - fac + fac * b), 'ADD': lambda: a + fac * b, 'SUBTRACT': lambda: a - fac * b,
                 'SCREEN': lambda: 1 - (1 - fac + fac * (1 - b)) * (1 - a), 'DARKEN': lambda: a + (np.minimum(a, b) - a) * fac,
                 'LIGHTEN': lambda: a + (np.maximum(a, b) - a) * fac,
                 'OVERLAY': lambda: np.where(a < .5, a * (1 - fac + 2 * fac * b), 1 - (1 - fac + 2 * fac * (1 - b)) * (1 - a))}.get(bt, lambda: a + (b - a) * fac)()
            return np.clip(o, 0, 1) if getattr(n, 'clamp_result', False) or getattr(n, 'use_clamp', False) else o
        if t == 'MATH':
            a = s.inp(n.inputs[0], 1); b = s.inp(n.inputs[1], 1); op = n.operation
            ops = {'ADD': lambda: a + b, 'SUBTRACT': lambda: a - b, 'MULTIPLY': lambda: a * b, 'DIVIDE': lambda: a / np.where(b == 0, 1, b),
                   'POWER': lambda: np.power(np.maximum(a, 0), b), 'MINIMUM': lambda: np.minimum(a, b), 'MAXIMUM': lambda: np.maximum(a, b),
                   'LESS_THAN': lambda: (a < b).astype(np.float32), 'GREATER_THAN': lambda: (a > b).astype(np.float32),
                   'ROUND': lambda: np.floor(a + .5), 'ABSOLUTE': lambda: np.abs(a)}
            if op not in ops: raise _Bail('math ' + op)
            o = ops[op](); return np.clip(o, 0, 1) if n.use_clamp else o
        if t in ('SEPARATE_COLOR', 'SEPRGB'):
            c = s.inp(n.inputs[0], 3); return c[..., {'Red': 0, 'R': 0, 'Green': 1, 'G': 1, 'Blue': 2, 'B': 2}.get(f.name, 0)][..., None]
        s.proc = True                                              # procedural pattern (noise, position...): its middle value
        return np.full((1, 1, 3 if f.type == 'RGBA' else 1), .5, np.float32)
def _flatten(m):
    nt = m.node_tree if m else None
    if not nt or m.get('flat'): return
    m['flat'] = 1
    outs = [n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL']
    out = next((n for n in outs if n.is_active_output), outs[0] if outs else None)
    top = _up(out.inputs['Surface']) if out else None
    if top is None: return
    pr, cut, todo, seen = None, None, [top.node], set()
    while todo:
        n = todo.pop(0)
        if n.name in seen: continue
        seen.add(n.name)
        if n.type == 'BSDF_PRINCIPLED' and pr is None: pr = n
        if n.type == 'MIX_SHADER' and cut is None:
            for k, inv in ((1, False), (2, True)):
                f = _up(n.inputs[k])
                if f is not None and f.node.type == 'BSDF_TRANSPARENT' and n.inputs[0].is_linked: cut = (n.inputs[0], inv)
        for i in n.inputs:
            f = _up(i)
            if f is not None and f.type == 'SHADER': todo.append(f.node)
    if pr is None: return
    if top.node is not pr: nt.links.new(pr.outputs['BSDF'], out.inputs['Surface'])
    base, alpha = pr.inputs['Base Color'], pr.inputs['Alpha']
    if cut is not None and alpha.is_linked: cut = None
    if cut is not None and not cut[1] and _up(cut[0]) is not None and _plain(cut[0]):
        nt.links.new(_up(cut[0]), alpha); cut = None               # cut-out straight from a picture: the exporter packs it as alpha
    loose = [k for k in ('Roughness', 'Metallic') if not _plain(pr.inputs[k])]
    need_pic = not _plain(base) or not _plain(alpha) or cut is not None
    if not need_pic and not loose: return
    src = _first_image(base) or (_first_image(cut[0]) if cut else _first_image(alpha))
    shape = tuple(reversed(src.image.size[:])) if src is not None else (1, 1)
    vec = _up(src.inputs['Vector']) if src is not None else None
    F = _Flat(shape, _vkey(src) if src is not None else None)
    try:
        col = F.inp(base, 3)
        a = F.inp(cut[0], 1) if cut else (F.inp(alpha, 1) if alpha.is_linked else None)
        if cut and cut[1]: a = 1 - a
        rest = {k: float(F.inp(pr.inputs[k], 1).mean()) for k in loose}
    except _Bail as e:
        print('flatten skipped', m.name, e); return
    for k, v in rest.items():
        for l in list(pr.inputs[k].links): nt.links.remove(l)
        pr.inputs[k].default_value = v
    if not need_pic: return
    col = np.broadcast_to(col, shape + (3,))
    if a is not None and float(a.min()) > .995: a = None           # nothing to cut out
    if col.shape[:2] == (1, 1) or src is None:                     # no picture behind it: one colour
        for l in list(base.links): nt.links.remove(l)
        base.default_value = (*[float(v) for v in col.reshape(-1, 3).mean(0)], 1.)
        return
    h, w = shape
    im = bpy.data.images.new('FLAT_' + m.name, w, h, alpha=a is not None)
    px = np.ones((h, w, 4), np.float32); px[..., :3] = _srgb(col)
    if a is not None: px[..., 3] = np.clip(np.broadcast_to(a, shape + (1,))[..., 0], 0, 1)
    im.pixels.foreach_set(px.ravel()); im.pack()
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = im; tn.interpolation = src.interpolation; tn.extension = src.extension
    if vec is not None: nt.links.new(vec, tn.inputs['Vector'])
    nt.links.new(tn.outputs['Color'], base)
    if a is not None:
        nt.links.new(tn.outputs['Alpha'], alpha)
        try: m.surface_render_method = 'DITHERED'
        except Exception: pass
    print('flattened', m.name, (w, h), 'alpha' if a is not None else '', 'procedural parts' if F.proc else '')

def lib(key, max_faces=20000, tex=1024):
    if key in _lib: return _lib[key]
    if key.startswith('kit:'):
        c = bpy.data.collections.new(key); HOLD.children.link(c)
        lc = bpy.context.view_layer.layer_collection.children['LIBRARY'].children[key]
        blend = os.path.join(KIT, key[4:] + '.blend')
        if os.path.exists(blend) and not os.environ.get('DMC_KIT_GLB'):
            # the BlenderKit original (2K): full mesh, all PBR maps
            with bpy.data.libraries.load(blend, link=False) as (src, dst): dst.objects = list(src.objects)
            for o in dst.objects:
                if o is None or o.type not in ('MESH', 'EMPTY'): continue
                c.objects.link(o)
            for o in list(c.objects):
                if o.parent and o.parent.name not in c.objects: o.parent = None
        else:
            bpy.context.view_layer.active_layer_collection = lc
            bpy.ops.import_scene.gltf(filepath=os.path.join(KIT, key[4:] + '.glb'))
        bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection
    elif key.startswith('plant:'):
        path = os.path.join(PLANTS, key[6:] + '.blend')
        with bpy.data.libraries.load(path, link=False) as (src, dst): dst.collections = src.collections[:1]
        c = dst.collections[0]; HOLD.children.link(c)
        for o in c.all_objects:
            for s in o.material_slots:
                # the pot itself, as a whole word ('Pothos' is the leaves of the potted plant, not its pot)
                if s.material and re.search(r'(^|[^a-z])(pot|vase|concrete|clay|ceramic)([^a-z]|$)', s.material.name.lower()): s.material = POT
    else:
        name, _, only = key.partition('::')                   # 'Paper piles::Pile_5' keeps only the meshes named Pile_5...
        with bpy.data.libraries.load(LIB, link=False) as (src, dst): dst.collections = [name]
        c = dst.collections[0]; HOLD.children.link(c)
        cut = re.compile(LEAVE_OUT.get(name, r'(?!)'))
        gone = {o for o in c.all_objects if cut.match(o.name)}
        for o in list(gone): gone |= set(o.children_recursive)
        if only:
            keep = set()
            for o in c.all_objects:
                if o.name.startswith(only):
                    while o is not None: keep.add(o); o = o.parent       # with its parents, so it stays where it was
            gone |= {o for o in c.all_objects if o not in keep}
        for o in gone: bpy.data.objects.remove(o)
    _simplify(c, max_faces, tex)
    for m in {s.material for o in _objs(c) for s in o.material_slots if s.material}: _flatten(m)
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(v) for o in _objs(c) for v in o.bound_box]
    lo = Vector([min(q[i] for q in pts) for i in range(3)]); hi = Vector([max(q[i] for q in pts) for i in range(3)])
    c.instance_offset = ((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z)
    _lib[key] = (c, hi - lo); print('asset', key, tuple(round(v, 2) for v in hi - lo))
    return _lib[key]
def put(key, x, z, face='back', h=0., s=1., turn=0., name=None, **kw):
    """Place a model with its bottom centre at plan point (x, z). face: side its front looks at (models face -Y)."""
    c, _ = lib(key, **kw)
    e = bpy.data.objects.new(name or key, None); e.instance_type = 'COLLECTION'; e.instance_collection = c; e['dmc_key'] = key
    e.location = P(x, z, h); e.rotation_euler[2] = (FACE[face] if isinstance(face, str) else face) + math.pi + turn
    e.scale = (s, s, s); S.collection.objects.link(e); return e
def face_to(x, z, tx, tz):
    """The `face` angle that turns a model standing at (x, z) to look at (tx, tz)."""
    return math.atan2(-(tx - x), -(tz - z))
def marker(name, x, z, face='back', h=.45):
    e = bpy.data.objects.new(name, None); e.empty_display_type = 'ARROWS'; e.location = P(x, z, h)
    e.rotation_euler[2] = FACE[face] if isinstance(face, str) else face; S.collection.objects.link(e); return e

# ---------- shell: floor, two walls with windows, glass partitions ----------
X0, X1, Z0, Z1, WH = -11., 11., -8., 8., 3.
cube('Floor', (X1 - X0 + .4, Z1 - Z0 + .4, .2), P(0, 0, -.1), FLOOR)
def wall_with_windows(axis, at, a0, a1, win):
    """Solid wall along x (axis='x', at = z) or along z (axis='z', at = x), with window bands [(s0, s1)]."""
    t = .25
    def seg(s0, s1, y0, y1, m, thick):
        c = (s0 + s1) / 2; L = s1 - s0
        if axis == 'x': return cube('Wall', (L, thick, y1 - y0), P(c, at - t / 2 if m is WALL else at - t / 2, (y0 + y1) / 2), m)
        return cube('Wall', (thick, L, y1 - y0), P(at - t / 2 if m is WALL else at - t / 2, c, (y0 + y1) / 2), m)
    s = a0
    for w0, w1 in win:
        seg(s, w0, 0, WH, WALL, t); seg(w0, w1, 0, .9, WALL, t); seg(w0, w1, 2.5, WH, WALL, t)
        seg(w0, w1, .9, 2.5, WIN, .03)
        k = int(round((w1 - w0) / 1.2))
        for i in range(k + 1):
            m = w0 + (w1 - w0) * i / k; seg(m - .025, m + .025, .9, 2.5, TRIM, .08)
        seg(w0, w1, .88, .92, TRIM, .1); seg(w0, w1, 2.48, 2.52, TRIM, .1)
        s = w1
    seg(s, a1, 0, WH, WALL, t)
wall_with_windows('x', Z0, X0 - .25, X1, [(-9.6, -6.4), (-3.6, 1.2), (3.6, 10.2)])     # back wall
wall_with_windows('z', X0, Z0, Z1, [(-0.4, 3.2)])                                    # left wall (z runs front-ward; P flips it)
import bmesh
def flutes(x0, z0, x1, z1, y0, y1, pitch=.045):
    """Vertical glass ribs (one mesh) on both faces of a partition, like fluted glass."""
    L = math.hypot(x1 - x0, z1 - z0); ux, uz = (x1 - x0) / L, (z1 - z0) / L; nx, nz = -uz, ux
    bm = bmesh.new(); n = int(L / pitch)
    for i in range(n):
        t = (i + .5) * L / n; cx, cz = x0 + ux * t, z0 + uz * t
        for side in (-1, 1):
            ox, oz = cx + nx * side * .018, cz + nz * side * .018
            pts = []
            for k in range(5):                               # half-round rib from 5 points
                a = math.pi * k / 4; w = math.cos(a) * pitch * .5; d = math.sin(a) * .012
                pts.append((ox + ux * w + nx * side * d, oz + uz * w + nz * side * d))
            vs = [[bm.verts.new(P(px, pz, y)) for px, pz in pts] for y in (y0, y1)]
            for k in range(4): bm.faces.new((vs[0][k], vs[0][k + 1], vs[1][k + 1], vs[1][k]))
    me = bpy.data.meshes.new('Flutes'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new('Flutes', me); me.materials.append(FLUTE); S.collection.objects.link(o)
def glass_wall(x0, z0, x1, z1, door=None):
    """Floor-to-ceiling glass with thin black mullions every ~1.2 m; door = (from, to) along the wall left open."""
    L = math.hypot(x1 - x0, z1 - z0); ux, uz = (x1 - x0) / L, (z1 - z0) / L
    parts = [(0, L)] if not door else [(0, door[0]), (door[1], L)]
    for a, b in parts:
        if b - a < .05: continue
        cx, cz = x0 + ux * (a + b) / 2, z0 + uz * (a + b) / 2
        size = (b - a, .02, 2.6) if abs(ux) > .5 else (.02, b - a, 2.6)
        cube('Glass', size, P(cx, cz, 1.3), GLASS)
        flutes(x0 + ux * a, z0 + uz * a, x0 + ux * b, z0 + uz * b, 0.05, 2.1)
        n = max(1, int(round((b - a) / 1.2)))
        for i in range(n + 1):
            t = a + (b - a) * i / n; px, pz = x0 + ux * t, z0 + uz * t
            cube('Mullion', (.05, .05, 2.6), P(px, pz, 1.3), TRIM)
        bs = (b - a, .06, .06) if abs(ux) > .5 else (.06, b - a, .06)
        cube('Rail', bs, P(cx, cz, 2.6), TRIM); cube('Rail', bs, P(cx, cz, .03), TRIM)
    if door:
        for t in door:
            cube('Mullion', (.06, .06, 2.6), P(x0 + ux * t, z0 + uz * t, 1.3), TRIM)
        dx0, dz0 = x0 + ux * door[0], z0 + uz * door[0]; dx1, dz1 = x0 + ux * door[1], z0 + uz * door[1]
        bs = (door[1] - door[0], .06, .06) if abs(ux) > .5 else (.06, door[1] - door[0], .06)
        cube('Rail', bs, P((dx0 + dx1) / 2, (dz0 + dz1) / 2, 2.6), TRIM)

# ---------- Michael's office (back left) ----------
glass_wall(-11, -2.5, -5.5, -2.5, door=(4.5, 5.4))
glass_wall(-5.5, -8, -5.5, -2.5)
put('kit:rug3', -8.4, -5.3, 'front', s=1.4, max_faces=10)
# L-shaped desk: its 2.8 m top runs across the room towards the visitors, the lower wing goes back on Michael's left
put('Executive office desk', -8.4, -5.56, 'left', max_faces=3000, name='DESK_Daniel')     # top: x -9.8..-7.0, z -5.41..-4.51, 0.78 m
put('Executive Chair', -8.3, -5.78, 'front', max_faces=14000)                              # 0.37 m off the desk's edge, like the team's
marker('SEAT_Daniel', -8.3, -5.78, 'front')
put('Mac Studio computer set', -8.3, -4.8, 'back', h=.78, max_faces=15000, tex=512)        # display and Mac Studio at the back (keyboard: below)
put('Paper piles::Pile_5', -7.45, -4.95, 'back', h=.78, turn=.25, max_faces=2500, tex=512)
put('IPhone 17 Pro and MacBook M4 Pro Set::iphone', -8.95, -5.2, 'back', h=.78, turn=-.3, max_faces=1500, tex=256)
put('E700 Wireless Bluetooth Headphones', -9.5, -6.1, 'right', h=.68, max_faces=3000, tex=256)   # on the lower wing
for x in (-9.25, -7.55): put('Esra Lounge Chair', x, -3.55, 'back', max_faces=12000)
put('kit:billy', -10.75, -6.6, 'right'); put('kit:billy', -10.75, -5.8, 'right')
put('plant:monstera', -10.4, -7.45, s=1.0)

# ---------- meeting room (back centre) ----------
glass_wall(-4.5, -8, -4.5, -3.5)
glass_wall(-4.5, -3.5, 2.5, -3.5, door=(5.8, 6.8))
glass_wall(2.5, -8, 2.5, -3.5)
put('kit:rug2', -1.0, -5.75, 'back', turn=math.pi / 2, s=1.5, max_faces=10)
# 12-place table with its own laptop, notepads, cups, mics and phone; its long side runs along the room
put('Modern White Conference Room Set', -1.0, -5.75, 'right', max_faces=25000, tex=512)
# ---------- computers: the Apple models face -Y like the rest, so their screen looks the way `put` turns them ----------
OPP = {'back': 'front', 'front': 'back', 'left': 'right', 'right': 'left'}
TOWARD = {'front': (0, 1), 'back': (0, -1), 'left': (-1, 0), 'right': (1, 0)}     # plan direction (x, z) each side lies in
def screen(who, x, z, cy, looks, w, ht):
    """The SCREEN_ panel the app lights while `who` works: w x ht m, centred at (x, z) and height cy, looking `looks`."""
    bpy.ops.mesh.primitive_plane_add(size=1); sc = bpy.context.object; sc.name = 'SCREEN_' + who
    sc.scale = (w, ht, 1); sc.rotation_euler = (math.pi / 2, 0, FACE[looks] + math.pi)
    sc.location = P(x, z, cy); sc.data.materials.append(mat('screen', '#18233b', .3))
def imac(x, z, looks, h, who=None):
    """iMac standing at (x, z) whose screen looks `looks` (towards the person using it); for a named person also the
    SCREEN_ panel, laid just over the iMac's glass (6.8 cm behind the model's centre, 50.5 x 28.6 cm; the app lays the
    picture on the glass itself: office.js fitScreens)."""
    put('Apple iMac 2024', x, z, looks, h=h, max_faces=10000, tex=512)
    if not who: return
    dx, dz = TOWARD[looks]; back = -.066
    screen(who, x + dx * back, z + dz * back, h + .2946, looks, .505, .286)
screen('Daniel', -8.33, -4.72, 1.08, 'back', .59, .33)       # over Michael's Studio Display, whose own glass shows plain white (measured)
names_n, names_s = ['Niko', 'CJ', 'Tommy'], ['Trevor', 'Jason', 'Franklin']
EMBODY = dict(max_faces=15000, tex=512)
for i, x in enumerate((-2.2375, -1.4125, -.5875, .2375)):  # the set's own chair spots, 1.225 m off the table's middle
    put('HM Embody Chair White/White', x, -6.975, 'front', **EMBODY); put('HM Embody Chair White/White', x, -4.525, 'back', **EMBODY)
    if i: marker('MEET_' + names_n[i - 1], x, -6.975, 'front'); marker('MEET_' + names_s[i - 1], x, -4.525, 'back')
put('HM Embody Chair White/White', .994, -5.75, 'left', **EMBODY); marker('MEET_Daniel', .994, -5.75, 'left')   # head of the table
put('plant:snake', 2.1, -7.5)

# ---------- staff: two rows of paired desks; the six sit back to back across the middle aisle ----------
ROW_A, ROW_B, XS = -.8, 3.2, (-1.8, 0., 1.8)
team_a, team_b = ['Tommy', 'CJ', 'Niko'], ['Franklin', 'Jason', 'Trevor']
SMALL = ('CJ', 'Franklin', 'Trevor')                         # the smaller Minion (staff2.glb)
def workplace(x, z, face, who=None):
    """Desk centred at (x, z) with its sitter facing `face`; monitor, chair, and anchors for a named person."""
    d = 1 if face == 'back' else -1                          # the sitter sits behind the desk, looking towards `face`
    top = .725                                               # the Electric desk's top (measured)
    put('Electric desk', x, z, face, max_faces=4000, name=('DESK_' + who) if who else 'Desk')
    imac(x - .15, z - d * .23, OPP[face], top, who)           # at the back of the desk, the screen looking back at the sitter
    # a Minion's belly is rounder than the seat finder allows for: the chair stands back so it stays clear of the desk's
    # edge (the smaller Minion's, the rounder, 6 cm more)
    sx, sz = x - .1, z + d * (.85 + (.06 if who in SMALL else 0))
    put('HM Embody Chair White/White', sx, sz, face, turn=rnd.uniform(-.25, .25), **EMBODY)
    if who:
        marker('SEAT_' + who, sx, sz, face)
        if rnd.random() < .7: put('Apple MacBook Pro 14 M4 silver', x + .45, z + d * .02, OPP[face], h=top, max_faces=6000, tex=512)
        r = rnd.random()                                     # a little of the person's own things at the free left end
        if r < .45: put('E700 Wireless Bluetooth Headphones', x - .72, z - d * .22, OPP[face], h=top, turn=rnd.uniform(-.4, .4), max_faces=3000, tex=256)
        elif r < .85: put('Paper piles::Pile_5', x - .66, z - d * .15, face, h=top, turn=rnd.uniform(-.3, .3), max_faces=2500, tex=512)
        if rnd.random() < .5: put('IPhone 17 Pro and MacBook M4 Pro Set::iphone', x - .5, z + d * .25, face, h=top, turn=rnd.uniform(-.5, .5), max_faces=1500, tex=256)   # left of the keyboard
    elif rnd.random() < .35: put('Paper piles::Pile_3', x + .4, z - d * .15, face, h=top, turn=rnd.uniform(-.3, .3), max_faces=1500, tex=512)
for i, x in enumerate(XS):
    workplace(x, ROW_A - .41, 'front')                       # outer side of row A (spare seats)
    workplace(x, ROW_A + .41, 'back', team_a[i])             # inner side: Tommy, CJ, Niko
    workplace(x, ROW_B - .41, 'front', team_b[i])            # inner side: Franklin, Jason, Trevor
    workplace(x, ROW_B + .41, 'back')                        # outer side of row B (spare seats)
for z in (ROW_A, ROW_B):
    for x in (-3.3, 3.3): put('plant:' + rnd.choice(['tropical', 'monstera', 'snake']), x, z, s=.9)   # floor plants; the 45 cm ones go on tables
for z in (ROW_A, ROW_B):                                     # low divider between facing desks
    cube('Divider', (5.4, .03, .35), P(0, z, .9), mat('felt', '#c9cdd3', .95))

# ---------- your approval desk: reception counter facing the team ----------
put('kit:reception', 0, 6.4, 'back')
put('Office Chair', 0, 7.18, 'back', max_faces=12000, tex=512)       # faces the counter, like SEAT_You
marker('SEAT_You', 0, 7.18, 'back')
marker('STAND_Report', .2, 5.35, 'front', h=0)
imac(0, 6.28, 'front', .75, 'You')                            # you sit on the front side, facing the team

# ---------- pantry (back right) ----------
# corner kitchen (IKEA Voxtorp: tall fridge, oven and hob, upper cabinets, sink on the short leg along the right wall)
put('IKEA Voxtorp kitchen set', 11 - 1.526 - .02, -8 + .82 + .02, 'front', max_faces=30000)   # 3.05 x 1.64 m
put('kit:dtable', 8.4, -4.6)
for dx, dz, f in ((0, -.85, 'front'), (0, .85, 'back'), (-.85, 0, 'right'), (.85, 0, 'left')):   # seat edge just clear of the 1.15 m top
    put('kit:dchair2', 8.4 + dx, -4.6 + dz, f)
put('plant:indoor', 8.4, -4.6, h=.75)                          # on the round table
put('plant:snake', 6.0, -7.5)

# ---------- waiting / lounge (front right) ----------
put('kit:rug', 8.6, 4.2, 'back', turn=math.pi / 2, s=1.2, max_faces=10)
put('kit:sofa2', 10.0, 4.2, 'left', max_faces=20000)
put('kit:coffee', 8.7, 4.2)
for z in (3.2, 5.2): put('Upholstered Accent Chair', 7.4, z, face_to(7.4, z, 8.7, 4.2), max_faces=11000)
put('plant:tropical', 10.4, 6.9)
put('plant:monstera', 10.5, 1.6)

# ---------- library corner (front left) ----------
for z in (1.0, 2.0, 3.0): put('kit:shelf', -10.75, z, 'right')
put('kit:dtable2', -8.6, 5.0)
for dx, f in ((-.95, 'right'), (.95, 'left')): put('Cavett Wood Frame Chair', -8.6 + dx, 5.0, f, max_faces=12000)
put('plant:potted', -8.6, 5.0, h=.73)                          # on the library table (its top measures 0.730)
put('plant:snake', -10.4, 7.2); put('plant:tropical', -5.0, 7.3)

# ---------- spots the app uses ----------
for k, x, z, f in (('coffee', 9.2, -6.6, 'back'), ('coffee', 9.95, -6.65, 'back'), ('lounge', 8.7, 3.3, 'front'), ('table', 8.4, -3.7, 'back'), ('shelf', -9.9, 2.0, 'left')):
    marker('POI_' + k, x, z, f, h=0)
for k, x, z in (('Director', -8.3, -3.0), ('Meeting', -1.0, -3.9), ('Staff', 0, 1.2), ('Approval', 0, 5.0), ('Pantry', 8.4, -3.2), ('Lounge', 8.6, 6.0)):
    marker('ZONE_' + k, x, z, h=.3)

# ---------- render (optional) ----------
def look(target=None, scale=27):
    _hide_lib(True)
    S.render.engine = 'CYCLES'; S.cycles.samples = 64; S.cycles.device = 'CPU'; S.cycles.use_denoising = True
    # Cycles reads every picture at a capped size (the files are not touched): with --stream the models keep their original
    # 8K textures, and loading them all whole for a light bake needs more memory than a 16 GB machine has
    S.render.use_simplify = True; S.cycles.texture_limit_render = os.environ.get('DMC_TEX_LIMIT', '1024')
    S.render.resolution_x, S.render.resolution_y = 1600, 1100
    w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.95, .95, .96, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.2
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.2; sun.data.angle = .2
    sun.rotation_euler = (math.radians(50), 0, math.radians(-35)); S.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); S.collection.objects.link(cam); S.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = scale; t = Vector(target or (0, 0, 0))
    cam.location = t + Vector((30, -30, 26)); cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
    S.view_settings.view_transform = 'AgX'
if '--render' in ARGS:
    look(); S.render.filepath = os.path.join(HERE, 'office-plan-render.png'); bpy.ops.render.render(write_still=True)
if '--closeup' in ARGS:
    tx, tz, sc = (float(v) for v in ARGS[ARGS.index('--closeup') + 1].split(','))
    if not S.camera: look()
    S.camera.data.ortho_scale = sc; t = P(tx, tz, .5); S.camera.location = t + Vector((30, -30, 26)); S.render.resolution_x, S.render.resolution_y = 1200, 900
    S.render.filepath = os.path.join(HERE, 'office-plan-closeup.png'); bpy.ops.render.render(write_still=True)
if '--blend' in ARGS:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'office-plan.blend'))

if '--no-export' in ARGS: sys.exit(0)

# ---------- baked light for the floor (soft shadows and bounce light computed once by Cycles, like a game lightmap) ----------
def bake_floor(px=2048):
    look(); _hide_lib(True)
    S.cycles.samples = int(os.environ.get('DMC_BAKE_SAMPLES', 96))
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, .004)); fl = bpy.context.object
    fl.name = 'BAKED_Floor'; fl.scale = (X1 - X0 + .4, Z1 - Z0 + .4, 1); bpy.ops.object.transform_apply(scale=True)
    m = bpy.data.materials.new('BAKED_Floor'); m.use_nodes = True; nt = m.node_tree
    nt.nodes['Principled BSDF'].inputs['Base Color'].default_value = FLOOR.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value
    nt.nodes['Principled BSDF'].inputs['Roughness'].default_value = .8
    img = bpy.data.images.new('floor_light', px, int(px * (Z1 - Z0 + .4) / (X1 - X0 + .4)))
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = img; nt.nodes.active = tn
    fl.data.materials.append(m)
    bpy.ops.object.select_all(action='DESELECT'); fl.select_set(True); bpy.context.view_layer.objects.active = fl
    S.render.bake.margin = 4
    bpy.ops.object.bake(type='COMBINED')
    img.pack()
    # the exported floor carries the baked picture as its colour; the app shows it unlit
    b = nt.nodes['Principled BSDF']; nt.links.new(tn.outputs['Color'], b.inputs['Base Color'])
    print('baked floor', img.size[:])
def bake_walls(px=2048):
    """Join the solid wall pieces into one mesh, unwrap it, and bake its light (window light, soft corners) into one image."""
    walls = [o for o in S.objects if o.type == 'MESH' and o.name.startswith('Wall') and o.data.materials and o.data.materials[0] is WALL]
    bpy.ops.object.select_all(action='DESELECT')
    for o in walls: o.select_set(True)
    bpy.context.view_layer.objects.active = walls[0]; bpy.ops.object.join()
    w = bpy.context.object; w.name = 'BAKED_Walls'
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=.004, scale_to_bounds=True); bpy.ops.object.mode_set(mode='OBJECT')
    m = WALL.copy(); m.name = 'BAKED_Walls'; w.data.materials.clear(); w.data.materials.append(m); nt = m.node_tree
    img = bpy.data.images.new('walls_light', px, px)
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = img; nt.nodes.active = tn
    S.render.bake.target = 'IMAGE_TEXTURES'; S.render.bake.margin = 6
    bpy.ops.object.bake(type='COMBINED'); img.pack()
    nt.links.new(tn.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    print('baked walls', img.size[:])
def bake_ao(samples=48):
    """Contact shadows on every piece of furniture, baked into its vertex colours (no extra texture; the app multiplies them in)."""
    S.cycles.samples = samples
    vl = bpy.context.view_layer.objects
    objs = [o for o in S.objects if o.name in vl and o.type == 'MESH' and not o.name.startswith(('BAKED_', 'SCREEN_', 'Floor')) and o.data.polygons
            and not o.data.color_attributes and not any(m and (m.blend_method == 'BLEND' or (m.node_tree and m.node_tree.nodes.get('Principled BSDF') and m.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value < .99)) for m in o.data.materials)]
    # A model used many times (13 iMacs, 12 chairs...) keeps ONE shared mesh, so the file stays small and the meshes can stay
    # detailed. Its contact shadows are baked where its first copy stands: every copy sits in the same kind of spot.
    seen = set(); reps = []
    for o in objs:
        if o.data.name in seen: continue
        seen.add(o.data.name); reps.append(o)
    objs = reps
    for o in objs:
        o.data.color_attributes.new('AO', 'BYTE_COLOR', 'POINT'); o.data.color_attributes.active_color = o.data.color_attributes['AO']
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    S.render.bake.target = 'VERTEX_COLORS'; S.render.bake.margin = 0
    S.world.light_settings.distance = .4                     # contact shadows only (the default 10 m darkens everything)
    bpy.ops.object.bake(type='AO')
    for o in objs:                                           # soften: keep 75% of the darkening, never below 0.45; leaves stay as they are
        leafy = any(m and re.search(r'leaf|plant|grass|foliage', m.name, re.I) for m in o.data.materials)
        for c in o.data.color_attributes['AO'].data:
            v = 1. if leafy else max(.45, 1 - .75 * (1 - c.color[0])); c.color = (v, v, v, 1)
    print('baked AO on', len(objs), 'objects')
if '--no-bake' not in ARGS: bake_floor(); bake_walls()
# ---------- export for the app: real meshes, shared data kept shared, no compression ----------
_hide_lib(False)
bpy.ops.object.select_all(action='DESELECT')
inst = [o for o in S.objects if o.instance_type == 'COLLECTION' and o.instance_collection]
for o in inst: o.select_set(True)
bpy.context.view_layer.objects.active = inst[0]
names = {o.name: o.name for o in inst}
bpy.ops.object.duplicates_make_real(use_base_parent=True, use_hierarchy=True)
for o in list(HOLD.all_objects): bpy.data.objects.remove(o)
for o in list(S.objects):
    if o.type not in ('MESH', 'EMPTY') or (o.type == 'MESH' and o.hide_render): bpy.data.objects.remove(o)
def _missing(im): return im is not None and (im.source == 'TILED' or (im.source == 'FILE' and not im.packed_file and not os.path.exists(bpy.path.abspath(im.filepath))))
for nt in [m.node_tree for m in bpy.data.materials if m.node_tree] + list(bpy.data.node_groups):
    for nd in list(nt.nodes):
        if nd.type == 'TEX_IMAGE' and (nd.image is None or _missing(nd.image)): nt.nodes.remove(nd)
for im in list(bpy.data.images):
    if _missing(im): bpy.data.images.remove(im)
if '--no-bake' not in ARGS:
    look(); _hide_lib(True); bake_ao(int(os.environ.get('DMC_AO_SAMPLES', 48)))

def _slug(key): return re.sub(r'[^a-z0-9]+', '-', key.lower()).strip('-')
if STREAM:
    # each model once, at its original detail, standing at the origin the way `put` places it (bottom centre, facing -Y)
    import json
    from mathutils import Matrix
    os.makedirs(os.path.join(STREAM, 'models'), exist_ok=True)
    Y_UP = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))       # Blender z-up -> glTF y-up
    empties = [o for o in S.objects if o.type == 'EMPTY' and o.get('dmc_key')]
    layout, models = [], {}
    for e in empties:
        mg = Y_UP @ e.matrix_world @ Y_UP.inverted()
        row = {'m': _slug(e['dmc_key']), 't': [round(mg[r][c], 5) for c in range(4) for r in range(4)]}
        if re.match(r'^(DESK|SEAT|SCREEN)_', e.name): row['n'] = e.name
        layout.append(row)
    for key, (c, size) in _lib.items():
        es = [e for e in empties if e['dmc_key'] == key]
        if not es: continue
        e0 = es[0]; keep = e0.matrix_world.copy(); e0.matrix_world = Matrix.Identity(4); bpy.context.view_layer.update()
        bpy.ops.object.select_all(action='DESELECT')
        parts = [o for o in e0.children_recursive if o.type in ('MESH', 'EMPTY')]
        for o in parts + [e0]: o.select_set(True)
        path = os.path.join(STREAM, 'models', _slug(key) + '.glb')
        bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_vertex_color='ACTIVE', export_format='GLB', export_yup=True, export_apply=False,
                                  export_cameras=False, export_lights=False, export_extras=False, export_image_format='AUTO', export_draco_mesh_compression_enable=False)
        e0.matrix_world = keep
        tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in parts if o.type == 'MESH')
        models[_slug(key)] = {'key': key, 'size': [round(size.x, 3), round(size.z, 3), round(size.y, 3)], 'tris': tris, 'copies': len(es)}
        print('model', _slug(key), tris, 'tris x', len(es), round(os.path.getsize(path) / 1e6, 1), 'MB')
    with open(os.path.join(STREAM, 'layout.json'), 'w') as f: json.dump({'models': models, 'instances': layout}, f)
    # the shell keeps the room, glass, baked light and the app's markers; the furniture now lives in its own files
    for e in empties:
        for o in e.children_recursive: bpy.data.objects.remove(o)
        bpy.data.objects.remove(e)
    for m in list(bpy.data.meshes):
        if not m.users: bpy.data.meshes.remove(m)
bpy.ops.export_scene.gltf(filepath=GLB, export_vertex_color='ACTIVE', export_format='GLB', export_yup=True, export_apply=False, export_cameras=False, export_lights=False,
                          export_image_format='JPEG', export_jpeg_quality=82, export_draco_mesh_compression_enable=False, use_visible=False)
print('GLB', GLB, round(os.path.getsize(GLB) / 1e6, 1), 'MB')
