"""Bake the office floor's and walls' light again for the furniture where stream.json now places it, with the room and the
light setup build_office_plan.py baked them in (same sun, same sky, same Cycles bake onto the shell's own BAKED_ meshes and
their UVs). The app lays the pictures over the shell's (stream.json "floorLight", "wallLight": office.js).

Run (scene = the app's scene folder, with stream.json and stream/):
  blender -b --factory-startup --disable-autoexec -P bake_stream_light.py -- <scene> <out dir> [--px 2048] [--samples 96]
  [--level 1] [--only floor|walls] [--sky strength[,r,g,b]] [--sun strength[,r,g,b]] [--scale k]
Writes floorLight (2048 x 1499) and wallLight (2048 x 2048) as named in stream.json, at the shell's resolution.
"""
import bpy, json, math, os, re, sys
from mathutils import Matrix

ARGS = sys.argv[sys.argv.index('--') + 1:]
SCENE, OUT = map(os.path.abspath, ARGS[:2])
def opt(k, d): return ARGS[ARGS.index(k) + 1] if k in ARGS else d
PX, SAMPLES, LEVEL, ONLY = int(opt('--px', 2048)), int(opt('--samples', 96)), int(opt('--level', 1)), opt('--only', '')
DIR = os.path.join(SCENE, 'stream')
st = json.load(open(os.path.join(SCENE, 'stream.json')))
os.makedirs(OUT, exist_ok=True)
cobalt = st.get('look') == 'cobalt'

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
def lin(c): return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
def rgb(h): return [lin(int(h[i:i + 2], 16) / 255) for i in (1, 3, 5)] + [1]

# ---------- the room: the shell as the app gets it, with its changes since (shellHide, shellMove) ----------
bpy.ops.import_scene.gltf(filepath=os.path.join(DIR, st.get('shell', 'shell.glb')))
hide, move = set(st.get('shellHide', [])), st.get('shellMove', {})
for o in list(bpy.data.objects):
    if o.name in hide or o.name.startswith('SCREEN_'):        # SCREEN_ panels: the app lays its own on each computer
        bpy.data.objects.remove(o, do_unlink=True)
    elif o.name in move:
        dx, dz, *dy = move[o.name]  # plan z is Blender -y; optional height above the old position
        o.location.x += dx; o.location.y -= dz
        if dy: o.location.z += dy[0]
floor, walls = bpy.data.objects['BAKED_Floor'], bpy.data.objects['BAKED_Walls']

def bake_target(o, name, colour, rough, w, h):
    """o's material as Blender had it for the bake (plain colour, no picture), with a new picture to bake into."""
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = colour; b.inputs['Roughness'].default_value = rough
    img = bpy.data.images.new(name, w, h)
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = img; nt.nodes.active = tn
    o.data.materials.clear(); o.data.materials.append(m)
    return img
floor_img = bake_target(floor, 'floor_light', rgb('#e0e6ef' if cobalt else '#e7e4de'), .8, PX, round(PX * 1499 / 2048))
walls_img = bake_target(walls, 'walls_light', rgb('#f6f8ff' if cobalt else '#f6f5f2'), .9, PX, PX)

# ---------- the furniture: each model once (its level-`LEVEL` file), then every copy as a collection instance ----------
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # glTF (y up) to Blender (z up)
lib = {}
def model(key):
    if key in lib: return lib[key]
    info = st['models'][key]; f = info['files'][min(LEVEL, len(info['files']) - 1)]
    col = bpy.data.collections.new('M_' + key); S.collection.children.link(col)
    lc = bpy.context.view_layer.layer_collection.children[col.name]; bpy.context.view_layer.active_layer_collection = lc
    bpy.ops.import_scene.gltf(filepath=os.path.join(DIR, f))
    if info.get('hide'):
        rx = re.compile(info['hide'])
        for o in list(col.all_objects):
            if rx.search(o.name): o.hide_render = True
    S.collection.children.unlink(col)                         # kept only as the source of its instances
    bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection
    lib[key] = col; return col
for r in st['instances']:
    t = r['t']; Mg = Matrix([[t[c * 4 + k] for c in range(4)] for k in range(4)])
    e = bpy.data.objects.new('I_' + r['m'], None); e.instance_type = 'COLLECTION'; e.instance_collection = model(r['m'])
    S.collection.objects.link(e); e.matrix_world = C @ Mg @ C.inverted()
print('placed', len(st['instances']), 'copies of', len(lib), 'models')

# ---------- light: build_office_plan.py look() ----------
S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.samples = SAMPLES
S.render.use_simplify = True; S.cycles.texture_limit_render = '1024'
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True
# --sky / --sun: strength and colour ("strength" or "strength,r,g,b" in linear light); the defaults are the original look
def light(k, d):
    v = [float(x) for x in opt(k, d).split(',')]
    return v[0], (v[1:4] if len(v) >= 4 else [1, 1, 1])
SKY, SKYC = light('--sky', '.89,.66,.76,1' if cobalt else '1.2,.95,.95,.96')
SUN, SUNC = light('--sun', '4.1,1,.98,.95' if cobalt else '3.2')
# --scale k: bake the light k times dimmer, and the app (stream.json "lightScale") multiplies it back. An 8-bit picture stops
# at 1: at full strength two thirds of the floor came out pure white, sun patch and shade alike, and the room looked flat.
SCALE = float(opt('--scale', st.get('lightScale', 1))); SKY /= SCALE; SUN /= SCALE
w.node_tree.nodes['Background'].inputs[0].default_value = (*SKYC, 1); w.node_tree.nodes['Background'].inputs[1].default_value = SKY
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = SUN; sun.data.color = SUNC; sun.data.angle = .54 if cobalt else .2
sun.rotation_euler = (math.radians(38 if cobalt else 50), 0, math.radians(-35)); S.collection.objects.link(sun)
S.view_settings.view_transform = 'AgX'

def bake(o, img, margin, file):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    S.render.bake.target = 'IMAGE_TEXTURES'; S.render.bake.margin = margin
    bpy.ops.object.bake(type='COMBINED')
    img.filepath_raw = os.path.join(OUT, file); img.file_format = 'JPEG'
    S.render.image_settings.quality = 92; img.save()
    print('baked', file, img.size[:])
if ONLY in ('', 'floor'): bake(floor, floor_img, 4, os.path.basename(st.get('floorLight') or 'floor_light.jpg'))
if ONLY in ('', 'walls'): bake(walls, walls_img, 6, os.path.basename(st.get('wallLight') or 'walls_light.jpg'))
