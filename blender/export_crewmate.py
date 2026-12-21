"""Turn the BlenderKit crewmate ("Among us character", by DI BY) into the office's staff character (app/scene/staff.glb).

Run it on the downloaded file, with the file's scripts switched off:
  blender -b --factory-startup --disable-autoexec amongus.blend --python-exit-code 1 \
          --python /abs/path/blender/export_crewmate.py -- /abs/path/staff.glb [--save /abs/path/prepared.blend] \
          [--report /abs/path/report.json] [--studio]

What it does, in order:
  1. renames the rig's bones to the Minions' (mixamorig:Hips, Spine, LeftUpLeg, LeftHand...), so the app's walk, seat
     fitting, typing and feelings find them: the pelvis is Hips, the neck (which carries the whole bean) is Spine, the
     dome with the visor is HeadTop (not Head: the app nods a Head, and this one folds the skin past 10 degrees). It adds
     bones that carry no skin: a foot and toe under each leg (the walk plants them) and an upper arm and forearm on each
     side, from inside the body to where the model's floating hand was, so the app's typing IK still has arms to pose
  2. applies subdivision to both meshes (2,080 quads by default, 8,320 for the white studio),
     keeping the two shape keys (SAD, ANGRY: the app shows
     them as moods), joins them into one mesh, removes the two floating hands (a crewmate has none: their bones stay,
     with no skin), checks the mesh is quads only and one closed piece, and evens out the weights of the hip crease (as
     modelled, a leg turned out along a seat folded the skin where it meets the body) and hands the lower half of the
     backpack to the hips (a body leaning back pressed its bottom edge into them)
  3. materials: the studio uses white porcelain and a tinted lens. Otherwise the red leather becomes "BodyColor", a light grey copy of the leather (1k maps, tiled as modelled) that the
     app tints with each person's colour; the visor glass and the rim around it become plain glTF materials
  4. writes the clips (crew_clips.py) and checks every frame of every clip, and the turns the app lays over them, for
     folded skin: two neighbouring faces that face the same way at rest must not face apart
  5. exports a GLB, +Y up, no compression, with the scene extras the app reads (height, walkSpeed, sitLift, seat, face,
     and bend: the app bends this body's back half as far as a Minion's for a feeling, and turns it at most 0.22 to look)

The model is paid BlenderKit content and the character is Innersloth's: the GLB goes into the private artifact only,
never into the public repository.
"""
import json
import math
import os
import struct
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import crew_clips  # noqa: E402
import minion_clips  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(argv[0]) if argv and not argv[0].startswith('--') else None
SAVE = os.path.abspath(argv[argv.index('--save') + 1]) if '--save' in argv else None
REPORT = os.path.abspath(argv[argv.index('--report') + 1]) if '--report' in argv else None

SEAT = 0.485     # metres: the top of the office's desk chair seat
FPS = 24
HEIGHT = 0.92    # metres, standing: seated, the visor still clears the desk; and between the arms of a desk chair the bean fits
TEX = 1024       # the leather maps, tiled 2.5 times over the body as modelled
M = 'mixamorig:'
STUDIO = '--studio' in argv
SUBDIV = 2 if STUDIO else 1  # The source cage's full Catmull-Clark surface for close-ups.
RENAME = {
    'Bone': M + 'Root', 'spine': M + 'Hips', 'neck': M + 'Spine', 'head': M + 'HeadTop', 'mask': 'Visor',
    'backbag': 'Backpack',
    'WAist.L': M + 'LeftHipJoint', 'upleg.L': M + 'LeftUpLeg', 'lowleg.L': M + 'LeftLeg',
    'WAist.R': M + 'RightHipJoint', 'upleg.R': M + 'RightUpLeg', 'lowleg.R': M + 'RightLeg',
}
for s, side in (('.L', 'Left'), ('.R', 'Right')):
    RENAME.update({'hand' + s: M + side + 'Hand', 'thump1' + s: M + side + 'HandThumb1', 'thump2' + s: M + side + 'HandThumb2',
                   'mid1' + s: M + side + 'HandMiddle1', 'mid2' + s: M + side + 'HandMiddle2',
                   'pinky1' + s: M + side + 'HandPinky1', 'pinky2' + s: M + side + 'HandPinky2'})

scene = bpy.context.scene
scene.render.fps = FPS
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
report = {'source': os.path.basename(bpy.data.filepath)}


def log(*a):
    print('[crew]', *a, flush=True)


def with_ctx(ob, op, **kw):
    with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob], selected_editable_objects=[ob]):
        return op(**kw)


# 1. ---------------------------------------------------------------- the rig
for ob in [o for o in bpy.data.objects if o.type not in ('ARMATURE', 'MESH')]:
    for ch in ob.children:
        mw = ch.matrix_world.copy()
        ch.parent = None
        ch.matrix_world = mw
    bpy.data.objects.remove(ob, do_unlink=True)
