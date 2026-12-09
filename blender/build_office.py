"""Dựng văn phòng AI Export Sales DMC trong Blender (isometric, trắng + xanh tím).
Chạy:  python build_office.py [--preview]   (cần module bpy, hoặc: blender -b -P build_office.py)
Xuất:  office.blend và render PNG trong cùng thư mục.
"""
import bpy, math, os, sys
from mathutils import Vector
from math import radians

OUT = os.path.dirname(os.path.abspath(__file__))
PREVIEW = '--preview' in sys.argv
CLOSEUP = '--closeup' in sys.argv
# Inter SemiBold: $DMC_FONT, else blender/assets/fonts/ (e.g. on Windows; not in the repo), else the Linux system font
FONT = next((p for p in (os.environ.get('DMC_FONT', ''), os.path.join(OUT, 'assets', 'fonts', 'Inter-SemiBold.otf'),
                         '/usr/share/fonts/opentype/inter/Inter-SemiBold.otf') if p and os.path.isfile(p)), None)
print('font:', FONT or 'Inter SemiBold not found, using the Blender default font')

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene

# ---------- materials ----------
def hexc(h, a=1.0):
    h = h.lstrip('#'); r, g, b = (int(h[i:i+2], 16) / 255 for i in (0, 2, 4))
    lin = lambda c: c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), a)

