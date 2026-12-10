"""Turn the BlenderKit "Minion" rig into the office's staff character (app/scene/staff.glb).

Run it on the downloaded file, from that file's own folder, with the file's scripts switched off:
  blender -b --factory-startup --disable-autoexec minion.blend --python-exit-code 1 \
          --python /abs/path/blender/export_minion.py -- /abs/path/staff.glb [--save /abs/path/prepared.blend]

What it does, in order:
  1. keeps the "Minion" rig and its meshes; drops the second character ("Small minion") and the rig's widget shapes
  2. bakes the rig's own clips (walking, dance) onto the deform bones: the IK/FK control rig does not survive export
  3. merges the meshes into one: body, overalls ("Uniform", tinted with each person's colour in the app), goggle lens, hair,
     and measures it: the height it is shown at sets the scale, and so where a chair's seat is in the rig's own units
  4. writes the clips the office plays (Idle, Sit, Typing, Talk, SitTalk, SitCheer, Wave) onto the deform bones
     (minion_clips.py)
  5. exports a GLB, +Y up, no compression. The scene's extras say how tall to show it (height, metres), how fast its
     walk clip walks (walkSpeed, m/s) and how far sitting raises it (sitLift, metres), so the app can scale it, match
     the clip to the walking speed and keep the name tag above the head; every other extras the file brought is dropped.

The model is BlenderKit content: the GLB goes into the private artifact only, never into the public repository.
"""
import json
import os
import struct
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import minion_clips  # noqa: E402  (the authored clips; beside this file)

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0]) if argv else None
SAVE = os.path.abspath(argv[argv.index('--save') + 1]) if '--save' in argv else None

HEIGHT = 1.12   # metres, hair included: the mascots stand about 1.06 m; a little taller so the eye clears the monitors
SEAT = 0.485    # metres: the top of the default office's chair seat (app/js/stage/materials.js, chair())
FPS = 24
SMOOTH = {'body_low.001', 'eyeball_low.001'}               # the round silhouettes keep one subdivision level
UNIFORM = {'pants_low.001', 'strap_low.001', 'pocket_low.001'}  # denim: tinted per person
BAKE = {'walking': 'Walk', 'dance': 'Cheer'}               # the rig's clips, renamed for the app's clip names

scene = bpy.context.scene
scene.render.fps = FPS
arm = bpy.data.objects['Minion']
ad = arm.animation_data or arm.animation_data_create()


def log(*a):
    print('[minion]', *a, flush=True)


def with_ctx(ob, op, **kw):
    """Run an operator on one object (background mode has no viewport to take the context from)."""
    with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob], selected_editable_objects=[ob]):
        return op(**kw)


# 1. ---------------------------------------------------------------- keep the one character
keep = {arm} | {o for o in bpy.data.objects if o.parent == arm}
for ob in [o for o in bpy.data.objects if o not in keep]:
    bpy.data.objects.remove(ob, do_unlink=True)
for t in list(ad.nla_tracks):
    ad.nla_tracks.remove(t)

bones = arm.data.bones
order = []


def _walk(b):
    order.append(b.name)
    for c in b.children:
        _walk(c)


for b in bones:
    if b.parent is None:
        _walk(b)
# the deform bones the GLB carries; the face's CTRL_* handles are marked deform in the file but drive nothing
DEF = [n for n in order if bones[n].use_deform and not n.startswith('CTRL_')]
PAR = {n: bones[n].parent.name if bones[n].parent else None for n in DEF}
REST = {n: bones[n].matrix_local.copy() for n in DEF}
REL = {n: (REST[PAR[n]].inverted() @ REST[n]) if PAR[n] else REST[n].copy() for n in DEF}
log('deform bones', len(DEF))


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
stop = bpy.data.actions.get('Stop')
set_action(stop)
base_pose = sample([0])[0]                     # the rig's neutral stance: the authored clips start from it
for src, name in BAKE.items():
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
for b in bones:
    if b.name not in DEF:
        b.use_deform = False
for act in list(bpy.data.actions):
    bpy.data.actions.remove(act)

# the walk is played in place: take out any drift of the hips over the cycle (the app moves the person)
walk = baked['Walk']
hip = 'mixamorig:Hips'
drift = walk[-1][hip].translation - walk[0][hip].translation
drift.z = 0
if drift.length > 1e-4:
    for i, p in enumerate(walk):
        k = i / (len(walk) - 1)
        for n in DEF:
            if PAR[n] is None:
                p[n] = Matrix.Translation(-drift * k) @ p[n]
log('walk drift removed', tuple(round(v, 4) for v in drift))


def write_action(name, poses, loop=True):
    """Key a list of armature-space poses (one per frame) as a new action on the deform bones."""
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    set_action(act)
    prev = {}
    for i, pose in enumerate(poses):
        basis = to_basis(pose)
        f = i + 1
        for n in DEF:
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

meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm]
for ob in [o for o in bpy.data.objects if o.type == 'CURVE']:          # the tufts of hair: curves on the head bone
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
    hair = bpy.data.objects.new(ob.name.replace('.', '_') + '_mesh', me)
    scene.collection.objects.link(hair)
    mw = ob.matrix_world.copy()
    bpy.data.objects.remove(ob, do_unlink=True)
    hair.parent = arm
    hair.matrix_world = mw
    vg = hair.vertex_groups.new(name='mixamorig:Head')
    vg.add(range(len(me.vertices)), 1.0, 'REPLACE')
    hair.modifiers.new('Armature', 'ARMATURE').object = arm
    meshes.append(hair)