arm.matrix_world = Matrix.Identity(4)
if arm.animation_data:
    arm.animation_data_clear()
for act in list(bpy.data.actions):
    bpy.data.actions.remove(act)
for b in arm.data.bones:                    # renaming a bone renames the meshes' vertex groups with it
    if b.name in RENAME:
        b.name = RENAME[b.name]
missing = [n for n in RENAME.values() if n not in arm.data.bones]
if missing:
    raise SystemExit('bones not found: %s' % missing)

bpy.context.view_layer.objects.active = arm
arm.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones


def bone(name, head, tail, parent):
    e = eb.new(name)
    e.head, e.tail, e.parent, e.use_connect, e.roll = Vector(head), Vector(tail), eb[parent], False, 0
    e.use_deform = True
    return e


for side, sx in (('Left', 1), ('Right', -1)):
    leg = eb[M + side + 'Leg']
    ankle = leg.tail.copy()
    bone(M + side + 'Foot', ankle, ankle + Vector((0, -0.06, 0)), M + side + 'Leg')
    bone(M + side + 'ToeBase', ankle + Vector((0, -0.06, 0)), ankle + Vector((0, -0.09, 0)), M + side + 'Foot')
    hand = eb[M + side + 'Hand']
    wrist = hand.head.copy()
    shoulder = Vector((sx * 0.07, 0.0, 0.40))
    elbow = Vector((sx * 0.15, 0.01, 0.35))
    bone(M + side + 'Arm', shoulder, elbow, M + 'Spine')
    bone(M + side + 'ForeArm', elbow, wrist, M + side + 'Arm')
    hand.use_connect = False
    hand.parent = eb[M + side + 'ForeArm']
bpy.ops.object.mode_set(mode='OBJECT')
for pb in arm.pose.bones:
    for c in list(pb.constraints):
        pb.constraints.remove(c)
    pb.rotation_mode = 'QUATERNION'
    pb.matrix_basis = Matrix.Identity(4)
for ob in meshes:                            # the source's own vertex groups on the visor and backpack keep their names
    for g in ob.vertex_groups:
        if g.name not in arm.data.bones:
            log('vertex group without a bone', ob.name, g.name)

bones = arm.data.bones
order = []


def _walk(b):
    order.append(b.name)
    for c in b.children:
        _walk(c)


for b in bones:
    if b.parent is None:
        _walk(b)
DEF = [n for n in order if bones[n].use_deform]
PAR = {n: (bones[n].parent.name if bones[n].parent else None) for n in DEF}
REST = {n: bones[n].matrix_local.copy() for n in DEF}
REL = {n: (REST[PAR[n]].inverted() @ REST[n]) if PAR[n] else REST[n].copy() for n in DEF}
log('bones', len(DEF))


# 2. ---------------------------------------------------------------- meshes
def apply_subsurf(ob):
    """Apply every modifier but the rig, keeping each shape key: Blender will not apply a modifier to a mesh with shape
    keys, so each key is applied on a copy of the mesh that holds it as its own points, then put back."""
    keys = [k.name for k in ob.data.shape_keys.key_blocks] if ob.data.shape_keys else []
    shapes = {}
    for key in keys[1:]:
        c = ob.copy()
        c.data = ob.data.copy()
        scene.collection.objects.link(c)
        co = [0.0] * (3 * len(c.data.vertices))
        c.data.shape_keys.key_blocks[key].data.foreach_get('co', co)
        c.shape_key_clear()
        c.data.vertices.foreach_set('co', co)
        c.data.update()
        for m in [m for m in c.modifiers if m.type != 'ARMATURE']:
            with_ctx(c, bpy.ops.object.modifier_apply, modifier=m.name)
        co = [0.0] * (3 * len(c.data.vertices))
        c.data.vertices.foreach_get('co', co)
        shapes[key] = co
        bpy.data.objects.remove(c, do_unlink=True)
    if keys:
        co = [0.0] * (3 * len(ob.data.vertices))
        ob.data.shape_keys.key_blocks[keys[0]].data.foreach_get('co', co)
        ob.shape_key_clear()
        ob.data.vertices.foreach_set('co', co)
        ob.data.update()
    for m in [m for m in ob.modifiers if m.type != 'ARMATURE']:
        with_ctx(ob, bpy.ops.object.modifier_apply, modifier=m.name)
    for m in ob.modifiers:
        m.object = arm
    if keys:
        ob.shape_key_add(name='Basis', from_mix=False)
        for key, co in shapes.items():
            if len(co) != 3 * len(ob.data.vertices):
                raise SystemExit('shape %s no longer matches %s' % (key, ob.name))
            k = ob.shape_key_add(name=key, from_mix=False)
            k.data.foreach_set('co', co)
            k.value = 0.0