_mats = {}
def mat(name, color, rough=.55, metal=0., emit=0., trans=0., ior=1.45, alpha=1.):
    if name in _mats: return _mats[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = hexc(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['IOR'].default_value = ior
    if trans: b.inputs['Transmission Weight'].default_value = trans
    if emit:
        b.inputs['Emission Color'].default_value = hexc(color)
        b.inputs['Emission Strength'].default_value = emit
    if alpha < 1: b.inputs['Alpha'].default_value = alpha
    m.diffuse_color = hexc(color, alpha if alpha < 1 else (.4 if trans > .5 else 1.))   # same colour in Solid view
    m.roughness = rough; m.metallic = metal
    _mats[name] = m; return m

WHITE  = mat('white', '#f7f8fb', .45)
WHITE2 = mat('white_soft', '#eceef4', .6)
FLOOR  = mat('floor', '#e9ecf4', .7)
GREY   = mat('grey', '#c9cdd8', .5)
DARK   = mat('dark', '#2b2f3a', .45)
BLUE   = mat('blue', '#4b5be0', .35)
BLUE_L = mat('blue_light', '#aab4f5', .5)
PINK   = mat('pink', '#f4a7b6', .5)
PINK_L = mat('pink_light', '#fbd9e0', .6)
WOOD   = mat('oak', '#e6d4bd', .55)
SKIN   = mat('skin', '#f2cdb4', .6)
HAIR   = mat('hair', '#3a3440', .5)
GLASS  = mat('glass', '#d6e0ff', .02, alpha=.16)
SCREEN = mat('screen', '#9fb4ff', .3, emit=2.2)
LEAF   = mat('leaf', '#4b5be0', .55)
LEAF2  = mat('leaf2', '#6c7cf0', .55)
INK    = mat('ink', '#2b2f3a', .5)

def finish(o, m, bevel=.03, seg=3, smooth=True):
    o.data.materials.append(m)
    if bevel:
        bm = o.modifiers.new('bevel', 'BEVEL'); bm.width = bevel; bm.segments = seg; bm.limit_method = 'ANGLE'
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o

def box(sx, sy, sz, x, y, z, m=WHITE, bevel=.03, rot=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z), rotation=(0, 0, rot))
    o = bpy.context.object; o.scale = (sx, sy, sz); bpy.ops.object.transform_apply(scale=True)
    return finish(o, m, bevel)

def prism(pts, z0, z1, m=WHITE, bevel=.03):
    """Khối đùn thẳng đứng từ đa giác pts (ngược chiều kim đồng hồ khi nhìn từ trên xuống), từ z0 đến z1."""
    import bmesh
    bm = bmesh.new()
    lo = [bm.verts.new((x, y, z0)) for x, y in pts]; hi = [bm.verts.new((x, y, z1)) for x, y in pts]
    bm.faces.new(lo[::-1]); bm.faces.new(hi)
    for i in range(len(pts)):
        j = (i + 1) % len(pts); bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new('prism'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('prism', me); bpy.context.collection.objects.link(o)
    return finish(o, m, bevel)

def cyl(r, h, x, y, z, m=WHITE, verts=48, bevel=.02, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=(x, y, z), rotation=rot)
    return finish(bpy.context.object, m, bevel)

def sph(r, x, y, z, m=WHITE, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=r, location=(x, y, z))
    o = bpy.context.object; o.scale = scale
    return finish(o, m, 0)

def text(body, x, y, z, size=.22, m=INK, rot=(radians(90), 0, 0), align='CENTER'):
    bpy.ops.object.text_add(location=(x, y, z), rotation=rot)
    o = bpy.context.object; o.data.body = body; o.data.size = size; o.data.extrude = .006
    o.data.align_x = align; o.data.align_y = 'CENTER'
    try: o.data.font = bpy.data.fonts.load(FONT, check_existing=True)
    except Exception: pass
    o.data.materials.append(m); return o

# ---------- room (camera looks toward -x,+y; back walls at y=+8 and x=-11) ----------
box(23, 17, .6, 0, 0, -.3, WHITE, bevel=.25)                 # floating slab
box(22.4, 16.4, .04, 0, 0, .02, FLOOR, bevel=.02)            # floor finish
FLOOR_Z = .04                                                 # top of the floor finish: furniture and plants stand on it
for i in range(-10, 11, 2):                                   # subtle floor lines like ref
    box(.015, 16.2, .005, i, 0, .045, WHITE2, bevel=0)
# back wall (y 7.875..8.225) + left wall (x -11.225..-10.875) as ONE L-shaped solid. Two boxes either leave a notch
# at the corner or, when they overlap, coincident faces that Cycles renders as a black speck on top of the corner.
prism([(-11.225, -8.2), (-10.875, -8.2), (-10.875, 7.875), (11.2, 7.875), (11.2, 8.225), (-11.225, 8.225)], 0., 3.6, WHITE, bevel=.06)
for x in (-6, -1.5, 6.5):                                     # windows in back wall
    box(3.0, .1, 2.0, x, 7.85, 2.0, WHITE, bevel=.03)
    box(2.7, .06, 1.75, x, 7.8, 2.0, mat('window', '#cfdcff', .1, emit=.6), bevel=.02)
# brand wall
box(5.2, .08, 1.3, 2.3, 7.85, 2.5, WHITE, bevel=.04)
text('OVERSEA SALE', 2.3, 7.8, 2.65, .42, INK)
text("BLACK ROUGE · CAT'S LAB · OEM/ODM", 2.3, 7.8, 2.2, .16, mat('mute', '#8b90a0', .5))

# ---------- director glass office (back-left corner) ----------
box(5.6, .06, 2.6, -8.2, 2.2, 1.3, GLASS, bevel=.01)         # front glass
box(.06, 5.8, 2.6, -5.4, 5.1, 1.3, GLASS, bevel=.01)          # side glass
box(5.6, .1, .08, -8.2, 2.2, 2.62, WHITE, .02); box(.1, 5.8, .08, -5.4, 5.1, 2.62, WHITE, .02)
box(5.4, 5.6, .03, -8.2, 5.1, .055, BLUE_L, bevel=.01)        # carpet

# ---------- shared team table (concept: one long communal table, people around it) ----------
ALU    = mat('aluminium', '#c9ccd1', .28, metal=.85)
ALU_D  = mat('aluminium_dark', '#9da1a8', .35, metal=.8)
BEZEL  = mat('bezel', '#121316', .3)
KEYS   = mat('keys', '#2a2b30', .6)
LCD    = mat('lcd', '#dfe7ff', .2, emit=1.6)
CHAIRY = mat('chair_yellow', '#d9c445', .45, metal=.2)
PLY    = mat('plywood', '#dcc7a6', .6)
FRAME  = mat('desk_frame', '#dfe2e8', .3, metal=.6)
MESH_C = mat('chair_mesh', '#3a3d45', .7)
CH_FR  = mat('chair_frame', '#e9ebef', .35, metal=.3)
CH_BASE= mat('chair_base', '#b9bdc5', .25, metal=.8)
PAPER  = mat('paper', '#fbfbfa', .9)
GREEN_G= mat('bottle_glass', '#5f8f62', .08, alpha=.75)
LIPS   = mat('lipstick', '#b5122e', .35)
GOLD   = mat('gold', '#c9a45a', .25, metal=.9)

def parent(objs, x, y, rz, z=0.):
    bpy.ops.object.empty_add(location=(x, y, z)); e = bpy.context.object; e.rotation_euler[2] = rz
    for o in objs: o.parent = e
    return e

def macbook(x, y, rz, lid_open=radians(108), z=.75):
    """Aluminium laptop (MacBook-style, no logo). Local frame: user sits at -y, screen at +y."""
    parts = []
    parts.append(box(.312, .218, .014, 0, 0, .007, ALU, .004))
    parts.append(box(.27, .1, .002, 0, .035, .0145, KEYS, .001))                  # keyboard well
    parts.append(box(.13, .075, .001, 0, -.06, .0145, ALU_D, .001))               # trackpad
    bpy.ops.object.empty_add(location=(0, .109, .014)); hinge = bpy.context.object
    lid = [box(.312, .006, .214, 0, 0, .107, ALU, .003), box(.3, .002, .2, 0, -.0035, .109, BEZEL, .001),
           box(.285, .001, .18, 0, -.0048, .112, LCD, 0)]
    for o in lid: o.parent = hinge
    hinge.rotation_euler[0] = lid_open - radians(90)
    parts.append(hinge)
    return parent(parts, x, y, rz, z)

def chair(x, y, rz):
    """Ergonomic mesh office chair (star base, casters, armrests). Sitter faces +y locally."""
    parts = []
    for k in range(5):
        a = k / 5 * math.tau + .3
        parts.append(box(.3, .04, .03, math.cos(a) * .15, math.sin(a) * .15, .07, CH_BASE, .012, rot=a))
        parts.append(sph(.028, math.cos(a) * .29, math.sin(a) * .29, .03, MESH_C))
    parts.append(cyl(.025, .32, 0, 0, .25, CH_BASE, 16, .005))
    parts.append(box(.5, .48, .07, 0, .02, .45, MESH_C, .03))                       # seat
    parts.append(box(.52, .5, .025, 0, .02, .405, CH_FR, .01))
    back = box(.46, .035, .55, 0, -.25, .8, MESH_C, .03)                             # mesh back
    back.rotation_euler[0] = radians(-10); parts.append(back)
    frame = box(.5, .02, .6, 0, -.275, .8, CH_FR, .015); frame.rotation_euler[0] = radians(-10); parts.append(frame)
    parts.append(box(.06, .06, .22, 0, -.27, .5, CH_FR, .02))                       # spine
    for dx in (-.27, .27):                                                           # armrests
        parts.append(box(.035, .04, .2, dx, -.05, .55, CH_FR, .012))
        parts.append(box(.06, .26, .03, dx, .0, .66, MESH_C, .012))
    return parent(parts, x, y, rz)

TH = .75
TOP = mat('oak_top', '#8a6a4c', .5); PLY_D = mat('ply_dark', '#cdb68f', .6)
ROLE = {'Tommy': 'Market Research', 'CJ': 'Lead Generation', 'Niko': 'Outreach',
        'Franklin': 'Pricing', 'Jason': 'Logistics', 'Trevor': 'Account Mgmt', 'Michael': 'Director'}
# one desk each, spread over the floor (desk centre x, y, rotation); the person sits on the -y side
DESKS = {'Tommy': (-1.8, 4.1, 0.), 'CJ': (1.0, 4.1, 0.), 'Niko': (3.8, 4.1, 0.),
         'Franklin': (-1.8, 1.1, 0.), 'Jason': (1.0, 1.1, 0.), 'Trevor': (3.8, 1.1, 0.)}
r45 = radians(45)
def nameplate(label, x, y, z=1.7):
    pw = max(1.5, len(label) * .12 + .35)
    box(pw, .04, .38, x, y, z, WHITE, .035, rot=r45)
    text(label, x + .03 * math.sin(r45), y - .03 * math.cos(r45), z, .17, INK, rot=(radians(90), 0, r45))

import random
rnd = random.Random(7)

# ---------- asset library (user's Assets.blend): collections are appended once and instanced ----------
ASSET_LIB = os.environ.get('DMC_ASSETS', os.path.join(OUT, 'assets', 'Assets.blend'))
USE_ASSETS = os.path.exists(ASSET_LIB) and '--no-assets' not in sys.argv
_lib = {}
def _all_objs(c):
    out = list(c.objects)
    for ch in c.children: out += _all_objs(ch)
    return out
POT_MATS = {'painted_concrete_02.002', 'Pot', 'Clay Pot', 'ceramic_bumped_grey'}
POT_WHITE = mat('pot_white', '#f4f4f2', .35)
PLANTS = os.path.join(OUT, 'assets', 'plants')      # free BlenderKit plants (snake, tropical, monstera, indoor, potted)
def lib(name, path=None):
    if name not in _lib:
        with bpy.data.libraries.load(path or ASSET_LIB, link=False) as (src, dst):
            dst.collections = [name]
        c = dst.collections[0]
        if 'ASSET_LIBRARY' not in bpy.data.collections:
            holder = bpy.data.collections.new('ASSET_LIBRARY'); S.collection.children.link(holder)
            bpy.context.view_layer.layer_collection.children['ASSET_LIBRARY'].exclude = True
        bpy.data.collections['ASSET_LIBRARY'].children.link(c)
        lc = bpy.context.view_layer.layer_collection.children['ASSET_LIBRARY']
        lc.exclude = False; bpy.context.view_layer.update()                    # evaluate parents so matrix_world is real
        obs = [o for o in _all_objs(c) if o.type == 'MESH' and not o.hide_render]
        pts = [o.matrix_world @ Vector(v) for o in obs for v in o.bound_box]
        lo = Vector([min(q[i] for q in pts) for i in range(3)]); hi = Vector([max(q[i] for q in pts) for i in range(3)])
        c.instance_offset = ((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z)     # bottom-centre becomes the origin
        for o in obs:                                                           # white ceramic pots for every plant
            for slot in o.material_slots:
                if slot.material and slot.material.name in POT_MATS: slot.material = POT_WHITE
        lc.exclude = True
        print('asset', name, tuple(round(v, 2) for v in hi - lo))
        _lib[name] = (c, hi - lo)
    return _lib[name]
def asset(name, x, y, rz=0., z=0., s=1., path=None):
    c, _ = lib(name, path)
    e = bpy.data.objects.new(name, None); e.instance_type = 'COLLECTION'; e.instance_collection = c
    e.location = (x, y, z + FLOOR_Z); e.rotation_euler[2] = rz; e.scale = (s, s, s)   # z counts from the floor finish
    S.collection.objects.link(e); return e
def desk(x, y, rz, w=1.5, d=.8):
    """White top on a thin metal frame (minimal studio desk) + monitor and clutter."""
    parts = [box(w, d, .035, 0, 0, TH - .018, WHITE, .008)]
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(box(.035, .035, TH - .035, sx * (w/2 - .06), sy * (d/2 - .06), (TH - .035)/2, FRAME, .004))
        parts.append(box(.03, d - .12, .03, sx * (w/2 - .06), 0, TH - .055, FRAME, .004))
    parts.append(box(w - .12, .03, .03, 0, d/2 - .06, TH - .055, FRAME, .004))
    # monitor on a slim stand, behind the laptop and a little to the side
    parts += [box(.22, .16, .01, .35, .22, TH + .005, FRAME, .003), box(.04, .03, .28, .35, .25, TH + .15, FRAME, .006),
              box(.6, .025, .36, .35, .22, TH + .4, WHITE, .01), box(.56, .002, .32, .35, .207, TH + .4, LCD, 0)]
    for i in range(rnd.randint(1, 3)):                                             # papers
        parts.append(box(.21, .297, .002, rnd.uniform(-w/2 + .2, -.1), rnd.uniform(-.25, .05), TH + .002 + i * .0005, PAPER, 0, rot=rnd.uniform(-.6, .6)))
    for k in range(rnd.randint(1, 3)):                                             # catalogue stack
        parts.append(box(.21, .28, .006, -w/2 + .2, .2, TH + .005 + k * .007, PINK_L if k % 2 else WHITE, .002, rot=rnd.uniform(-.2, .2)))
    for i in range(rnd.randint(1, 3)):                                             # lipstick samples
        px, py = rnd.uniform(.0, .2), rnd.uniform(-.3, -.15)
        parts += [cyl(.011, .06, px, py, TH + .03, INK, 16, .002), cyl(.008, .02, px, py, TH + .07, LIPS if i % 2 else GOLD, 16, .002)]
    if rnd.random() < .6:
        parts.append(cyl(.045, .09, w/2 - .15, -.25, TH + .045, WHITE if rnd.random() < .5 else BLUE_L, 24, .006))
    else:
        parts += [cyl(.035, .24, w/2 - .15, -.22, TH + .12, GREEN_G, 24, .01), cyl(.016, .03, w/2 - .15, -.22, TH + .255, WHITE, 16, .003)]
    return parent(parts, x, y, rz)

def seat_at(name, x, y, rz):
    """Chair, laptop and marker for one person at a desk centred at (x, y)."""
    c, s_ = math.cos(rz), math.sin(rz)
    loc = lambda dx, dy: (x + dx * c - dy * s_, y + dx * s_ + dy * c)
    cx, cy = loc(-.15, -.7)
    chair(cx, cy, rz)
    mx, my = loc(-.15 + rnd.uniform(-.05, .05), -.1)
    macbook(mx, my, rz + rnd.uniform(-.1, .1))
    bpy.ops.object.empty_add(type='ARROWS', location=(cx, cy, .46 + FLOOR_Z)); m = bpy.context.object
    m.name = f'SEAT_{name}'; m.rotation_euler[2] = rz
    nameplate(f'{name} · {ROLE[name]}', cx, cy)

def clutter(x, y, rz, top):
    """Small cosmetics / mug next to the laptop, in desk-local coordinates."""
    parts = []
    for i in range(rnd.randint(1, 3)):
        px, py = rnd.uniform(-.75, -.5), rnd.uniform(-.1, .2)
        parts += [cyl(.011, .06, px, py, top + .03, INK, 16, .002), cyl(.008, .02, px, py, top + .07, LIPS if i % 2 else GOLD, 16, .002)]
    for k in range(rnd.randint(1, 3)):
        parts.append(box(.21, .28, .006, -.55, .22, top + .005 + k * .007, PINK_L if k % 2 else WHITE, .002, rot=rnd.uniform(-.2, .2)))
    if rnd.random() < .6:
        parts.append(cyl(.045, .09, .7, -.2, top + .045, WHITE if rnd.random() < .5 else BLUE_L, 24, .006))
    else:
        parts += [cyl(.035, .24, .7, -.18, top + .12, GREEN_G, 24, .01), cyl(.016, .03, .7, -.18, top + .255, WHITE, 16, .003)]
    return parent(parts, x, y, rz)

# each person gets a slightly different setup (desk, chair, computer, extras); dx, dy in desk-local metres
LOOK = {
    'Tommy':    dict(desk='Ikea Desk', chair='HM Embody Chair White/White',
                   items=[('Apple MacBook Pro 14 M4 silver', -.1, -.1, 0, 1), ('E700 Wireless Bluetooth Headphones', .55, .1, .4, 1)]),
    'CJ':    dict(desk='Electric desk', chair='HM Embody Chair White/White',
                   items=[('Apple iMac 2024', 0, .1, 0, 1), ('Logitech MX4 White Ergonomic Mouse', .35, -.15, .2, 1)]),
    'Niko': dict(desk='Ikea Desk With two Drawer', chair='Office Chair',
                   items=[('Apple MacBook Pro 14 M4 silver', -.05, -.08, -.1, 1), ('IPhone 17 Pro and MacBook M4 Pro Set', .4, .1, .5, .8)]),
    'Franklin':  dict(desk='Desk', chair='Office Chair',
                   items=[('Apple iMac 2024', -.2, .1, 0, 1), ('Apple keyboard wireless', .5, -.25, .1, 1)]),
    'Jason':  dict(desk='IKEA EKEDALEN table 180 white', chair='HM Embody Chair White/White',
                   items=[('Apple MacBook Pro 14 M4 silver', -.2, -.1, .1, 1), ('Apple Mac Mini M6', .45, .2, 0, 1)]),
    'Trevor':    dict(desk='Electric desk', chair='HM Embody Chair White/White',
                   items=[('Apple MacBook Pro 14 M4 silver', -.25, -.1, .15, 1), ('Apple iMac 2024', .35, .15, -.15, .85),
                          ('Razer Viper Mini Signature Edition', .65, -.2, .3, 1)]),
}
TOP_Z = {'Ikea Desk': .76}      # desks whose bounding box includes parts above the top

def workstation(name, x, y, rz):
    L = LOOK[name]
    c, s_ = math.cos(rz), math.sin(rz)
    loc = lambda dx, dy: (x + dx * c - dy * s_, y + dx * s_ + dy * c)
    top = TOP_Z.get(L['desk'], lib(L['desk'])[1].z)
    asset(L['desk'], x, y, rz)
    cx, cy = loc(0, -.72)
    asset(L['chair'], cx, cy, rz + math.pi + rnd.uniform(-.3, .3))
    for item, dx, dy, r, sc in L['items']:
        asset(item, *loc(dx, dy), rz + r, top, sc)
    clutter(x, y, rz, top + FLOOR_Z)
    bpy.ops.object.empty_add(type='ARROWS', location=(cx, cy, .46 + FLOOR_Z)); m = bpy.context.object
    m.name = f'SEAT_{name}'; m.rotation_euler[2] = rz
    nameplate(f'{name} · {ROLE[name]}', cx, cy)

for name, (x, y, rz) in DESKS.items():
    if USE_ASSETS: workstation(name, x, y, rz)
    else: desk(x, y, rz); seat_at(name, x, y, rz)

# Michael: his own larger desk facing the team; marker for a standing figure beside it
DX, DY = 5.75, 2.6
if USE_ASSETS:
    asset('Desk', DX, DY, math.pi / 2)
    asset('Executive Chair', DX + .75, DY, -math.pi / 2)
    top = lib('Desk')[1].z
    asset('Apple iMac 2024', DX - .1, DY + .1, math.pi / 2, top)
    asset('Apple MacBook Pro 14 M4 silver', DX + .1, DY - .55, math.pi / 2 + .25, top)
else:
    desk(DX, DY, math.pi / 2, 1.8, .9)
    chair(DX + .65, DY - .15, math.pi / 2)
    macbook(DX + .1, DY - .15, math.pi / 2 + .1)
bpy.ops.object.empty_add(type='ARROWS', location=(DX + .25, DY - 1.5, FLOOR_Z)); m = bpy.context.object
m.name = 'STAND_Daniel'; m.rotation_euler[2] = math.pi / 2

# ---------- approval desk (you) ----------
if USE_ASSETS:
    asset('Ikea Desk With two Drawer', -8.0, -1.6, 0.)
    top = lib('Ikea Desk With two Drawer')[1].z
    asset('HM Embody Chair White/White', -8.0, -2.3, math.pi)
    asset('Apple iMac 2024', -8.0, -1.45, 0., top)
    asset('Logitech MX4 White Ergonomic Mouse', -7.6, -1.75, .2, top)
else:
    box(1.8, .9, .045, -8.0, -1.6, .73, WHITE, .015)
    for dx in (-.82, .82): box(.05, .8, .7, -8.0 + dx, -1.6, .35, WHITE, .01)
    chair(-8.0, -2.35, 0.); macbook(-8.0, -1.75, 0., z=.755)
bpy.ops.object.empty_add(type='ARROWS', location=(-8.0, -2.35, .46 + FLOOR_Z)); bpy.context.object.name = 'SEAT_You'
base = top + FLOOR_Z if USE_ASSETS else .75                                       # desk top surface
for k in range(5): box(.21, .297, .006, -7.4, -1.5, base + .003 + k * .007, WHITE if k % 2 else PINK_L, .002)
nameplate('You · Approval Desk', -8.0, -2.35)

# ---------- meeting room (glass room) ----------
if USE_ASSETS:
    asset('Modern White Conference Room Set', -8.2, 5.0, math.pi / 2, .03)        # stands on the carpet (top z .07)
else:
    cyl(.95, .045, -8.2, 5.1, .74, WHITE, 64, .015); cyl(.08, .72, -8.2, 5.1, .36, GREY, 24)
    for k in range(6):
        a = k / 6 * math.tau
        chair(-8.2 + math.cos(a) * 1.45, 5.1 + math.sin(a) * 1.45, a + math.pi / 2)
nameplate('Meeting Room', -8.2, 5.1, 2.0)
# whiteboard on left wall with pipeline bars
box(.06, 3.6, 1.9, -10.84, -4.6, 1.9, WHITE, .03)
text('Pipeline UAE', -10.78, -3.1, 2.55, .2, INK, rot=(radians(90), 0, radians(90)), align='RIGHT')
for k, (n, m) in enumerate([(19, mat('bar1', '#4b5be0', .4)), (5, PINK), (0, GREY)]):
    box(.02, max(.15, 2.8 * n / 19), .16, -10.8, -3.1 - max(.15, 2.8 * n / 19) / 2, 2.2 - k * .35, m, 0)

# ---------- export corner: shelving with cosmetic cartons, pallets, container ----------
def shelf(x, y):
    for dx in (-1.2, 1.2):
        for dy in (-.4, .4): box(.07, .07, 2.6, x + dx, y + dy, 1.3, BLUE, .01)
    for z in (.25, .95, 1.65, 2.35):
        box(2.5, .9, .05, x, y, z, BLUE, .01)
        xx = x - 1.05
        while xx < x + 1.0:
            w = .32 + (abs(math.sin(xx * 7.3 + z)) * .18)
            h = .3 + abs(math.cos(xx * 3.1 + z)) * .22
            box(w, .7, h, xx + w / 2, y, z + .03 + h / 2, PINK_L if int(xx * 9 + z * 5) % 4 == 0 else WHITE, .02)
            xx += w + .04
shelf(6.9, 7.2)
def pallet(x, y, stack=2, pink=False):
    for k in range(3): box(1.2, .1, .1, x, y - .45 + k * .45, .05, WOOD, .01)
    box(1.25, 1.1, .05, x, y, .13, WOOD, .01)
    for i in range(2):
        for j in range(2):
            for s in range(stack):
                box(.55, .5, .4, x - .3 + i * .6, y - .27 + j * .55, .36 + s * .42, PINK if (pink and s == stack - 1) else WHITE, .02)
pallet(8.0, 1.2, 2, pink=True); pallet(8.0, -.4, 1); pallet(8.0, -2.0, 2)
# shipping container (export)
box(2.4, 5.0, 2.5, 9.8, 4.6, 1.29, BLUE, .05)
for k in range(11): box(.02, .04, 2.2, 11.01, 2.6 + k * .4, 1.29, mat('blue_d', '#3e4cc4', .4), 0)
box(2.2, .02, 2.2, 9.8, 2.09, 1.29, mat('blue_d', '#3e4cc4', .4), .01)

# ---------- plants ----------
def plant(x, y, s=1.):
    cyl(.28 * s, .5 * s, x, y, .25 * s, WHITE, 40, .03)
    for i in range(10):
        a = i * 2.4; h = (.75 + (i % 4) * .17) * s
        sph(.19 * s, x + math.cos(a) * .2 * s, y + math.sin(a) * .2 * s, h, LEAF if i % 2 else LEAF2, (.8, .8, 1.4))
PLANT_FILES = {'tropical': 'Large Tropical Indoor Plant with Pot', 'snake': 'Snake plant in a pot',
               'monstera': 'Indoor Monstera Plant on Green Pot', 'potted': 'Potted Plant', 'indoor': 'Indoor potted plant'}
def real_plant(kind, x, y, rz=0., z=0., s=1.):
    return asset(PLANT_FILES[kind], x, y, rz, z, s, path=os.path.join(PLANTS, kind + '.blend'))
if USE_ASSETS and os.path.isdir(PLANTS):
    for kind, x, y, rz, s in [('tropical', -10.2, 7.3, .3, 1.0), ('snake', -4.9, 2.6, 1., 1.), ('tropical', 5.0, 7.3, 2., .9),
                              ('snake', -10.3, -7.2, .4, 1.1), ('monstera', -2.6, -2.2, .8, 1.3), ('monstera', 2.6, -5.0, 2.4, 1.2),
                              ('snake', 5.2, -.6, 0., .9), ('tropical', -5.0, 7.5, 1.2, .85), ('snake', -4.0, -5.6, .5, 1.0)]:
        real_plant(kind, x, y, rz, 0., s)
    # small plants on a few desks (desk-local positions near the back corner)
    for who, kind in [('Tommy', 'indoor'), ('Niko', 'indoor'), ('Jason', 'indoor'), ('Trevor', 'indoor')]:
        x, y, rz = DESKS[who]
        real_plant(kind, x + .72, y + .25, rnd.uniform(0, 6), TOP_Z.get(LOOK[who]['desk'], lib(LOOK[who]['desk'])[1].z), .55)
else:
    plant(-10.3, 7.4, 1.5); plant(-4.9, 2.6, .9); plant(5.0, 7.4, 1.3); plant(-10.3, -7.3, 1.2); plant(-2.6, -2.2, 1.0)
# lounge sofa near front
if USE_ASSETS:
    asset('Esra Lounge Chair', .0, -4.3, -.5); asset('Esra Lounge Chair', 2.0, -4.3, .5)
    asset('Upholstered Accent Chair', 1.0, -6.3, math.pi)
else:
    box(3, 1.1, .45, 1.0, -4.0, .35, mat('sofa', '#dde2fb', .8), .2)
    box(3, .3, .8, 1.0, -3.55, .7, mat('sofa', '#dde2fb', .8), .14)
cyl(.45, .05, 1.0, -5.2, .42, WHITE, 48, .02); cyl(.06, .4, 1.0, -5.2, .2, GREY, 16)


# ---------- ref-style extras: ground grid, glowing zone edges, dashboard, data-flow lines ----------
GLOW = mat('glow', '#5b6cff', .3, emit=6.0)
GLOW_O = mat('glow_orange', '#ff8a4c', .3, emit=8.0)
GRIDM = mat('gridline', '#dfe3ee', .8)
box(90, 90, .02, 0, 0, -.62, mat('ground', '#f1f3f9', .9), bevel=0)
bpy.ops.mesh.primitive_grid_add(x_subdivisions=46, y_subdivisions=46, size=90, location=(0, 0, -.6))
g = bpy.context.object; w = g.modifiers.new('wire', 'WIREFRAME'); w.thickness = .02; g.data.materials.append(GRIDM)

def edge_rect(cx, cy, w, h, z=.075, t=.04, m=GLOW):
    box(w, t, t, cx, cy - h/2, z, m, 0); box(w, t, t, cx, cy + h/2, z, m, 0)
    box(t, h, t, cx - w/2, cy, z, m, 0); box(t, h, t, cx + w/2, cy, z, m, 0)
edge_rect(1.0, 2.1, 12.4, 7.0)            # staff zone
edge_rect(-8.2, 5.1, 5.4, 5.6)            # meeting room
edge_rect(8.9, 2.6, 4.4, 10.4)            # export zone

# ---------- data visualisation (ref: frosted-glass cards, blue data cubes, glass box with bars, donut on a plinth) ----------
FROST  = mat('frost_glass', '#bfd2ff', .3, trans=1., ior=1.45)
FROST_B= mat('frost_blue', '#5f86ff', .25, trans=.7, ior=1.45, emit=1.2)
CUBE_B = mat('data_cube', '#2f6bff', .3)
CUBE_L = mat('data_cube_l', '#9db8ff', .3, trans=.5)
GREEN_D= mat('data_green', '#22c98d', .3, emit=2.)
LINE_M = mat('data_line', '#c4d2ff', .4, emit=.6)
MUTE   = mat('mute', '#8b90a0', .5)
RX = (radians(90), 0, radians(90))          # text on a face that looks toward +x (camera side)
RY = (radians(90), 0, 0)                     # text on a face that looks toward -y (camera side)

def plinth(x, y, w, d, h=.22):
    box(w, d, h, x, y, h / 2, WHITE, .05); box(w - .12, d - .12, .01, x, y, h + .004, WHITE2, .004)
    return h

def thin_line(pts, z=.03):
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        L = math.hypot(x1 - x0, y1 - y0)
        box(L, .02, .01, (x0 + x1) / 2, (y0 + y1) / 2, z, LINE_M, 0, rot=math.atan2(y1 - y0, x1 - x0))

# 1) sales pipeline as a row of frosted glass cards: Leads -> Emails -> Quotes -> PO
CARDS = [('Leads', '19'), ('Emails', '5'), ('Quotes', '0'), ('PO', '0')]
cy0 = 6.55
thin_line([(-1.6, cy0), (4.0, cy0), (4.9, 5.6)])
for i, (lab, val) in enumerate(CARDS):
    x = -1.0 + i * 1.25; h = .95 + i * .28; w = .85 + i * .12
    box(.05, w, h, x, cy0, .06 + h / 2, FROST, .03)
    box(.06, w * .55, .05, x, cy0, .06 + h * .72, FROST_B, .02)                       # glowing header strip
    text(lab, x + .04, cy0, .06 + h * .52, .17, INK, rot=RX)
    text(val, x + .04, cy0, .06 + h * .28, .3, mat('blue_ink', '#2f5bff', .4), rot=RX)

# 2) hub: white plinth with a frosted glass box holding blue bar blocks (UAE pipeline by grade)
HX, HY = 5.75, 5.25
ph = plinth(HX, HY, 1.9, 1.9, .26)
box(1.3, 1.3, 1.2, HX, HY, ph + .6, FROST, .04)
for dx in (-.65, .65):
    for dy in (-.65, .65): box(.025, .025, 1.2, HX + dx, HY + dy, ph + .6, mat('edge_w', '#ffffff', .2, emit=.8), 0)
bars = [('A', 11), ('B', 7), ('C', 1), ('Drafts', 5)]
for i, (lab, v) in enumerate(bars):
    hb = .12 + .8 * v / 11
    box(.2, .2, hb, HX - .42 + i * .28, HY - .1, ph + hb / 2 + .02, CUBE_B if lab == 'A' else FROST_B, .02)
text('UAE Pipeline', HX, HY - .96, ph * .55, .12, INK, rot=RY)
text("BLACK ROUGE · A 11  B 7  C 1  Drafts 5", HX, HY - .96, ph * .2, .07, MUTE, rot=RY)

# 3) donut chart on a small plinth (lead mix by channel)
DX0, DY0 = -3.55, 6.3
ph = plinth(DX0, DY0, 1.3, 1.3, .2)
segs = [(0., .55, CUBE_B), (.57, .8, mat('donut_o', '#ff8a4c', .35)), (.82, .98, mat('donut_g', '#22c98d', .35))]
for a0, a1, m in segs:
    cdat = bpy.data.curves.new('donut', 'CURVE'); cdat.dimensions = '3D'; cdat.bevel_depth = .07; cdat.bevel_resolution = 6
    sp = cdat.splines.new('POLY'); n = 64; sp.points.add(n)
    for j in range(n + 1):
        t = (a0 + (a1 - a0) * j / n) * math.tau
        sp.points[j].co = (math.cos(t) * .38, math.sin(t) * .38, 0, 1)
    o = bpy.data.objects.new('donut', cdat); S.collection.objects.link(o); o.data.materials.append(m)
    o.location = (DX0, DY0, ph + .09); o.scale = (1, 1, .6)
for k, m in enumerate([CUBE_B, mat('donut_o', '#ff8a4c', .35), mat('donut_g', '#22c98d', .35)]):
    sph(.035, DX0 - .45, DY0 - .66 - k * 0, ph + .02, m) if False else None
text('Leads by channel', DX0, DY0 - .66, ph * .5, .08, INK, rot=RY)

# data-flow line: CJ -> Niko -> Michael -> You (glowing tube on the floor)
GLOW_B = mat('dot_blue', '#2f6bff', .3, emit=5)
def flow(points, m=None, z=.09):
    """Dotted data line: short dashes along a smooth curve, blue with occasional orange."""
    cd = bpy.data.curves.new('flow', 'CURVE'); cd.dimensions = '3D'
    sp = cd.splines.new('BEZIER'); sp.bezier_points.add(len(points) - 1)
    for bp, (x, y) in zip(sp.bezier_points, points):
        bp.co = (x, y, z); bp.handle_left_type = bp.handle_right_type = 'AUTO'
    tmp = bpy.data.objects.new('tmp', cd); bpy.context.collection.objects.link(tmp)
    dg = bpy.context.evaluated_depsgraph_get(); me = tmp.evaluated_get(dg).to_mesh()
    pts = [tmp.matrix_world @ v.co for v in me.vertices]
    tmp.evaluated_get(dg).to_mesh_clear(); bpy.data.objects.remove(tmp)
    acc, k = 0., 0
    for p0, p1 in zip(pts, pts[1:]):
        seg = (p1 - p0).length; acc += seg
        if acc >= .16:
            acc = 0.; k += 1
            ang = math.atan2(p1.y - p0.y, p1.x - p0.x)
            (sph(.035, p0.x, p0.y, z + .01, GREEN_D) if k % 6 == 0 else box(.1, .03, .015, p0.x, p0.y, z, GLOW_B, .006, rot=ang))
flow([(-1.95, 3.3), (-.4, 2.9), (.85, 3.3)])
flow([(.85, 3.3), (2.2, 2.9), (3.65, 3.3)])
flow([(3.65, 3.3), (5.0, 2.7), (5.9, 2.3)])
flow([(-1.95, .3), (1.0, -.2), (3.65, .3), (5.9, 1.4)])
flow([(1.0, -.2), (-2.5, -1.4), (-7.2, -1.6)])

# ---------- camera, light, render ----------
bpy.ops.object.camera_add(location=(26, -26, 24), rotation=(radians(58), 0, radians(45)))
cam = bpy.context.object; cam.data.type = 'ORTHO'; cam.data.ortho_scale = 27.5; cam.data.shift_x = .075; cam.data.shift_y = .02; S.camera = cam
if CLOSEUP:
    cam.location = (26 + 2.2, -26 + 2.6, 24 + .75); cam.data.ortho_scale = 10.5; cam.data.shift_x = cam.data.shift_y = 0
bpy.ops.object.empty_add(location=(1.0, 2.1, .75) if CLOSEUP else (0, 1.5, 1.0)); foc = bpy.context.object
cam.data.dof.use_dof = True; cam.data.dof.focus_object = foc; cam.data.dof.aperture_fstop = 1.8
cam.location = (26 + 2.2, -26 + 2.6, 24 + .75) if CLOSEUP else (26 - .6, -26 - 2.2, 24 + 1.2)
if os.environ.get('DMC_FOCUS'):          # e.g. DMC_FOCUS="3.5,5.5,8" -> close-up centred on (x, y) with that ortho scale
    fx, fy, fs = map(float, os.environ['DMC_FOCUS'].split(','))
    cam.location = (26 + fx, -26 + fy, 24 + .75); cam.data.ortho_scale = fs; cam.data.shift_x = cam.data.shift_y = 0
    foc.location = (fx, fy, .75)

bpy.ops.object.light_add(type='SUN', rotation=(radians(42), radians(-12), radians(-28)))
sun = bpy.context.object; sun.data.energy = 3.2; sun.data.angle = radians(14); sun.data.color = (1, .97, .94)
bpy.ops.object.light_add(type='AREA', location=(0, -6, 14)); fill = bpy.context.object
fill.data.energy = 900; fill.data.size = 20; fill.data.color = (.92, .95, 1)

world = bpy.data.worlds.new('w'); S.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = hexc('#f3f5fc'); bg.inputs['Strength'].default_value = 1.25

S.render.engine = 'CYCLES'
def gpu_ready():
    """Use the GPU when there is one (read_factory_settings reset the Cycles device prefs). --cpu forces the CPU."""
    if '--cpu' in sys.argv: return False
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI', 'METAL'):
            try: prefs.compute_device_type = kind
            except TypeError: continue                    # not offered by this build / OS
            gpus = [d for d in prefs.get_devices_for_type(kind) if d.type == kind]
            if gpus:
                for d in prefs.devices: d.use = d.type == kind
                print('render device:', kind, ', '.join(d.name for d in gpus)); return True
        prefs.compute_device_type = 'NONE'
    except Exception as e: print('GPU check skipped:', e)
    return False
S.cycles.device = 'GPU' if gpu_ready() else 'CPU'
S.cycles.samples = 24 if PREVIEW else 96
S.cycles.use_denoising = True
S.cycles.max_bounces = 6
S.render.resolution_x, S.render.resolution_y = (1000, 750) if PREVIEW else (2000, 1500)
S.render.film_transparent = False
S.view_settings.view_transform = 'AgX'
try: S.view_settings.look = 'AgX - Medium High Contrast'
except Exception: pass
S.view_settings.exposure = .55

bpy.ops.file.pack_all()
if not CLOSEUP: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'office.blend'))
S.render.filepath = os.path.join(OUT, ('closeup-' if CLOSEUP else '') + ('preview.png' if PREVIEW else 'office-render.png'))
bpy.ops.render.render(write_still=True)
print('DONE', S.render.filepath)
