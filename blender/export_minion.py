"""Turn the two BlenderKit Minion rigs into the office's staff characters (app/scene/staff.glb and staff2.glb).

Run it on the downloaded file, from that file's own folder, with the file's scripts switched off, once per rig:
  blender -b --factory-startup --disable-autoexec minion.blend --python-exit-code 1 \
          --python /abs/path/blender/export_minion.py -- /abs/path/staff.glb [--rig "Small minion"] \
          [--save /abs/path/prepared.blend]

What it does, in order:
  1. keeps the chosen rig ("Minion", the tall one-eyed one, or "Small minion", the short two-eyed one) and its meshes;
     drops the other character, the rig's widget shapes and the small one's toy rabbit (the hands type: nothing may
     sit in them). The small rig hangs its lower jaw off a second neck; it is moved onto the head, so the mouth
     follows every nod
  2. bakes the tall rig's own dance onto the deform bones: the IK/FK control rig does not survive export. The rigs'
     own walks are not used: they shuffle a few centimetres a step, so in the office the feet skated
  3. merges the meshes into one: body, overalls ("Uniform", tinted with each person's colour in the app), goggle lens,
     hair; mirror and smoothing modifiers are applied first. The face's one shape key is kept as a morph target
     (the tall one's rounds the lips: "Pucker"; the small one's grins: "Smile")
  4. measures the face. The app drives the jaw, eyelids and eyes itself (speech, blinks, gaze, moods: app/js/stage/
     face.js), so the clips leave them alone and the file says how far each turns: the jaw from shut to open, and
     each pair of lids until they meet, all about the character's own left-right axis
  5. writes the clips the office plays (Walk, Idle, Sit, Typing, Talk, SitTalk, SitCheer, Wave, SitDeep, SitDeepTalk,
     SitDeepCheer, and Cheer where the rig has no dance of its own) onto the deform bones (minion_clips.py)
  6. exports a GLB, +Y up, no compression. The scene's extras say how tall to show it (height, metres), how fast its
     walk clip walks (walkSpeed, m/s), how far sitting raises it (sitLift, metres), the seat height the sitting clips are
     made for (seat, metres) and how its face moves (face), so the app can scale it, match the clip to the walking
     speed, sit it down onto lower or higher seats, keep the name tag above the head and animate the face;
     every other extras the file brought is dropped.

The models are BlenderKit content: the GLBs go into the private artifact only, never into the public repository.
"""
import json
import math
import os
import struct
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import minion_clips  # noqa: E402  (the authored clips; beside this file)

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0]) if argv and not argv[0].startswith('--') else None
SAVE = os.path.abspath(argv[argv.index('--save') + 1]) if '--save' in argv else None
RIG_NAME = argv[argv.index('--rig') + 1] if '--rig' in argv else 'Minion'

SEAT = 0.485    # metres: the top of the default office's chair seat (app/js/stage/materials.js, chair())
FPS = 24

# What differs between the two rigs. Angles are radians about the character's left-right axis; a positive turn moves
# the front of a part down (the jaw opens, an upper lid closes).
RIGS = {
    'Minion': dict(
        height=1.12,          # metres, hair included: a little taller than the mascots so the eye clears the monitors
        base='Stop',          # the rig's neutral stance, which the authored clips start from
        bake={'dance': 'Cheer'},
        walk=dict(yaw=0.34, sink=0.18, duty=0.56),                # the waddle (minion_clips.walk_cycle)
        smooth={'body_low.001', 'eyeball_low.001'},               # round silhouettes keep one subdivision level
        uniform={'pants_low.001', 'strap_low.001', 'pocket_low.001'},  # denim: tinted per person
        body='body_low.001', skin='Material', morph='Pucker',
        drop=(), merge={}, reparent={},
        # the mouth is modelled open: turned up by 0.3 the lips meet in a line; 0 is a wide "a"
        jaw=dict(bone='lower jaw', shut=-0.3, open=0.02, follow=[('tongue1', 0.8)]),
        eyes=['eye'], lids=[('upper eyelid', 'lower eyelid')],
    ),
    'Small minion': dict(
        height=0.98,          # shorter and rounder than the tall one; seated, the eyes still clear the desk
        base=None,
        bake={},
        walk=dict(yaw=0.44, sink=0.26, duty=0.52),                # rounder and shorter-legged: more hip, more knee
        smooth=set(),
        uniform={'pants', 'strap', 'pocket'},
        body='body', skin='Minion', morph='Smile',
        drop=('hare_',),
        merge={'mixamorig:Neck.001': 'mixamorig:Neck', 'mixamorig:Head.001': 'mixamorig:Head',
               'mixamorig:RightShoulder.001': 'mixamorig:RightShoulder'},
        reparent={'lower jaw': 'mixamorig:Head', 'upper jaw': 'mixamorig:Head'},
        # measured on renders: at -0.18 the lips meet over the teeth; 0.14 is a wide "a"
        jaw=dict(bone='lower jaw', shut=-0.18, open=0.14, follow=[]),
        eyes=['eye_L', 'eye_R'], lids=[('upper eyelid_L', 'lower eyelid_L'), ('upper eyelid_R', 'lower eyelid_R')],
    ),
}
NOT_DEFORM = ('CTRL_', 'smile', 'hare_')   # face handles, the smile slider bone and the toy: they deform nothing kept

