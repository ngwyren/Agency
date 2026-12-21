"""Reopen an editable office. Inspect the saved coordinates and the triangles Blender actually displays."""
import bpy, numpy as np, json, sys, os, re
from mathutils import Vector
path=os.path.abspath(sys.argv[sys.argv.index('--')+1])
bpy.ops.wm.open_mainfile(filepath=path,load_ui=False)
S=bpy.context.scene
def data(items,field,k=1,dtype=np.int32):
    out=np.empty(len(items)*k,dtype)
    items.foreach_get(field,out)
    return out if k==1 else out.reshape(-1,k)
def f(items,key,k=3):
    return data(items,key,k,np.float32)
meshes={o.data for o in S.objects if o.type=='MESH'}
totals=dict(uniqueMeshes=len(meshes),quads=0,nonQuads=0,degenerate=0,folds=0,invalidNormals=0,invalid=0,loose=0,nonFinite=0,uvInvalid=0,boundary=0)
problems=[]
for m in sorted(meshes,key=lambda m:m.name):
    count=data(m.polygons,'loop_total')
    co=f(m.vertices,'co').astype(np.float64)
    N=f(m.corner_normals,'vector')
    idx=data(m.loops,'vertex_index')
    nquad=int(np.count_nonzero(count!=4))
    assert nquad==0,m.name
    m.calc_loop_triangles()
    A,B,C=co[data(m.loop_triangles,'vertices',3)].transpose(1,0,2)
    cross=np.cross(B-A,C-A)
    d=(np.linalg.norm(cross,axis=1)==0)
    n1,n2=cross.reshape(-1,2,3).transpose(1,0,2)
    folds=np.einsum('ij,ij->i',n1,n2)<0
    issues=dict(nonQuads=nquad,degenerate=int(d.sum()),folds=int(folds.sum()),
        nonFinite=int((~np.isfinite(co)).sum()+(~np.isfinite(N)).sum()),
        invalidNormals=int(np.count_nonzero(np.abs(np.linalg.norm(N,axis=1)-1)>.001)),
        uvInvalid=sum(int((~np.isfinite(f(uv.uv,'vector',2))).sum()) for uv in m.uv_layers),
        loose=int(np.count_nonzero(np.bincount(idx,minlength=len(co))==0)),
        invalid=int(m.validate(clean_customdata=False)))
    if any(issues.values()):
        problems.append(dict(mesh=m.name,**issues))
        print("ISSUE",m.name,[(k,v)for k,v in issues.items() if v])
    totals['boundary']+=int(np.count_nonzero(np.bincount(data(m.loops,'edge_index'),minlength=len(m.edges))==1))
    totals['quads']+=len(count)
    for k,v in issues.items():totals[k]+=v
skin=[o for o in S.objects if o.type=='MESH' and o.find_armature()]
assert len(skin)==8 and len(set(o.find_armature() for o in skin))==8
assert len(bpy.data.actions)==13
assert len(set(o.data for o in skin))==1
lenses=set()
for ob in skin:
    materials={s.material.name:s.material for s in ob.material_slots if s.material}
    for name in ('BodyColor','VisorRim'):
        assert tuple(materials[name].diffuse_color[:3])==(1.,1.,1.),(ob.name,name)
    lens=materials['Visor '+ob.name.removesuffix(' Body')]
    lenses.add(tuple(lens.diffuse_color[:3]))
assert len(lenses)==len(skin) and (1.,1.,1.) not in lenses
print('WHITE SUITS',len(skin),'VISOR COLOURS',len(lenses))
assert not any(re.search(r'plant-|chair|sofa|water-dispenser|water-bottle|POI_coffee|ZONE_Pantry',o.name,re.I) for o in S.objects)
for tex in ('agenda.png','inlays.png','ribbons.png','beacons.png','flow.png'):
    assert bpy.data.images.get(tex) and bpy.data.images[tex].packed_file,tex
floor = next(m for m in bpy.data.materials if m.name.lower() == 'baked_floor')
clock = floor.node_tree.nodes['Route phase'].outputs[0]
first = S.frame_current
t = clock.default_value
S.frame_set(first + 30)
assert abs(clock.default_value - t - np.pi) < 1e-5, 'floor pulse is not advancing'
S.frame_set(first + 300)
assert abs(clock.default_value - t - 10*np.pi) < 1e-5, 'strip loop timing'
S.frame_set(first)
assert len([o for o in S.objects if o.name.endswith(' inset') and o.type=='MESH'])==6
assert max(len(v.groups) for v in skin[0].data.vertices)<=4
assert {k.name for k in skin[0].data.shape_keys.key_blocks}=={'Basis','SAD','ANGRY'}
assert not any(i.source=='FILE' and not i.packed_file and i.users>0 for i in bpy.data.images)
for ob in skin:
    print('SKIN',ob.name,round(min((ob.matrix_world @ Vector(v)).z for v in ob.bound_box),4))
print('TOTAL',totals,'actions',len(bpy.data.actions),'rigs',len(skin))
sys.stdout.flush()
if '--preview' in sys.argv:
    S.render.resolution_percentage=58
    S.render.engine='CYCLES'
    S.cycles.samples=10
    S.cycles.use_denoising=True
    pref=bpy.context.preferences.addons['cycles'].preferences
    try:
        pref.compute_device_type='OPTIX'
        pref.refresh_devices()
        for d in pref.devices:d.use=d.type=='OPTIX'
        if any(d.use for d in pref.devices):S.cycles.device='GPU'
    except Exception: pass
    S.render.filepath=os.path.splitext(path)[0]+'.png'
    bpy.ops.render.render(write_still=True)
assert not problems,problems[:2]
