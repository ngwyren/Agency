"""Xuất office.blend ra office.glb cho trình xem web. Chạy: python export_glb.py"""
import bpy, os
OUT = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.open_mainfile(filepath=os.path.join(OUT, 'office.blend'))
# text objects -> meshes so they survive glTF export
for o in list(bpy.data.objects):
    if o.type in ('FONT', 'CURVE'):
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.convert(target='MESH')
# keep only meshes
for o in list(bpy.data.objects):
    if o.type != 'MESH': bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'office.glb'), export_format='GLB',
                          export_apply=True, export_yup=True, export_cameras=False, export_lights=False,
                          export_draco_mesh_compression_enable=False)
# also write a glTF JSON with the binary buffer embedded (for hosts that cannot serve .glb)
import json, struct, base64
raw = open(os.path.join(OUT, 'office.glb'), 'rb').read()
jl = struct.unpack_from('<I', raw, 12)[0]; gj = json.loads(raw[20:20 + jl])
bl = struct.unpack_from('<I', raw, 20 + jl)[0]; bin_ = raw[28 + jl:28 + jl + bl]
gj['buffers'][0]['uri'] = 'data:application/octet-stream;base64,' + base64.b64encode(bin_).decode()
json.dump(gj, open(os.path.join(OUT, 'office-model.json'), 'w'), separators=(',', ':'))
print('GLB', len(raw), 'JSON', os.path.getsize(os.path.join(OUT, 'office-model.json')))