if RIG_NAME not in RIGS:
    raise SystemExit('unknown rig %r: one of %s' % (RIG_NAME, ', '.join(RIGS)))
CFG = RIGS[RIG_NAME]
scene = bpy.context.scene
scene.render.fps = FPS
arm = bpy.data.objects[RIG_NAME]
ad = arm.animation_data or arm.animation_data_create()


def log(*a):
    print('[minion]', *a, flush=True)


def with_ctx(ob, op, **kw):
    """Run an operator on one object (background mode has no viewport to take the context from)."""
    with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob], selected_editable_objects=[ob]):
        return op(**kw)


# 1. ---------------------------------------------------------------- keep the one character
keep = {arm} | {o for o in bpy.data.objects if o.parent == arm and not o.name.startswith(CFG['drop'])}
for ob in [o for o in bpy.data.objects if o not in keep]:
    bpy.data.objects.remove(ob, do_unlink=True)
for t in list(ad.nla_tracks):
    ad.nla_tracks.remove(t)
arm.matrix_world = Matrix.Identity(4)          # the small one stands off to the side in the file: bring it to the origin
bpy.context.view_layer.update()

if CFG['reparent']:
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm.data.edit_bones
    for child, parent in CFG['reparent'].items():
        eb[child].use_connect = False
        eb[child].parent = eb[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    log('reparented', CFG['reparent'])

# the small rig's spare neck, head and shoulder copy the real ones: their weights move onto those, then they deform nothing
for ob in [o for o in keep if o.type == 'MESH']:
    for src, dst in CFG['merge'].items():
        g = ob.vertex_groups.get(src)
        if g is None:
            continue
        d = ob.vertex_groups.get(dst) or ob.vertex_groups.new(name=dst)
        for v in ob.data.vertices:
            for e in v.groups:
                if e.group == g.index and e.weight > 0:
                    d.add([v.index], e.weight, 'ADD')
        ob.vertex_groups.remove(g)
for src in CFG['merge']:
    arm.data.bones[src].use_deform = False

bones = arm.data.bones
order = []


def _walk(b):
    order.append(b.name)
    for c in b.children:
        _walk(c)


for b in bones:
    if b.parent is None:
        _walk(b)
# the deform bones the GLB carries
DEF = [n for n in order if bones[n].use_deform and not n.startswith(NOT_DEFORM)]
PAR = {}
for n in DEF:
    p = bones[n].parent
    while p is not None and p.name not in DEF:     # a bone under a dropped one hangs off the nearest kept ancestor
        p = p.parent
    PAR[n] = p.name if p else None
REST = {n: bones[n].matrix_local.copy() for n in DEF}
REL = {n: (REST[PAR[n]].inverted() @ REST[n]) if PAR[n] else REST[n].copy() for n in DEF}
JAW = CFG['jaw']
FACE = {JAW['bone'], *CFG['eyes'], *(b for pair in CFG['lids'] for b in pair), *(b for b, _ in JAW['follow'])}
log('rig', RIG_NAME, 'deform bones', len(DEF), 'face bones', sorted(FACE))


def set_action(act):
    ad.action = act
    if act is not None and getattr(ad, 'action_slot', None) is None and getattr(act, 'slots', None):
        ad.action_slot = act.slots[0]


def sample(frames):
    """Armature-space matrices of the deform bones, as the full rig (constraints, IK) poses them."""
    out = []
    for f in frames:
        scene.frame_set(f)
        out.append({n: arm.pose.bones[n].matrix.copy() for n in DEF})
    return out


def to_basis(pose):
    """Armature-space pose -> each bone's own transform (what a keyframe holds) with no constraints."""
    return {n: REL[n].inverted() @ ((pose[PAR[n]].inverted() @ pose[n]) if PAR[n] else pose[n]) for n in DEF}


# 2. ---------------------------------------------------------------- bake the rig's clips
baked = {}
set_action(bpy.data.actions.get(CFG['base']) if CFG['base'] else None)
base_pose = sample([0])[0]                     # the rig's neutral stance: the authored clips start from it
for src, name in CFG['bake'].items():
    act = bpy.data.actions[src]
    f0, f1 = (int(round(v)) for v in act.frame_range)
    set_action(act)
    baked[name] = sample(range(f0, f1 + 1))
    log('baked', src, '->', name, f1 - f0 + 1, 'frames')
set_action(None)

# from here the deform bones move on their own: no constraints, no drivers, no control rig
for pb in arm.pose.bones:
    for c in list(pb.constraints):
        pb.constraints.remove(c)
    pb.matrix_basis = Matrix.Identity(4)
    pb.rotation_mode = 'QUATERNION'
for fc in list(ad.drivers):
    ad.drivers.remove(fc)
if arm.data.animation_data:
    for fc in list(arm.data.animation_data.drivers):
        arm.data.animation_data.drivers.remove(fc)
for ob in [o for o in keep if o.type == 'MESH' and o.data.shape_keys and o.data.shape_keys.animation_data]:
    for fc in list(ob.data.shape_keys.animation_data.drivers):   # the face slider drove the shape key
        ob.data.shape_keys.animation_data.drivers.remove(fc)
for b in bones:
    if b.name not in DEF:
        b.use_deform = False
for act in list(bpy.data.actions):
    bpy.data.actions.remove(act)

def write_action(name, poses, loop=True):
    """Key a list of armature-space poses (one per frame) as a new action on the deform bones; the face's bones keep
    their rest (the app moves them)."""
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    set_action(act)
    prev = {}
    for i, pose in enumerate(poses):
        basis = to_basis(pose)
        f = i + 1
        for n in DEF:
            if n in FACE:
                continue
            pb = arm.pose.bones[n]
            loc, rot, scl = basis[n].decompose()
            if n in prev and prev[n].dot(rot) < 0:
                rot.negate()                          # stay on one side of the quaternion sphere: no flips between keys
            prev[n] = rot
            pb.rotation_quaternion = rot
            pb.keyframe_insert('rotation_quaternion', frame=f, group=n)
            if PAR[n] is None or loc.length > 1e-4:
                pb.location = loc
                pb.keyframe_insert('location', frame=f, group=n)
            if abs(scl.x - 1) + abs(scl.y - 1) + abs(scl.z - 1) > 1e-3:
                pb.scale = scl
                pb.keyframe_insert('scale', frame=f, group=n)
    act.frame_range = (1, len(poses))
    act.use_frame_range = True
    act.use_cyclic = loop
    log('clip', name, len(poses), 'frames')
    return act


# 3. ---------------------------------------------------------------- meshes (in the rest pose)
arm.data.pose_position = 'REST'
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()


def weld_to_bone(ob, bone):
    """A part that rides on one bone (hair, a lens): weight it fully to that bone and deform it with the rig."""
    vg = ob.vertex_groups.new(name=bone)
    vg.add(range(len(ob.data.vertices)), 1.0, 'REPLACE')
    ob.modifiers.new('Armature', 'ARMATURE').object = arm


meshes = [o for o in keep if o.type == 'MESH' and o.parent == arm]
for ob in [o for o in keep if o.type == 'CURVE']:          # the tufts of hair: curves on the head bone
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
    hair = bpy.data.objects.new(ob.name.replace('.', '_') + '_mesh', me)
    scene.collection.objects.link(hair)
    mw = ob.matrix_world.copy()
    bone = ob.parent_bone or 'mixamorig:Head'
    bpy.data.objects.remove(ob, do_unlink=True)
    hair.parent = arm
    hair.matrix_world = mw
    weld_to_bone(hair, bone)
    meshes.append(hair)
for ob in meshes:
    if ob.parent_type == 'BONE':                           # the small one's lens hangs off the head bone
        mw, bone = ob.matrix_world.copy(), ob.parent_bone
        ob.parent_type, ob.parent_bone = 'OBJECT', ''
        ob.matrix_world = mw
        weld_to_bone(ob, bone)


def apply_modifiers(ob, smooth):
    """Bake every modifier but the rig's into the mesh: mirror, auto-smooth nodes, and the subdivision where `smooth`."""
    for m in list(ob.modifiers):
        if m.type == 'ARMATURE':
            m.object = arm
        elif m.type in ('SUBSURF', 'WEIGHTED_NORMAL') and not smooth:
            ob.modifiers.remove(m)
    for m in [m for m in ob.modifiers if m.type == 'ARMATURE']:   # the rig last, so the rest applies to the raw mesh
        with_ctx(ob, bpy.ops.object.modifier_move_to_index, modifier=m.name, index=len(ob.modifiers) - 1)
    for m in [m for m in ob.modifiers if m.type != 'ARMATURE']:
        with_ctx(ob, bpy.ops.object.modifier_apply, modifier=m.name)


def apply_modifiers_keeping_shapes(ob, name):
    """Blender will not apply a modifier to a mesh with shape keys: apply it to a copy holding the shape at full and
    put that copy's points back as the one shape key, `name`."""
    kb = ob.data.shape_keys.key_blocks
    shape = kb[1].name
    c = ob.copy()
    c.data = ob.data.copy()
    scene.collection.objects.link(c)
    for o, key in ((c, shape), (ob, kb[0].name)):       # each mesh takes one shape as its own points, then drops the keys
        co = [0.0] * (3 * len(o.data.vertices))
        o.data.shape_keys.key_blocks[key].data.foreach_get('co', co)
        o.shape_key_clear()
        o.data.vertices.foreach_set('co', co)
        o.data.update()
    apply_modifiers(c, ob.name in CFG['smooth'])
    apply_modifiers(ob, ob.name in CFG['smooth'])
    if len(c.data.vertices) != len(ob.data.vertices):
        raise SystemExit('the shape %r no longer matches the mesh once modifiers are applied' % shape)
    co = [0.0] * (3 * len(c.data.vertices))
    c.data.vertices.foreach_get('co', co)
    ob.shape_key_add(name='Basis', from_mix=False)
    ob.shape_key_add(name=name, from_mix=False).data.foreach_set('co', co)
    ob.data.shape_keys.key_blocks[name].value = 0.0
    bpy.data.objects.remove(c, do_unlink=True)


for ob in meshes:
    if ob.data.shape_keys and ob.name == CFG['body']:
        apply_modifiers_keeping_shapes(ob, CFG['morph'])
        continue
    if ob.data.shape_keys:
        ob.shape_key_clear()
    apply_modifiers(ob, ob.name in CFG['smooth'])

# the overalls get their own material over a grey copy of the texture, so a tint gives each person their colour
body_mat = bpy.data.materials[CFG['skin']]
uni = body_mat.copy()
uni.name = 'Uniform'
src_img = next(n.image for n in uni.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'BaseColor' in n.image.name)
w, h = src_img.size
px = list(src_img.pixels[:])
lum = [0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2] for i in range(0, len(px), 4)]
# the denim's own brightness, sampled where the overalls' UVs land, maps to a light grey: the tint then reads clearly
samples = []
for ob in meshes:
    if ob.name in CFG['uniform'] and ob.data.uv_layers:
        uv = ob.data.uv_layers.active.data
        for i in range(0, len(uv), 7):
            u, v = uv[i].uv
            x, y = min(w - 1, max(0, int(u % 1 * w))), min(h - 1, max(0, int(v % 1 * h)))
            samples.append(lum[y * w + x])
