"""Tạo file giao cho người dùng: DMC-Office.blend (đã tối ưu, mở ra là thấy như ảnh render).

- Không sửa office.blend; đọc nó rồi lưu ra file mới.
- Xoá dữ liệu thừa, thu texture lớn về tối đa 2048 px, ảnh không trong suốt chuyển sang JPEG.
- Mở file là vào góc camera, chế độ Material Preview dùng đèn của cảnh (Z -> Rendered để ra đúng chất Cycles), ưu tiên GPU.

Chạy:  python make_delivery.py [--max 2048]
"""
import bpy, os, sys, tempfile
import numpy as np

OUT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(OUT, 'office.blend')
DST = os.path.join(OUT, 'DMC-Office.blend')
MAX = int(sys.argv[sys.argv.index('--max') + 1]) if '--max' in sys.argv else 2048

bpy.ops.wm.open_mainfile(filepath=SRC)
S = bpy.context.scene

def mb(n): return f'{n / 1e6:.1f} MB'
def packed_total(): return sum(im.packed_file.size for im in bpy.data.images if im.packed_file)

# 1. orphan data (e.g. images with 0 users)
bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
before = packed_total()

# 2. textures. Small props (< 0.6 m) get at most 1024 px, everything else at most MAX px.
#    Keep PNG only when a material really uses the image's alpha; everything else becomes JPEG.
from collections import defaultdict
def images_in(tree, seen):
    for n in tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image: yield n
        if n.type == 'GROUP' and n.node_tree and n.node_tree.name not in seen:
            seen.add(n.node_tree.name); yield from images_in(n.node_tree, seen)
img_objs, alpha_used = defaultdict(list), set()
mat_objs = defaultdict(list)
for o in bpy.data.objects:
    if o.type == 'MESH':
        for sl in o.material_slots:
            if sl.material: mat_objs[sl.material.name].append(o)
for m in bpy.data.materials:
    if not m.node_tree: continue
    for n in images_in(m.node_tree, set()):
        img_objs[n.image.name] += mat_objs[m.name]
        if n.outputs['Alpha'].is_linked: alpha_used.add(n.image.name)
for ng in bpy.data.node_groups:                       # alpha wired inside node groups too
    for n in ng.nodes:
        if n.type == 'TEX_IMAGE' and n.image and n.outputs['Alpha'].is_linked: alpha_used.add(n.image.name)

tmp = tempfile.mkdtemp(prefix='dmc_tex_')
scaled = to_jpeg = kept_png = skipped = 0
for i, im in enumerate(list(bpy.data.images)):
    if not im.packed_file or im.source != 'FILE':
        skipped += 1; continue                        # UDIM tiles, generated images
    try:
        w, h = im.size
        if not w or not h:
            skipped += 1; continue
        biggest = max((max(o.dimensions) for o in img_objs.get(im.name, [])), default=1.)
        cap = 1024 if biggest < .6 else MAX
        if max(w, h) > cap:
            f = cap / max(w, h); im.scale(max(1, round(w * f)), max(1, round(h * f))); scaled += 1
        alpha = im.name in alpha_used and im.channels == 4
        if alpha:                                     # wired, but is any pixel actually transparent?
            px = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32); im.pixels.foreach_get(px)
            alpha = bool((px[3::4] < .995).any())
        fmt, ext = ('PNG', 'png') if alpha else ('JPEG', 'jpg')
        path = os.path.join(tmp, f'{i:04d}.{ext}')
        im.file_format = fmt
        im.save(filepath=path, quality=90)
        if os.path.exists(path):
            if im.packed_file: im.unpack(method='REMOVE')
            im.filepath_raw = path
            im.pack()
            im.filepath_raw = f'//textures/{bpy.path.clean_name(im.name)}.{ext}'
        if fmt == 'JPEG': to_jpeg += 1
        else: kept_png += 1
    except Exception as e:
        print('skip', im.name, e); skipped += 1

after = packed_total()
print(f'textures: {mb(before)} -> {mb(after)}  (scaled {scaled}, jpeg {to_jpeg}, png kept {kept_png}, skipped {skipped})')

# 3. open ready to look at: camera view, Rendered shading, clean overlays
for scr in bpy.data.screens:
    for area in scr.areas:
        if area.type != 'VIEW_3D': continue
        sp = area.spaces.active
        # Blender always reopens 'RENDERED' viewports as Solid, so open in Material Preview (EEVEE, real time)
        # lit by the scene's own sun, fill light and world; Z -> Rendered switches to the exact Cycles look.
        sp.shading.type = 'MATERIAL'
        sp.shading.use_scene_lights = True
        sp.shading.use_scene_world = True
        sp.overlay.show_extras = False          # hide empties (seat markers), lights, camera gizmo
        sp.overlay.show_floor = False
        sp.overlay.show_axis_x = sp.overlay.show_axis_y = False
        sp.overlay.show_look_dev = False         # no HDRI preview balls in the corner (Shading workspace)
        if sp.region_3d:
            sp.region_3d.view_perspective = 'CAMERA'
            sp.region_3d.view_camera_zoom = 14        # camera frame fills most of the view (0 = half the width)
            sp.region_3d.view_camera_offset = (0., 0.)
for attr, val in (('use_raytracing', True), ('use_fast_gi', True), ('use_shadows', True)):
    try: setattr(S.eevee, attr, val)              # nicer real-time preview; names differ between versions
    except Exception: pass
S.cycles.device = 'GPU'                         # Cycles uses the CPU if no GPU is enabled in Preferences
S.cycles.preview_samples = S.cycles.samples     # live Rendered view converges to the same quality as the final render
S.cycles.use_preview_denoising = True
S.cycles.preview_denoising_start_sample = 1     # denoised from the first pass, then keeps refining
if S.camera: S.camera.data.passepartout_alpha = 1.0   # opaque border: the live Cycles view renders only inside the camera frame

# 4. Blender always opens Rendered views as Solid. This small script (open_rendered.py, visible in the
#    Text Editor) switches the view to Rendered when the file opens, after the user clicks "Allow Execution".
SCRIPT = os.path.join(OUT, 'open_rendered.py')
if os.path.exists(SCRIPT):
    t = bpy.data.texts.get('open_rendered.py') or bpy.data.texts.new('open_rendered.py')
    with open(SCRIPT, encoding='utf-8') as f: t.from_string(f.read())
    t.use_module = True                         # "Register": runs when the file is loaded (if allowed)
    print('embedded', t.name)

bpy.ops.wm.save_as_mainfile(filepath=DST, compress=True, copy=True)
print('saved', DST, mb(os.path.getsize(DST)), '(source', mb(os.path.getsize(SRC)) + ')')
