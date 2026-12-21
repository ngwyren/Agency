"""Build the two DMC sideboards from clean, closed quad strips. All dimensions in metres.
blender -b --factory-startup --disable-autoexec -P build_sideboard.py -- <output folder>
The same silhouette, flat doors and reveal gaps are kept at all four web detail levels.
"""
import bpy, bmesh, json, math, os, sys
from math import cos, sin, pi, sqrt

OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene

def material(name, color, metal=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.roughness = .32
    m.metallic = metal
    return m

porcelain = material('Ice porcelain', (.93,.96,1))
enamel = material('Blue lacquer', (.4,.60,.89))
reveal = material('Recess', (.14,.25,.54))
trim = material('Pearl chrome', (.58,.74,.9), .55)

def build(level):
    parts = {}
    # Sweep a rounded profile in parallel rings. Caps are strips between corresponding
    # vertices, with no centre fan or n-gon. The bevel and the face meet at a tangent.
    def panel(mat, center, width, depth, height, rad, bevel, front=False, ribs=False):
        v, f = parts.setdefault(mat, ([],[]))
        seg = ([48,36,24,16] if ribs else [12,8,6,4])[level]
        bsteps = (3,2,1,1)[level]
        x0,y0,z0 = center
        def point(x,y,z):
            v.append((x0+x,y0-z,z0+y) if front else (x0+x,y0+y,z0+z))
            return len(v)-1
        rings = []
        for sign in (-1,1):
            for j in range(bsteps+1):
                a = (j/bsteps if sign==1 else 1-j/bsteps)*pi/2
                z = sign*(height/2-bevel+bevel*sin(a))
                d = bevel*(1-cos(a))
                r = rad-d
                coords = []
                for side in (-1,1):
                    for i in range(seg+1):
                        angle = (1-i/seg if side==-1 else i/seg)*pi/2
                        groove = .0036*(1-cos(2*pi*angle/(pi/2)*8)) if ribs else 0
                        coords.append((side*(width/2-rad+(r-groove)*sin(angle)),depth/2-rad+(r-groove)*cos(angle)))
                ring = [point(x,-y,z) for x,y in coords] + [point(x,y,z) for x,y in reversed(coords)]
                if rings:
                    last = rings[-1]
                    for i in range(len(ring)):
                        f.append((last[i-1],last[i],ring[i],ring[i-1]))
                rings.append(ring)
        for idx in [0,-1]:
            ring = rings[idx]
            for j in range(len(ring)//2-1):
                cap = (ring[j],ring[j+1],ring[-2-j],ring[-1-j])
                f.append(cap if idx==-1 else cap[::-1])

    panel(porcelain,(0,0,.844),1.7,.4,.032,.176,.006)
    panel(trim,(0,0,.819),1.67,.37,.018,.165,.004)
    panel(enamel,(0,.009,.508),1.678,.363,.604,.177,.006,ribs=True)
    panel(reveal,(0,-.173,.508),1.333,.01,.591,.004,.001)
    for k in range(4):
        panel(enamel,((k-1.5)*.332,-.186,.508),.327,.594,.024,.014,.004,front=True)
    for x in (-.68,.68):
        for y in (-.122,.122):
            panel(trim,(x,y,.105),.024,.024,.21,.009,.002)
    for m,(v,f) in parts.items():
        me = bpy.data.meshes.new(m.name)
        me.from_pydata(v,[],f)
        me.update()
        bm = bmesh.new()
        bm.from_mesh(me)
        assert all(e.is_manifold and e.is_contiguous for e in bm.edges)
        assert all(len(p.verts)==4 and p.calc_area()>1e-11 for p in bm.faces)
        assert bm.calc_volume(signed=True)>0
        for p in bm.faces: p.smooth=True
        for e in bm.edges:
            e.smooth=e.calc_face_angle(0)<math.radians(46)
            e.seam=not e.smooth
        bm.to_mesh(me)
        bm.free()
        o=bpy.data.objects.new(m.name, me)
        S.collection.objects.link(o)
        o.data.materials.append(m)
        # Weighted split normals: a long door stays planar right up to its bevel.
        mod=o.modifiers.new('Broad panels','WEIGHTED_NORMAL')
        mod.keep_sharp=True
        mod.mode='FACE_AREA_WITH_ANGLE'
        mod.weight=65
        bpy.context.view_layer.objects.active=o
        bpy.ops.object.modifier_apply(modifier=mod.name)
        assert all(len(p.vertices)==4 for p in o.data.polygons)

stats=[]
for lod in range(4):
    for o in list(S.objects): bpy.data.objects.remove(o, do_unlink=True)
    build(lod)
    if lod==0:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,'Sideboard.blend'),compress=True)
    name='agency-sideboard.%d.glb'%lod
    path=os.path.join(OUT,name)
    bpy.ops.export_scene.gltf(filepath=path,export_format='GLB',export_normals=True,export_animations=False,export_yup=True)
    stats.append(dict(file=name, quads=sum(len(o.data.polygons) for o in S.objects), bytes=os.path.getsize(path)))
print('ALL QUADS',stats)
json.dump(stats,open(os.path.join(OUT,'sideboard.json'),'w'),indent=2)