samples.sort()
ref = samples[len(samples) // 2] if samples else 0.25
gain = 0.78 / max(ref, 1e-3)
grey = []
for L in lum:
    g = min(1.0, L * gain)
    grey += [g, g, g, 1.0]
img = bpy.data.images.new('uniform_grey', w, h)
img.pixels[:] = grey
img.pack()
next(n for n in uni.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image == src_img).image = img
log('uniform grey: denim median', round(ref, 3), 'gain', round(gain, 2))

# the goggle lens: clear, glossy, no textures (the file's scratched-glass maps are 2k each)
lens = bpy.data.materials.new('Lens')
lens.use_nodes = True
bsdf = next(n for n in lens.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
bsdf.inputs['Base Color'].default_value = (0.9, 0.95, 1.0, 1.0)
bsdf.inputs['Roughness'].default_value = 0.05
bsdf.inputs['Alpha'].default_value = 0.18
if hasattr(lens, 'surface_render_method'):
    lens.surface_render_method = 'BLENDED'
if hasattr(lens, 'blend_method'):
    lens.blend_method = 'BLEND'

for ob in meshes:
    for slot in ob.material_slots:
        if ob.name in CFG['uniform'] and slot.material == body_mat:
            slot.material = uni
        elif slot.material and slot.material.name.startswith('Glass'):
            slot.material = lens

body = next(o for o in meshes if o.name == CFG['body'])
with bpy.context.temp_override(object=body, active_object=body, selected_objects=meshes, selected_editable_objects=meshes):
    bpy.ops.object.join()
body.name = 'Minion_mesh'
tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
log('mesh', body.name, 'triangles', tris, 'materials', [s.material.name for s in body.material_slots],
    'shapes', [k.name for k in body.data.shape_keys.key_blocks] if body.data.shape_keys else None)

# how tall the model is (rest pose, hair included) -> the scale the app shows it at
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
ev = body.evaluated_get(dg)
zs = [(body.matrix_world @ v.co).z for v in ev.data.vertices]
z0, z1 = min(zs), max(zs)
S = CFG['height'] / (z1 - z0)
# the underside of the round body (what rests on a seat): the lowest point the hips and spine carry, legs left out
gi = {g.index: g.name for g in body.vertex_groups}
dominant = {v.index: gi.get(max(v.groups, key=lambda e: e.weight).group, '') for v in body.data.vertices if v.groups}
trunk = [v.co.z for v in body.data.vertices if dominant.get(v.index, '').startswith(('mixamorig:Hips', 'mixamorig:Spine'))]
bottom = (body.matrix_world @ Vector((0, 0, min(trunk)))).z if trunk else z0
log('rest height', round(z1 - z0, 4), 'feet', round(z0, 4), 'seat contact', round(bottom, 4), '-> scale', round(S, 3))


# 4. ---------------------------------------------------------------- the face
def lid_shut(upper, lower):
    """How far each lid turns for the two to meet: the upper lid's lower edge and the lower lid's upper edge, as angles
    up from straight ahead about the eye's centre; they meet a third of the way up the gap (the upper lid does most of
    a blink), with a little overlap so no slit of eye shows."""
    c = bones[upper].head_local
    up, lo = [], []
    for v in body.data.vertices:
        g = dominant.get(v.index)
        if g not in (upper, lower):
            continue
        p = body.matrix_world @ v.co - c
        fwd = -p.y
        if fwd < 0.5 * p.length or abs(p.x) > 0.35 * p.length:   # the front of the lid, near its middle
            continue
        (up if g == upper else lo).append(math.atan2(p.z, fwd))
    top, bot = min(up), max(lo)
    meet = bot + 0.33 * (top - bot)
    return round(top - meet + 0.04, 4), round(-(meet - bot + 0.04), 4), round(top, 4), round(bot, 4)


lids = []
for upper, lower in CFG['lids']:
    su, sl, top, bot = lid_shut(upper, lower)
    lids.append({'upper': upper, 'lower': lower, 'shut': [su, sl]})
    log('lids', upper, '/', lower, 'edges', top, bot, '-> shut', su, sl)
eye_h = bones[CFG['eyes'][0]].head_local
FACE_META = {
    'jaw': {'bone': JAW['bone'], 'shut': JAW['shut'], 'open': JAW['open'], 'follow': [[b, k] for b, k in JAW['follow']]},
    'eyes': CFG['eyes'],
    'lids': lids,
    'morph': CFG['morph'],
    'eyeHeight': round((eye_h.z - z0) * S, 4),        # metres above the feet, standing: where the gaze starts
}
log('face', FACE_META)

# 5. ---------------------------------------------------------------- the office's own clips
arm.data.pose_position = 'POSE'
rig = minion_clips.Rig(DEF, PAR, REL, REST, base_pose)
hip_drop = base_pose['mixamorig:Hips'].translation.z - REST['mixamorig:Hips'].translation.z   # the stance's hips vs rest
clips, walk_rate = minion_clips.author(rig, seat=SEAT / S, bottom=bottom + hip_drop, fps=FPS, cheer='Cheer' not in baked,
                                      log=log, walk=CFG['walk'])
for name, poses in baked.items():
    write_action(name, poses)
for name, poses in clips.items():
    write_action(name, poses)
set_action(None)
for pb in arm.pose.bones:
    pb.matrix_basis = Matrix.Identity(4)

# how fast the walk clip walks (m/s at the shown size), and a check of it: the planted toe's speed backwards while it is
# lowest, which must be the same (a foot on the ground moves back under the body exactly as fast as the body goes on)
walk_speed = walk_rate * S
walk = clips['Walk']
foot = 'mixamorig:LeftToeBase'
fz = [p[foot].translation.z for p in walk]
low = min(fz) + 0.05 * (max(fz) - min(fz))
v = [abs(walk[i + 1][foot].translation.y - walk[i][foot].translation.y) * FPS
     for i in range(len(walk) - 1) if fz[i] <= low and fz[i + 1] <= low]
log('walk speed', round(walk_speed, 3), 'm/s; planted toe', round((sum(v) / len(v) if v else 0) * S, 3), 'm/s over', len(v), 'frames')

sit_lift = SEAT - (bottom + hip_drop) * S       # how far sitting raises the body (and the name tag above it), metres
META = {'height': CFG['height'], 'walkSpeed': round(walk_speed, 3), 'sitLift': round(sit_lift, 3), 'seat': SEAT,
        'face': FACE_META}
log('extras', META)

if SAVE:
    bpy.ops.wm.save_as_mainfile(filepath=SAVE, compress=True)
    log('saved', SAVE)


# 6. ---------------------------------------------------------------- export
def clean_glb(path, meta):
    """Drop every glTF extras the file brought along (BlenderKit's asset record, add-on settings) but the morph targets'
    names, and write ours on the scene: the app reads gltf.scene.userData.height / walkSpeed / sitLift / seat / face."""
    with open(path, 'rb') as f:
        data = f.read()
    n = struct.unpack('<I', data[12:16])[0]
    doc = json.loads(data[20:20 + n])
    rest = data[20 + n:]

    def strip(o):
        if isinstance(o, dict):
            names = o.get('extras', {}).get('targetNames') if isinstance(o.get('extras'), dict) else None
            o.pop('extras', None)
            if names:
                o['extras'] = {'targetNames': names}
            for k, v in o.items():
                if k != 'extras':
                    strip(v)
        elif isinstance(o, list):
            for v in o:
                strip(v)
    strip(doc)
    doc['scenes'][doc.get('scene', 0)]['extras'] = meta
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    out = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + len(rest)) + struct.pack('<I4s', len(js), b'JSON') + js + rest
    with open(path, 'wb') as f:
        f.write(out)


if OUT:
    kw = dict(filepath=OUT, export_format='GLB', use_selection=False, export_yup=True, export_apply=True,
              export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
              export_image_format='JPEG', export_jpeg_quality=88, export_cameras=False, export_lights=False,
              export_extras=True, export_skins=True, export_def_bones=True, export_all_influences=False,
              export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True, export_frame_step=1,
              export_anim_slide_to_zero=True,
              export_optimize_animation_size=True, export_anim_single_armature=True, export_reset_pose_bones=True,
              export_rest_position_armature=True, export_morph=True, export_morph_normal=True,
              export_try_sparse_sk=True, export_morph_animation=False, export_draco_mesh_compression_enable=False)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    dropped = [k for k in kw if k not in props]
    for k in dropped:
        kw.pop(k)
    if dropped:
        log('export options this Blender lacks:', dropped)
    bpy.ops.export_scene.gltf(**kw)
    clean_glb(OUT, META)
    log('exported', OUT, os.path.getsize(OUT) // 1024, 'KB')