for ob in meshes:
    for m in ob.modifiers:
        if m.type == 'SUBSURF':
            m.levels = m.render_levels = SUBDIV
    ren = ob.data.uv_layers.active_render or ob.data.uv_layers.active
    for uv in [u for u in ob.data.uv_layers if u.name != ren.name]:   # the material reads one UV map
        ob.data.uv_layers.remove(uv)
    apply_subsurf(ob)
    log('mesh', ob.name, 'vertices', len(ob.data.vertices), 'faces', len(ob.data.polygons),
        'shapes', [k.name for k in ob.data.shape_keys.key_blocks] if ob.data.shape_keys else None)


# 3. ---------------------------------------------------------------- materials
def leather():
    def image_of(mat, word):
        return next(n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and word in n.image.name)


    red = bpy.data.materials['red']
    diff, rough, norm = (image_of(red, w) for w in ('diffuse', 'roughness', 'normal'))
    for img in (diff, rough, norm):
        img.scale(TEX, TEX)
    px = np.array(diff.pixels[:]).reshape(-1, 4)
    lum = px[:, :3] @ np.array([0.2126, 0.7152, 0.0722])
    gain = 0.8 / max(float(np.median(lum)), 1e-3)      # the leather's grain around a light grey: the tint reads clearly
    grey = np.clip(lum * gain, 0, 1)
    base = bpy.data.images.new('body_grey', TEX, TEX)
    base.pixels[:] = np.column_stack([grey, grey, grey, np.ones_like(grey)]).ravel().tolist()
    for img in (base, rough, norm):
        img.pack()
    log('leather grey gain', round(gain, 2))

    body = bpy.data.materials.new('BodyColor')
    body.use_nodes = True
    nt = body.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    uvn = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (2.5, 2.5, 2.5)
    nt.links.new(uvn.outputs['UV'], mp.inputs['Vector'])
    for img, sock, cs in ((base, 'Base Color', 'sRGB'), (rough, 'Roughness', 'Non-Color'), (norm, None, 'Non-Color')):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img
        img.colorspace_settings.name = cs
        nt.links.new(mp.outputs['Vector'], t.inputs['Vector'])
        if sock:
            nt.links.new(t.outputs['Color'], bsdf.inputs[sock])
        else:
            nm = nt.nodes.new('ShaderNodeNormalMap')
            nm.inputs['Strength'].default_value = 0.6
            nt.links.new(t.outputs['Color'], nm.inputs['Color'])
            nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    bsdf.inputs['Metallic'].default_value = 0.0
    rough.name, norm.name = 'leather_roughness', 'leather_normal'
    return body


def plain(name, color, rough_v, metal):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    p.inputs['Base Color'].default_value = (*color, 1.0)
    p.inputs['Roughness'].default_value = rough_v
    p.inputs['Metallic'].default_value = metal
    return m


body = plain('BodyColor', (1, 1, 1), 0.53, 0.0) if STUDIO else leather()
visor = plain('Visor', (0.36, 0.62, 0.76), 0.1, 0.0)      # the crewmate's pale blue glass, opaque and glossy
rim = plain('VisorRim', (1, 1, 1), 0.32, 0.0) if STUDIO else plain('VisorRim', (0.42, 0.44, 0.47), 0.35, 0.8)
for ob in meshes:
    for slot in ob.material_slots:
        n = slot.material.name if slot.material else ''
        slot.material = body if n == 'red' else visor if n.startswith('glass') else rim if n == 'contour' else slot.material

main = next(o for o in meshes if o.name.startswith('CHARA'))
with bpy.context.temp_override(object=main, active_object=main, selected_objects=meshes, selected_editable_objects=meshes):
    bpy.ops.object.join()
main.name = 'Crewmate_mesh'
mesh = main.data
mesh.name = 'Crewmate_mesh'
log('joined', main.name, 'vertices', len(mesh.vertices), 'triangles', sum(len(p.vertices) - 2 for p in mesh.polygons),
    'materials', [s.material.name for s in main.material_slots], 'shapes', [k.name for k in mesh.shape_keys.key_blocks])

# no hands: a crewmate has none, so the two floating gloves this model gives it go. Each is a piece of its own (the body
# never touches them), so the body is left as it was: one closed piece. Their bones stay, carrying no skin: the app's
# typing, chair and feelings code still poses them, unseen.
import bmesh  # noqa: E402


def drop_hands():
    gi = {g.index: g.name for g in main.vertex_groups}
    domv = [gi.get(max(v.groups, key=lambda e: e.weight).group, '') if v.groups else '' for v in mesh.vertices]
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    seen, gone, kept = set(), [], 0
    for v in bm.verts:
        if v.index in seen:
            continue
        piece, stack = [], [v]
        seen.add(v.index)
        while stack:
            x = stack.pop()
            piece.append(x)
            for e in x.link_edges:
                o = e.other_vert(x)
                if o.index not in seen:
                    seen.add(o.index)
                    stack.append(o)
        if sum('Hand' in domv[x.index] for x in piece) > 0.9 * len(piece):
            gone += piece
        else:
            kept += 1
    bmesh.ops.delete(bm, geom=gone, context='VERTS')
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    log('hands removed:', len(gone), 'vertices;', kept, 'piece(s) left')
    if kept != 1:
        raise SystemExit('expected the body alone once the hands are gone, found %d pieces' % kept)


