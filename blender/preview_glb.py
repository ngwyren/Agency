"""Render a character GLB's clips for a look (Cycles on the CPU: works with no GPU).

  blender -b --factory-startup --python-exit-code 1 --python preview_glb.py -- staff.glb out_dir "Walk:1,12,23" "Sit:1" ...

Each "Clip:frame,frame" renders those frames of that animation to out_dir/<Clip>_<frame>.png, seen from the front
three-quarters with a chair-height marker beside it (the seat top, 0.485 m).
"""
import math
import os
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
glb, out, wants = os.path.abspath(argv[0]), os.path.abspath(argv[1]), argv[2:]
view = os.environ.get('VIEW', 'front')
os.makedirs(out, exist_ok=True)
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=glb)
scene = bpy.context.scene
arm = next(o for o in scene.objects if o.type == 'ARMATURE')
print('extras', {k: scene[k] for k in scene.keys() if not k.startswith('_')})
# shown at its height, as the app shows it (scene extras "height", metres; the rest pose's bounds, hair included)
mesh = [o for o in scene.objects if o.type == 'MESH' and o.parent == arm]   # (the importer adds an icosphere to draw bones)
arm.data.pose_position = 'REST'
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
zs = [(o.matrix_world @ v.co).z for o in mesh for v in o.evaluated_get(dg).data.vertices]
k = float(scene.get('height', 0) or 0) / (max(zs) - min(zs)) if scene.get('height') else 1
arm.scale = [s * k for s in arm.scale]
arm.location.z -= min(zs) * k
arm.data.pose_position = 'POSE'
print('shown at scale', round(k, 3))

# floor, a seat-height box beside the character, light
bpy.ops.mesh.primitive_plane_add(size=6)
stool = os.environ.get('STOOL') == '1'      # STOOL=1: the seat box goes under the character, as a chair would
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.1, 0.485 / 2) if stool else (0.6, 0.45, 0.485 / 2))
seat = bpy.context.object
seat.scale = (0.4, 0.4, 0.485)
cam_data = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
d = {'front': Vector((1.0, -2.0, 1.15)), 'side': Vector((2.2, 0.05, 0.8)), 'back': Vector((-0.9, 2.0, 1.2))}[view]
cam.location = d
cam.rotation_euler = (Vector((0.1, 0, 0.58)) - d).to_track_quat('-Z', 'Y').to_euler()
cam_data.lens = 50
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 3.5
sun.rotation_euler = (math.radians(50), 0, math.radians(30))
scene.collection.objects.link(sun)
scene.world = scene.world or bpy.data.worlds.new('w')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.8
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 12
scene.cycles.use_denoising = False
scene.render.resolution_x, scene.render.resolution_y = 300, 380
ad = arm.animation_data
acts = {a.name: a for a in bpy.data.actions}
print('actions', sorted(acts))
for t in list(ad.nla_tracks) if ad else []:
    ad.nla_tracks.remove(t)
for w in wants:
    name, fr = w.split(':')
    act = next((a for k, a in acts.items() if k == name or k.startswith(name + '_') or k.endswith('_' + name)), None)
    if act is None:
        print('no clip', name)
        continue
    ad.action = act
    if getattr(ad, 'action_slot', None) is None and act.slots:
        ad.action_slot = act.slots[0]
    for f in fr.split(','):
        scene.frame_set(int(f))
        scene.render.filepath = os.path.join(out, f'{name}_{int(f):03d}.png')
        bpy.ops.render.render(write_still=True)
print('done')