for ob in meshes:
    if ob.data.shape_keys:        # the body's one shape ("Key 1", driven by a face control, at 0): keep the basis
        ob.shape_key_clear()
    for m in list(ob.modifiers):
        if m.type == 'SUBSURF' and ob.name not in SMOOTH:
            ob.modifiers.remove(m)
    if ob.name in SMOOTH:
        for m in [m for m in ob.modifiers if m.type in ('SUBSURF', 'WEIGHTED_NORMAL')]:
            with_ctx(ob, bpy.ops.object.modifier_apply, modifier=m.name)
    for m in ob.modifiers:
        if m.type == 'ARMATURE':
            m.object = arm

# the overalls get their own material over a grey copy of the texture, so a tint gives each person their colour
body_mat = bpy.data.materials['Material']
uni = body_mat.copy()
uni.name = 'Uniform'
src_img = next(n.image for n in uni.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'BaseColor' in n.image.name)
w, h = src_img.size
px = list(src_img.pixels[:])
lum = [0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2] for i in range(0, len(px), 4)]
# the denim's own brightness, sampled where the overalls' UVs land, maps to a light grey: the tint then reads clearly
samples = []
for ob in meshes:
    if ob.name in UNIFORM and ob.data.uv_layers:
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
        if ob.name in UNIFORM and slot.material == body_mat:
            slot.material = uni
        elif slot.material and slot.material.name.startswith('Glass'):
            slot.material = lens

body = next(o for o in meshes if o.name == 'body_low.001')
with bpy.context.temp_override(object=body, active_object=body, selected_objects=meshes, selected_editable_objects=meshes):
    bpy.ops.object.join()
body.name = 'Minion_mesh'
tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
log('mesh', body.name, 'triangles', tris, 'materials', [s.material.name for s in body.material_slots])

# how tall the model is (rest pose, hair included) -> the scale the app shows it at
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
ev = body.evaluated_get(dg)
zs = [(body.matrix_world @ v.co).z for v in ev.data.vertices]
z0, z1 = min(zs), max(zs)
S = HEIGHT / (z1 - z0)
# the underside of the round body (what rests on a seat): the lowest point the hips and spine carry, legs left out
gi = {g.index: g.name for g in body.vertex_groups}
trunk = [v.co.z for v in body.data.vertices
         if v.groups and gi.get(max(v.groups, key=lambda e: e.weight).group, '').startswith(('mixamorig:Hips', 'mixamorig:Spine'))]
bottom = (body.matrix_world @ Vector((0, 0, min(trunk)))).z if trunk else z0
log('rest height', round(z1 - z0, 4), 'feet', round(z0, 4), 'seat contact', round(bottom, 4), '-> scale', round(S, 3))

# 4. ---------------------------------------------------------------- the office's own clips
arm.data.pose_position = 'POSE'
rig = minion_clips.Rig(DEF, PAR, REL, REST, base_pose)
hip_drop = base_pose['mixamorig:Hips'].translation.z - REST['mixamorig:Hips'].translation.z   # the stance's hips vs rest
clips = minion_clips.author(rig, seat=SEAT / S, bottom=bottom + hip_drop, fps=FPS)
write_action('Walk', walk)
write_action('Cheer', baked['Cheer'])
for name, poses in clips.items():
    write_action(name, poses)
set_action(None)
for pb in arm.pose.bones:
    pb.matrix_basis = Matrix.Identity(4)

# how fast the walk clip walks: the planted foot's speed backwards while it is lowest (m/s, at the shown scale)
foot = 'mixamorig:LeftToeBase'
fz = [p[foot].translation.z for p in walk]
low = min(fz) + 0.15 * (max(fz) - min(fz))
v = [abs(walk[i + 1][foot].translation.y - walk[i][foot].translation.y) * FPS for i in range(len(walk) - 1) if fz[i] <= low and fz[i + 1] <= low]
walk_speed = (sum(v) / len(v) if v else 0.3) * S
log('walk speed', round(walk_speed, 3), 'm/s from', len(v), 'planted frames')

sit_lift = SEAT - (bottom + hip_drop) * S       # how far sitting raises the body (and the name tag above it), metres
META = {'height': HEIGHT, 'walkSpeed': round(walk_speed, 3), 'sitLift': round(sit_lift, 3)}
log('extras', META)

if SAVE:
    bpy.ops.wm.save_as_mainfile(filepath=SAVE, compress=True)
    log('saved', SAVE)

# 5. ---------------------------------------------------------------- export
def clean_glb(path, meta):
    """Drop every glTF extras the file brought along (BlenderKit's asset record, add-on settings) and write ours on
    the scene: the app reads gltf.scene.userData.height / walkSpeed / sitLift."""
    with open(path, 'rb') as f:
        data = f.read()
    n = struct.unpack('<I', data[12:16])[0]
    doc = json.loads(data[20:20 + n])
    rest = data[20 + n:]

    def strip(o):
        if isinstance(o, dict):
            o.pop('extras', None)
            for v in o.values():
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
              export_optimize_animation_size=True, export_anim_single_armature=True, export_reset_pose_bones=True,
              export_rest_position_armature=True, export_morph=False, export_draco_mesh_compression_enable=False)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    dropped = [k for k in kw if k not in props]
    for k in dropped:
        kw.pop(k)
    if dropped:
        log('export options this Blender lacks:', dropped)
    bpy.ops.export_scene.gltf(**kw)
    clean_glb(OUT, META)
    log('exported', OUT, os.path.getsize(OUT) // 1024, 'KB')
