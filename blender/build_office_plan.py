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
def _objs(c): return [o for o in c.all_objects if o.type == 'MESH' and not o.hide_render]
def _simplify(c, max_faces, tex):
    max_faces = max(60, int(max_faces * BUDGET * (2.5 if c.name.startswith('plant:') or 'Plant' in c.name else 1)))
    bpy.context.view_layer.update()
    objs = _objs(c)
    for o in objs:
        for md in list(o.modifiers):
            if md.type in ('SUBSURF', 'MULTIRES'): o.modifiers.remove(md)
    total = sum(len(o.data.polygons) for o in objs)
    ratio = min(1., max_faces / max(1, total))            # one budget for the whole model, shared by its parts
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
                if im and im.size[0] and max(im.size) > cap and not im.get('done'):
                    f = cap / max(im.size); im.scale(max(1, int(im.size[0] * f)), max(1, int(im.size[1] * f))); im['done'] = 1
def lib(key, max_faces=1500, tex=1024):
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
                if s.material and any(k in s.material.name.lower() for k in ('pot', 'concrete', 'clay', 'ceramic')): s.material = POT
    else:
        with bpy.data.libraries.load(LIB, link=False) as (src, dst): dst.collections = [key]
        c = dst.collections[0]; HOLD.children.link(c)
    _simplify(c, max_faces, tex)
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(v) for o in _objs(c) for v in o.bound_box]
    lo = Vector([min(q[i] for q in pts) for i in range(3)]); hi = Vector([max(q[i] for q in pts) for i in range(3)])
    c.instance_offset = ((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z)
    _lib[key] = (c, hi - lo); print('asset', key, tuple(round(v, 2) for v in hi - lo))
    return _lib[key]
def put(key, x, z, face='back', h=0., s=1., turn=0., name=None, **kw):
    """Place a model with its bottom centre at plan point (x, z). face: side its front looks at (models face -Y)."""
    c, _ = lib(key, **kw)
    e = bpy.data.objects.new(name or key, None); e.instance_type = 'COLLECTION'; e.instance_collection = c
    e.location = P(x, z, h); e.rotation_euler[2] = (FACE[face] if isinstance(face, str) else face) + math.pi + turn
    e.scale = (s, s, s); S.collection.objects.link(e); return e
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
put('Executive office desk', -8.4, -5.6, 'front', max_faces=3000, name='DESK_Daniel')
put('Executive Chair', -8.4, -6.55, 'front', max_faces=5000)
marker('SEAT_Daniel', -8.4, -6.55, 'front')
for x in (-9.25, -7.55): put('Esra Lounge Chair', x, -3.55, 'back', max_faces=5000)
put('kit:billy', -10.75, -6.6, 'right'); put('kit:billy', -10.75, -5.8, 'right')
put('plant:monstera', -10.4, -7.45, s=1.0)

# ---------- meeting room (back centre) ----------
glass_wall(-4.5, -8, -4.5, -3.5)
glass_wall(-4.5, -3.5, 2.5, -3.5, door=(5.8, 6.8))
glass_wall(2.5, -8, 2.5, -3.5)
put('kit:rug2', -1.0, -5.75, 'back', turn=math.pi / 2, s=1.5, max_faces=10)
put('kit:conf', -1.0, -5.75, 'back', max_faces=3000)
names_n, names_s = ['Niko', 'CJ', 'Tommy'], ['Trevor', 'Jason', 'Franklin']
for i, x in enumerate((-2.1, -1.0, .1)):
    put('kit:dchair', x, -6.95, 'front'); marker('MEET_' + names_n[i], x, -6.95, 'front')
    put('kit:dchair', x, -4.55, 'back'); marker('MEET_' + names_s[i], x, -4.55, 'back')
put('kit:dchair', 1.15, -5.75, 'left'); marker('MEET_Daniel', 1.15, -5.75, 'left')
put('plant:snake', 2.1, -7.5)

# ---------- staff: two rows of paired desks; the six sit back to back across the middle aisle ----------
ROW_A, ROW_B, XS = -.8, 3.2, (-1.8, 0., 1.8)
team_a, team_b = ['Tommy', 'CJ', 'Niko'], ['Franklin', 'Jason', 'Trevor']
def workplace(x, z, face, who=None):
    """Desk centred at (x, z) with its sitter facing `face`; monitor, chair, and anchors for a named person."""
    d = 1 if face == 'back' else -1                          # the sitter sits behind the desk, looking towards `face`
    put('Electric desk', x, z, face, max_faces=3000, name=('DESK_' + who) if who else 'Desk')
    put('Apple iMac 2024', x - .15, z - d * .18, face, h=.735, max_faces=2500, tex=512)
    sx, sz = x - .1, z + d * .78
    put('HM Embody Chair White/White', sx, sz, face, turn=rnd.uniform(-.25, .25), max_faces=3500, tex=512)
    if who:
        marker('SEAT_' + who, sx, sz, face)
        # glowing panel over the iMac screen (the app lights it while the person works)
        bpy.ops.mesh.primitive_plane_add(size=1); sc = bpy.context.object; sc.name = 'SCREEN_' + who
        sc.scale = (.5, .28, 1); sc.rotation_euler = (math.pi / 2, 0, FACE[face] + math.pi)
        sc.location = P(x - .15, z - d * .18 + d * .03, .735 + .26); sc.data.materials.append(mat('screen', '#18233b', .3))
        if rnd.random() < .7: put('Apple MacBook Pro 14 M4 silver', x + .45, z + d * .02, face, h=.735, max_faces=1500, tex=512)
for i, x in enumerate(XS):
    workplace(x, ROW_A - .41, 'front')                       # outer side of row A (spare seats)
    workplace(x, ROW_A + .41, 'back', team_a[i])             # inner side: Tommy, CJ, Niko
    workplace(x, ROW_B - .41, 'front', team_b[i])            # inner side: Franklin, Jason, Trevor
    workplace(x, ROW_B + .41, 'back')                        # outer side of row B (spare seats)
for z in (ROW_A, ROW_B):
    for x in (-3.3, 3.3): put('plant:' + rnd.choice(['tropical', 'indoor', 'potted']), x, z, s=.9)
for z in (ROW_A, ROW_B):                                     # low divider between facing desks
    cube('Divider', (5.4, .03, .35), P(0, z, .9), mat('felt', '#c9cdd3', .95))

# ---------- your approval desk: reception counter facing the team ----------
put('kit:reception', 0, 6.4, 'back', max_faces=3000)
put('Office Chair', 0, 7.2, 'back', turn=math.pi, max_faces=3500, tex=512)
marker('SEAT_You', 0, 7.2, 'back')
marker('STAND_Report', .2, 5.35, 'front', h=0)
put('Apple iMac 2024', -.4, 6.55, 'back', h=1.0 if False else .75, max_faces=2500, tex=512)
bpy.ops.mesh.primitive_plane_add(size=1); sc = bpy.context.object; sc.name = 'SCREEN_You'
sc.scale = (.5, .28, 1); sc.rotation_euler = (math.pi / 2, 0, FACE['back'] + math.pi); sc.location = P(-.4, 6.55 - .03, .75 + .26); sc.data.materials.append(mat('screen', '#18233b', .3))

# ---------- pantry (back right) ----------
put('kit:kitchen', 8.3, -7.55, 'front', max_faces=3000)
put('kit:fridge', 10.35, -7.5, 'front')
put('kit:dtable', 8.4, -4.6)
for dx, dz, f in ((0, -.75, 'front'), (0, .75, 'back'), (-.75, 0, 'right'), (.75, 0, 'left')):
    put('kit:dchair2', 8.4 + dx, -4.6 + dz, f, max_faces=3000)
put('plant:indoor', 6.0, -7.5)

# ---------- waiting / lounge (front right) ----------
put('kit:rug', 8.6, 4.2, 'back', turn=math.pi / 2, s=1.2, max_faces=10)
put('kit:sofa2', 10.0, 4.2, 'left', max_faces=6000)
put('kit:coffee', 8.7, 4.2)
for z in (3.2, 5.2): put('Upholstered Accent Chair', 7.4, z, 'right', max_faces=4000)
put('plant:tropical', 10.4, 6.9)
put('plant:monstera', 10.5, 1.6)

# ---------- library corner (front left) ----------
for z in (1.0, 2.0, 3.0): put('kit:shelf', -10.75, z, 'right')
put('kit:dtable2', -8.6, 5.0)
for dx, f in ((-.95, 'right'), (.95, 'left')): put('Cavett Wood Frame Chair', -8.6 + dx, 5.0, f, max_faces=4000)
put('plant:snake', -10.4, 7.2); put('plant:potted', -5.0, 7.3)

# ---------- spots the app uses ----------
for k, x, z, f in (('coffee', 8.3, -6.6, 'back'), ('coffee', 9.3, -6.6, 'back'), ('lounge', 8.7, 3.3, 'front'), ('table', 8.4, -3.7, 'back'), ('shelf', -9.9, 2.0, 'left')):
    marker('POI_' + k, x, z, f, h=0)
for k, x, z in (('Director', -8.3, -3.0), ('Meeting', -1.0, -3.9), ('Staff', 0, 1.2), ('Approval', 0, 5.0), ('Pantry', 8.4, -3.2), ('Lounge', 8.6, 6.0)):
    marker('ZONE_' + k, x, z, h=.3)

# ---------- render (optional) ----------
def look(target=None, scale=27):
    _hide_lib(True)
    S.render.engine = 'CYCLES'; S.cycles.samples = 64; S.cycles.device = 'CPU'; S.cycles.use_denoising = True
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
    for o in objs:
        if o.data.users > 1: o.data = o.data.copy()          # each copy sits somewhere else, so it gets its own shadows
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
bpy.ops.export_scene.gltf(filepath=GLB, export_vertex_color='ACTIVE', export_format='GLB', export_yup=True, export_apply=False, export_cameras=False, export_lights=False,
                          export_image_format='JPEG', export_jpeg_quality=82, export_draco_mesh_compression_enable=False, use_visible=False)
print('GLB', GLB, round(os.path.getsize(GLB) / 1e6, 1), 'MB')