def audit(where):
    """The mesh as it must be: quads only ("lưới 4"), one closed piece (every edge between exactly two faces)."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    sides = {}
    for f in bm.faces:
        sides[len(f.verts)] = sides.get(len(f.verts), 0) + 1
    res = {'vertices': len(bm.verts), 'faces': len(bm.faces), 'sides': sides,
           'open_edges': sum(1 for e in bm.edges if e.is_boundary),
           'nonmanifold_edges': sum(1 for e in bm.edges if not e.is_manifold and not e.is_boundary),
           'loose_vertices': sum(1 for v in bm.verts if not v.link_edges)}
    bm.free()
    log('mesh audit', where, res)
    report.setdefault('audit', {})[where] = res
    if set(sides) != {4} or res['open_edges'] or res['nonmanifold_edges'] or res['loose_vertices']:
        raise SystemExit('mesh audit failed (%s): %s' % (where, res))


drop_hands()
if STUDIO:
    # Smooth the full joined surface before glTF splits it into material primitives.
    mesh.polygons.foreach_set('use_smooth', np.ones(len(mesh.polygons), dtype=np.bool_))
    mesh.update()
audit('joined, hands removed')
log('shapes kept', [k.name for k in mesh.shape_keys.key_blocks], 'groups', len(main.vertex_groups))
report['triangles'] = sum(len(p.vertices) - 2 for p in mesh.polygons)

# the size: standing height -> scale; where the bean rests on a seat: the lowest point the hips carry (legs left out)
gi = {g.index: g.name for g in main.vertex_groups}
dom = np.array([gi.get(max(v.groups, key=lambda e: e.weight).group, '') if v.groups else '' for v in mesh.vertices])
co = np.array([v.co[:] for v in mesh.vertices])
z0, z1 = co[:, 2].min(), co[:, 2].max()
S = HEIGHT / (z1 - z0)
seatv = np.isin(dom, [M + 'Hips', M + 'LeftHipJoint', M + 'RightHipJoint'])
inner = seatv & (np.abs(co[:, 0]) < 0.12)
bottom = float(co[inner, 2].min()) if inner.any() else float(z0)
vis = co[dom == 'Visor']
eye_h = float((vis[:, 2].mean() - z0) * S) if len(vis) else 0.7 * HEIGHT
log('height', round(z1 - z0, 4), 'scale', round(S, 3), 'seat contact', round(bottom, 4), 'visor at', round(eye_h, 3), 'm')

# the creases. As modelled, the thighs' weights end in a narrow band where the legs meet the bean: a leg turned out
# along a seat (80 degrees) pinches that band into folds. The weights of the hips, hip joints and thighs are evened out
# over the lower body (each vertex keeps its share of these bones, only how it is split between them changes), so the
# bend spreads over the whole crease. Standing, nothing moves: these weights only matter once a joint turns.
ev = np.array([e.vertices[:] for e in mesh.edges])
deg = np.bincount(ev.ravel(), minlength=len(mesh.vertices)).astype(float)


quads = np.array([p.vertices[:] for p in mesh.polygons], dtype=np.int32)


def folded_quads(xyz):
    # A twisted quad can hide behind a reasonable average face normal.
    # Check both possible diagonals before the viewer triangulates it.
    points = xyz[quads]
    edges = np.roll(points, -1, axis=1) - points
    corners = np.cross(edges, np.roll(edges, -1, axis=1))
    agree = np.einsum('ijk,ijk->ij', corners[:, :2], corners[:, 2:])
    return ~(agree > 0).all(axis=1)


def relax_pack_seam():
    # Two narrow quads on the top seam are twisted even at rest. Move only
    # their corners towards their neighbours, preserving the shape key deltas.
    seam = folded_quads(co) & (dom[quads] == 'Backpack').all(axis=1)
    ids = np.unique(quads[seam])
    if not len(ids):
        return
    neighbours = np.zeros_like(co)
    np.add.at(neighbours, ev[:, 0], co[ev[:, 1]])
    np.add.at(neighbours, ev[:, 1], co[ev[:, 0]])
    offsets = .75 * (neighbours[ids] / deg[ids, None] - co[ids])
    for i, offset in zip(ids, offsets):
        delta = Vector(offset)
        mesh.vertices[i].co += delta
        for key in mesh.shape_keys.key_blocks:
            key.data[i].co += delta
        co[i] = mesh.vertices[i].co[:]
    mesh.update()
    log('pack seam', len(ids), 'vertices, maximum displacement (mm)', round(np.linalg.norm(offsets, axis=1).max() * S * 1000, 3))


relax_pack_seam()


def even_out(names, lo, hi, iters=120, k=0.6):
    """Even out how the vertices between heights lo and hi (rig units, rest) split their weight between these bones."""
    gid = {g.name: g.index for g in main.vertex_groups}
    cols = [gid[n] for n in names]
    W = np.zeros((len(mesh.vertices), len(names)))
    for v in mesh.vertices:
        for e in v.groups:
            if e.group in cols:
                W[v.index, cols.index(e.group)] = e.weight
    region = np.nonzero((co[:, 2] > lo) & (co[:, 2] < hi) & (W.sum(1) > 0))[0]
    share = W.sum(1, keepdims=True)
    for _ in range(iters):
        nb = np.zeros_like(W)
        np.add.at(nb, ev[:, 0], W[ev[:, 1]])
        np.add.at(nb, ev[:, 1], W[ev[:, 0]])
        nb /= np.maximum(deg, 1)[:, None]
        new = W.copy()
        new[region] = (1 - k) * W[region] + k * nb[region]
        tot = new.sum(1, keepdims=True)
        W = np.where(tot > 1e-9, new * share / np.maximum(tot, 1e-9), new)
    for j, n in enumerate(names):
        g = main.vertex_groups[n]
        g.remove(region.tolist())
        for i in region:
            if W[i, j] > 1e-4:
                g.add([int(i)], float(W[i, j]), 'REPLACE')
    log('weights of', [n.replace(M, '') for n in names], 'evened over', len(region), 'vertices')


# (over a band from just above the soles to the belly, and evened far: less, and seated with the app's bow and turn on top
# a few faces where the thigh meets the bean still folded past 100 degrees and some 200 were squeezed under a third)
even_out([M + 'Hips', M + 'LeftHipJoint', M + 'RightHipJoint', M + 'LeftUpLeg', M + 'RightUpLeg'], 0.02, 0.36, iters=500, k=0.7)


# the backpack's lower edge. Its weight is the backpack bone's (which rides the Spine) down to its last row, so a body
# leaning back (a stretch, 0.12) pressed that edge into the hips below it and two faces there folded past 100 degrees.
# Below the backpack's middle its weight goes over to the hips, gradually (all the hips' at its lowest point, 0.16, all its
# own from 0.30 up, smoothly between): the bottom of the pack now stays with the hips and the bend spreads over its height.
def backpack_to_hips(lo, hi):
    bp, hp = main.vertex_groups['Backpack'], main.vertex_groups[M + 'Hips']
    n = 0
    for v in mesh.vertices:
        w = next((e.weight for e in v.groups if e.group == bp.index), 0.0)
        if w <= 0 or v.co.z >= hi:
            continue
        t = max(0.0, (v.co.z - lo) / (hi - lo))
        give = w * (1 - t * t * (3 - 2 * t))
        h = next((e.weight for e in v.groups if e.group == hp.index), 0.0)
        bp.add([v.index], w - give, 'REPLACE')
        hp.add([v.index], h + give, 'REPLACE')
        n += 1
    log('backpack weight handed to the hips below', hi, 'over', n, 'vertices')


backpack_to_hips(0.16, 0.30)

if STUDIO:
    # Each of these helpers stays fixed with respect to its parent in every
    # clip. Combine identical transforms before the four-joint glTF limit,
    # otherwise the least important influence can jump across a face.
    for name in (M+'LeftHipJoint', M+'RightHipJoint', 'Visor', 'Backpack'):
        group = main.vertex_groups[name]
        parent = main.vertex_groups[PAR[name]]
        for v in mesh.vertices:
            weight = next((e.weight for e in v.groups if e.group == group.index), 0.)
            if weight:
                parent.add([v.index], weight, 'ADD')
        group.remove(list(range(len(mesh.vertices))))
    # Fade the head's residual weight out below the chest, and the lower
    # legs' above the knees. Preserve the sum at each vertex. No per-face
    # discontinuities from picking a different fourth bone across an edge.
    def fade_joint(name, begin, end):
        group=main.vertex_groups[name]
        parent=main.vertex_groups[PAR[name]]
        for v in mesh.vertices:
            w=next((e.weight for e in v.groups if e.group==group.index),0.)
            if not w:continue
            t=max(0.,min(1.,(v.co.z-begin)/(end-begin)))
            give=w*t*t*(3.-2.*t)
            if give<=0:continue
            if t==1: group.remove([v.index])
            else: group.add([v.index],w-give,'REPLACE')
            parent.add([v.index],give,'ADD')
    fade_joint(M+'HeadTop',.435,.355)
    for side in ('Left','Right'):
        fade_joint(M+side+'Leg',.085,.14)
    # Blender keeps empty links to groups on some subdivided vertices.
    for v in mesh.vertices:
        groups=[(e.group,e.weight) for e in v.groups]
        total=sum(w for _,w in groups if w>1e-6)
        assert total>0
        for group,w in groups:
            if w<=1e-6:main.vertex_groups[group].remove([v.index])
            else:main.vertex_groups[group].add([v.index],w/total,'REPLACE')
    joints=max(len(v.groups) for v in mesh.vertices)
    log('studio joints per vertex',joints)
    assert joints<=4

# 4. ---------------------------------------------------------------- clips
ad = arm.animation_data_create()


def set_action(act):
    ad.action = act
    if act is not None and getattr(ad, 'action_slot', None) is None and getattr(act, 'slots', None):
        ad.action_slot = act.slots[0]


def to_basis(pose):
    return {n: REL[n].inverted() @ ((pose[PAR[n]].inverted() @ pose[n]) if PAR[n] else pose[n]) for n in DEF}


def write_action(name, poses):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    set_action(act)
    prev = {}
    for i, pose in enumerate(poses):
        basis = to_basis(pose)
        for n in DEF:
            pb = arm.pose.bones[n]
            loc, rot, _ = basis[n].decompose()
            if n in prev and prev[n].dot(rot) < 0:
                rot.negate()
            prev[n] = rot
            pb.rotation_quaternion = rot
            pb.keyframe_insert('rotation_quaternion', frame=i + 1, group=n)
            if PAR[n] is None or loc.length > 1e-4 or n == M + 'Hips':
                pb.location = loc
                pb.keyframe_insert('location', frame=i + 1, group=n)
    act.frame_range = (1, len(poses))
    act.use_frame_range = True
    act.use_cyclic = True
    return act


rest_pose = {n: REST[n].copy() for n in DEF}
rig = minion_clips.Rig(DEF, PAR, REL, REST, rest_pose)
clips = crew_clips.author(rig, seat=SEAT / S, bottom=bottom, fps=FPS)


# the hands float: a pose may bring one into the bean or its legs (resting on the knees, waving by the head). Every frame
# is skinned here (as the app will: each vertex by its weights) and a hand found inside the body is swung out at its
# (unseen) shoulder, away from the skin it went into, just far enough; the swing is eased over the frames round it.
from mathutils.bvhtree import BVHTree  # noqa: E402

gname = [g.name for g in main.vertex_groups]
bix = {n: i for i, n in enumerate(DEF)}
Wv = np.zeros((len(mesh.vertices), len(DEF)), np.float32)
for v in mesh.vertices:
    for e in v.groups:
        n = gname[e.group]
        if n in bix:
            Wv[v.index, bix[n]] = e.weight
Wv /= np.maximum(Wv.sum(1, keepdims=True), 1e-9)
handv = np.array(['Hand' in d for d in dom])
body_faces = [tuple(p.vertices) for p in mesh.polygons if not any(handv[i] for i in p.vertices)]
body_idx = np.unique(np.array([i for f in body_faces for i in f]))
remap = {int(i): k for k, i in enumerate(body_idx)}
body_faces = [tuple(remap[i] for i in f) for f in body_faces]
hand_pts = {s: np.nonzero(handv & np.array([d.startswith(M + s) for d in dom]))[0][::2] for s in ('Left', 'Right')}
co1 = np.column_stack([co, np.ones(len(co))]).astype(np.float32)
INV = np.array([np.array(REST[n].inverted()) for n in DEF], np.float32)


def skin(pose, idx):
    A = np.array([np.array(pose[n]) for n in DEF], np.float32) @ INV           # bone skinning matrices
    return np.einsum('vb,bij,vj->vi', Wv[idx], A, co1[idx])[:, :3]


# The ankle helper is above the rounded sole. Measure the deformed skin before
# baking keys so the supporting boot, not the bone, touches the walking plane.
def ground_stride(name):
    sole = np.flatnonzero(co[:, 2] < z0 + .15)
    heights, travel = [], []
    previous = None
    for frame, pose in enumerate(clips[name]):
        points = skin(pose, sole)
        low = float(points[:, 2].min() - z0)
        # The two split-stride samples between toe-off and landing are airborne.
        air = name == 'Run' and frame % 8 in (6, 7)
        # A rounded boot rolls as it lands. Measure the displacement of the
        # same patch of skin at both ends of each grounded interval. The
        # lowest vertex alone changes identity, giving a false slide.
        if previous is not None and not air:
            i = np.argmin(previous[:, 2] + points[:, 2])
            travel.append(float(points[i, 1] - previous[i, 1]))
        previous = None if air else points
        dz = max(0., .027 - low) if air else -low
        if abs(dz) > 1e-7:
            adjust = Matrix.Translation(Vector((0, 0, dz)))
            for key in DEF:
                pose[key] = adjust @ pose[key]
        heights.append(round(float((low+dz)*S),5))
    report.setdefault('soles', {})[name] = heights
    speed = sum(travel) / len(travel) * FPS * S
    log(name, 'sole heights (m)', heights, 'ground speed (m/s)', round(speed, 4))
    return speed


walk_speed = ground_stride('Walk')
run_speed = ground_stride('Run')


def inside(pose):
    """Per hand: how many of its points are inside the body, how deep the deepest, and the way out (average normal)."""
    bp = skin(pose, body_idx)
    tree = BVHTree.FromPolygons([tuple(p) for p in bp], body_faces)
    out = {}
    for s, idx in hand_pts.items():
        n, deep, way = 0, 0.0, Vector()
        for p in skin(pose, idx):
            loc, nor, _, dist = tree.find_nearest(Vector(p))
            if loc is not None and (Vector(p) - loc).dot(nor) < 0 and dist > 0.003:
                n, deep, way = n + 1, max(deep, dist), way + nor
        out[s] = (n, deep, way.normalized() if n else None)
    return out


def swing(pose, s, axis, ang):
    """The arm on side s turned about its shoulder (armature space), hand and fingers with it."""
    sh = pose[M + s + 'Arm'].translation.copy()
    R = Matrix.Translation(sh) @ Matrix.Rotation(ang, 4, axis) @ Matrix.Translation(-sh)
    out = dict(pose)
    for n in DEF:
        if n.startswith(M + s) and ('Arm' in n or 'Hand' in n):
            out[n] = R @ pose[n]
    return out


def clear_hands(name, poses):
    need = []                                    # per frame, per side: (axis, angle) that clears it
    for pose in poses:
        got = {}
        for s, (n, deep, way) in inside(pose).items():
            if not n:
                continue
            v = pose[M + s + 'Hand'].translation - pose[M + s + 'Arm'].translation
            axis = v.cross(way)
            if axis.length < 1e-6:
                continue
            axis.normalize()
            ang = 0.0
            while ang < 1.2:
                ang += 0.05
                if not inside(swing(pose, s, axis, ang))[s][0]:
                    break
            got[s] = (axis, ang + 0.05)          # and a little room
        need.append(got)
    if not any(need):
        return poses, 0
    worst = 0
    out = []
    for i, pose in enumerate(poses):
        for s in ('Left', 'Right'):
            near = [(abs(j - i), need[j][s]) for j in range(len(poses)) if s in need[j] and abs(j - i) <= 4]
            if not near:
                continue
            # the largest swing needed within four frames, eased in and out by distance
            k = max(near, key=lambda t: t[1][1] * (1 - t[0] / 5))
            axis, ang = k[1]
            ang *= 1 - k[0] / 5
            pose = swing(pose, s, axis, ang)
            worst = max(worst, ang)
        out.append(pose)
    left = sum(v[0] for p in out for v in inside(p).values())
    log('hands cleared', name, 'frames', sum(1 for g in need if g), 'largest swing', round(math.degrees(worst), 1), 'deg; left inside',
        left)
    report.setdefault('hands', {})[name] = {'frames': sum(1 for g in need if g), 'swing': round(math.degrees(worst), 1), 'left': left}
    return out, left


if any(len(v) for v in hand_pts.values()):     # (none once the hands are gone: drop_hands)
    for name in list(clips):
        clips[name], _ = clear_hands(name, clips[name])
actions = {name: write_action(name, poses) for name, poses in clips.items()}
set_action(None)


# the fold check. Faces are compared with their neighbours: two that faced within 60 degrees of each other at rest and
# face more than 100 degrees apart in a pose are a crease folded over
dg = bpy.context.evaluated_depsgraph_get()
nf = len(mesh.polygons)
edge_faces = {}
for p in mesh.polygons:
    for ek in p.edge_keys:
        edge_faces.setdefault(ek, []).append(p.index)
pairs = np.array([f[:2] for f in edge_faces.values() if len(f) == 2])


def normals(check_quads=False):
    bpy.context.view_layer.update()
    e = main.evaluated_get(bpy.context.evaluated_depsgraph_get())
    m = e.to_mesh()
    n = np.empty(nf * 3)
    m.polygons.foreach_get('normal', n)
    a = np.empty(nf)
    m.polygons.foreach_get('area', a)
    invalid = 0
    if check_quads:
        xyz = np.empty(len(m.vertices) * 3)
        m.vertices.foreach_get('co', xyz)
        invalid = int(folded_quads(xyz.reshape(-1, 3)).sum())
    e.to_mesh_clear()
    return n.reshape(-1, 3), a, invalid


arm.data.pose_position = 'REST'
n0, a0, _ = normals()
arm.data.pose_position = 'POSE'
near = np.einsum('ij,ij->i', n0[pairs[:, 0]], n0[pairs[:, 1]]) > 0.5
pairs = pairs[near & (a0[pairs[:, 0]] > 1e-9) & (a0[pairs[:, 1]] > 1e-9)]


def folds(check_quads=False):
    n, a, invalid = normals(check_quads)
    d = np.einsum('ij,ij->i', n[pairs[:, 0]], n[pairs[:, 1]])
    ok = a0 > 1e-9
    return invalid + int((d < -0.17).sum()), float((a[ok] / a0[ok]).max()), float((a[ok] / a0[ok]).min())


# the app's own turns over the clips, at the most it lays on this body (bend 0.5 and TURN, below), each alone and a
# bow with a turn together: walking, its gait leans the body in (up to 0.19) and turns it with each step (0.13), and to
# be safe a walk is also checked with everything a standing body gets (a feeling's lean back, the face's turn); standing, a feeling bows it (a slump and a nod, half a Minion's) or leans it back (a stretch), and the
# face turns it to a partner (TURN) and tips it (0.12); seated, the lean to the keys stands in for some of the bow
X_, Z_ = Vector((1, 0, 0)), Vector((0, 0, 1))
TURN = 0.22      # radians: the most the face turns the body to look (talking, the two turn to each other anyway)
OVER = {
    'walk': [[(X_, 0.2)], [(X_, -0.05)], [(X_, -0.12)], [(Z_, 0.13)], [(Z_, -0.13)], [(Z_, TURN)], [(Z_, -TURN)], [(X_, 0.2), (Z_, 0.13)],
             [(X_, 0.15), (Z_, TURN)], [(X_, 0.15), (Z_, -TURN)]],
    'stand': [[(X_, 0.2)], [(X_, -0.12)], [(Z_, TURN)], [(Z_, -TURN)], [(X_, 0.15), (Z_, TURN)], [(X_, 0.15), (Z_, -TURN)]],
    'seat': [[(X_, 0.15)], [(X_, -0.12)], [(Z_, TURN)], [(Z_, -TURN)], [(X_, 0.1), (Z_, TURN)], [(X_, 0.1), (Z_, -TURN)]],
}
checks = {}
worst = 0
for name, act in actions.items():
    set_action(act)
    f0, f1 = (int(v) for v in act.frame_range)
    res = {'frames': f1 - f0 + 1, 'folds': 0, 'stretch': 1.0, 'shrink': 1.0, 'over': 0}
    # Sample the weight transfer between walk keys too, including the loop seam.
    walking = name == 'Walk'
    samples = 4 if walking else 1
    res['samples'] = (f1 - f0) * samples + 1
    for i in range(res['samples']):
        frame, sub = divmod(i, samples)
        scene.frame_set(f0 + frame, subframe=sub / samples)
        k, st, sh = folds(walking)
        res['folds'] = max(res['folds'], k)
        res['stretch'] = max(res['stretch'], round(st, 3))
        res['shrink'] = min(res['shrink'], round(sh, 3))
        if walking or frame % 4 == 0:
            pb = arm.pose.bones[M + 'Spine']
            was = pb.rotation_quaternion.copy()
            kind = 'walk' if name in ('Walk', 'Run') else 'seat' if name.startswith(('Sit', 'Typing')) else 'stand'
            for turns in OVER[kind]:
                q = was.copy()
                for ax, ang in turns:
                    q = Matrix.Rotation(ang, 4, ax).to_quaternion() @ q
                pb.rotation_quaternion = q
                res['over'] = max(res['over'], folds(walking)[0])
            pb.rotation_quaternion = was
    checks[name] = res
    worst = max(worst, res['folds'], res['over'])
    log('check', name, res)
set_action(None)
for pb in arm.pose.bones:
    pb.matrix_basis = Matrix.Identity(4)
report['checks'] = checks
report['folds'] = worst

sit_lift = SEAT - bottom * S
META = {'height': HEIGHT, 'groundedStride': True, 'walkSpeed': round(float(walk_speed), 3), 'runSpeed': round(float(run_speed), 3), 'sitLift': round(float(sit_lift), 3), 'seat': SEAT,
        'bend': 0.5,
        'face': {'head': M + 'Spine', 'turn': TURN, 'moods': {'sad': 'SAD', 'angry': 'ANGRY'}, 'eyeHeight': round(eye_h, 3)}}
report['extras'] = META
log('extras', META)
if REPORT:
    with open(REPORT, 'w') as f:
        json.dump(report, f, indent=1)
if checks['Walk']['folds'] or checks['Walk']['over']:
    raise RuntimeError('Walk deforms the mesh: %s' % checks['Walk'])
if SAVE:
    bpy.ops.wm.save_as_mainfile(filepath=SAVE, compress=True)
    log('saved', SAVE)


# 5. ---------------------------------------------------------------- export
def clean_glb(path, meta):
    """Drop every glTF extras the file brought (BlenderKit's record, add-on settings) but the morph targets' names, and
    write ours on the scene."""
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
              export_anim_slide_to_zero=True, export_optimize_animation_size=True, export_anim_single_armature=True,
              export_reset_pose_bones=True, export_rest_position_armature=True, export_morph=True,
              export_morph_normal=True, export_try_sparse_sk=True, export_morph_animation=False,
              export_draco_mesh_compression_enable=False)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    for k in [k for k in kw if k not in props]:
        kw.pop(k)
    bpy.ops.export_scene.gltf(**kw)
    clean_glb(OUT, META)
    log('exported', OUT, os.path.getsize(OUT) // 1024, 'KB')
