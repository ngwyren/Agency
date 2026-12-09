"""Ghép nhân vật xuất từ DAZ Studio vào office.blend.

Đặt file vào thư mục  blender/daz/  với tên trùng tên nhân vật:
    Tommy, CJ, Niko, Franklin, Jason, Trevor, You   (tư thế ngồi gõ phím)
    Michael                                     (tư thế đứng)
Mỗi người một file .fbx hoặc .obj (kèm thư mục texture). Ví dụ: daz/CJ.fbx, daz/Tommy/Tommy.obj

Chạy:  python daz_import.py [--render] [--preview]
Script tự đổi đơn vị (DAZ dùng cm), xoay người quay vào bàn, đặt lưng sát lưng ghế,
rồi lưu office.blend (và render nếu có --render).
"""
import bpy, os, sys, glob, math
from mathutils import Vector

OUT = os.path.dirname(os.path.abspath(__file__))
DAZ = os.path.join(OUT, 'daz')
bpy.ops.wm.open_mainfile(filepath=os.path.join(OUT, 'office.blend'))
S = bpy.context.scene

def find_file(name):
    for ext in ('fbx', 'obj', 'glb', 'gltf', 'dae'):
        hits = glob.glob(os.path.join(DAZ, f'{name}.{ext}')) + glob.glob(os.path.join(DAZ, name, f'*.{ext}'))
        if hits: return hits[0]

def do_import(path):
    before = set(bpy.data.objects)
    ext = path.rsplit('.', 1)[1].lower()
    if ext == 'fbx': bpy.ops.import_scene.fbx(filepath=path, use_anim=False)
    elif ext == 'obj': bpy.ops.wm.obj_import(filepath=path)
    elif ext in ('glb', 'gltf'): bpy.ops.import_scene.gltf(filepath=path)
    elif ext == 'dae': bpy.ops.wm.collada_import(filepath=path)
    return [o for o in bpy.data.objects if o not in before]

def world_bbox(objs):
    pts = [o.matrix_world @ Vector(c) for o in objs if o.type == 'MESH' for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi

placed = []
for marker in [o for o in bpy.data.objects if o.name.startswith(('SEAT_', 'STAND_'))]:
    name = marker.name.split('_', 1)[1]
    path = find_file(name)
    if not path:
        print(f'-- {name}: chưa có file trong daz/'); continue
    objs = do_import(path)
    roots = [o for o in objs if o.parent is None]
    bpy.ops.object.empty_add(location=(0, 0, 0)); rig = bpy.context.object; rig.name = f'PERSON_{name}'
    for o in roots: o.parent = rig
    bpy.context.view_layer.update()
    lo, hi = world_bbox(objs)
    h = hi.z - lo.z
    s = .01 if h > 20 else 1.0                       # DAZ exports in centimetres
    rig.scale = (s, s, s); bpy.context.view_layer.update()
    lo, hi = world_bbox(objs)
    # DAZ figures face +Z in DAZ = -Y in Blender after import; seats face +Y locally, so turn 180°
    seated = marker.name.startswith('SEAT_')
    rig.rotation_euler[2] = marker.rotation_euler[2] + math.pi
    bpy.context.view_layer.update()
    lo, hi = world_bbox(objs)
    cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
    rig.location.x += marker.location.x - cx
    rig.location.y += marker.location.y - cy
    rig.location.z += .04 - lo.z                     # feet on the floor finish (its top is z = 0.04)
    if seated:                                       # push the figure back so the hips sit on the chair
        rz = marker.rotation_euler[2]
        depth = (hi - lo).y if abs(math.sin(rz)) < .5 else (hi - lo).x
        back = depth / 2 - .25
        rig.location.x -= -math.sin(rz) * back
        rig.location.y -= math.cos(rz) * back
    for o in objs:
        if o.type == 'MESH':
            for p in o.data.polygons: p.use_smooth = True
    placed.append(name); print(f'OK {name}: {os.path.basename(path)}  (cao {h * s:.2f} m)')

bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'office.blend'))
print('Đã ghép:', ', '.join(placed) or 'chưa có ai')
if '--render' in sys.argv:
    if '--preview' in sys.argv:
        S.cycles.samples = 24; S.render.resolution_x, S.render.resolution_y = 1000, 750
    S.render.filepath = os.path.join(OUT, 'office-render-people.png')
    bpy.ops.render.render(write_still=True); print('DONE', S.render.filepath)
