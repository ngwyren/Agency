"""Finish a complete editable all-quad office after quad_meshes.py --no-people.
Run in Blender 5.3: -b --factory-startup --disable-autoexec -P finish_quads.py --
  <paired.blend> <scene folder> <crew.blend from export_crewmate.py> <out.blend> [Sideboard.blend from build_sideboard.py]

Only split the triangle patches and strips running into them. No voxelisation or global
subdivision. New points are shared by edge, not by position, to preserve disconnected
shells. Interpolate UVs, colours and split normals per face corner to respect seams.
Import the animated body from its native quad source rather than welding a skin from glTF.
"""
import bpy, sys, os, json, math, re
import numpy as np

paired, folder, crew, out = map(os.path.abspath,sys.argv[sys.argv.index('--')+1:][:4])
bpy.ops.wm.open_mainfile(filepath=paired,load_ui=False)
S = bpy.context.scene
sideboard = sys.argv[sys.argv.index('--')+5:]
if sideboard:
    # Native bevel loops are cleaner than pairing a tessellated export.
    with bpy.data.libraries.load(os.path.abspath(sideboard[0]),link=False) as (src,dst):
        names=list(src.meshes)
        dst.meshes=names[:]
    for name,mesh in zip(names,dst.meshes):
        old=bpy.data.meshes[name]
        assert old is not mesh
        old.user_remap(mesh)
        bpy.data.meshes.remove(old)
        mesh.name=name
st = json.load(open(os.path.join(folder,'stream.json')))
assert len(bpy.data.collections['Office'].children) == len(st['instances'])
assert not any(col.name.startswith('plant-') for col in bpy.data.collections)
report = {'meshes':[],'copies':len(st['instances']),'models':len(st['models'])}
I,F = np.int32,np.float32

def read(items,key,k=1,dtype=I):
    x = np.empty(len(items)*k,dtype)
    items.foreach_get(key,x)
    return x.reshape(-1,k) if k>1 else x

def refine(me):
    size=read(me.polygons,'loop_total')
    assert np.all((size==3)|(size==4))
    if not (size==3).any():return
    assert not me.shape_keys
    starts=read(me.polygons,'loop_start')
    v=read(me.loops,'vertex_index')
    edge=read(me.loops,'edge_index')
    co=read(me.vertices,'co',3,F).astype(np.float64)
    ev=read(me.edges,'vertices',2)
    tri=np.flatnonzero(size==3)
    quad=np.flatnonzero(size==4)
    tc=starts[tri,None]+np.arange(3)
    qc=starts[quad,None]+np.arange(4)
    qe=edge[qc]
    # A triangle receives a centre and three midpoints. Continue each midpoint
    # across the opposite edge of its adjacent quad, so there are no T junctions.
    marked=np.zeros(len(ev),bool)
    marked[edge[tc]]=True
    opposite=np.roll(qe,2,axis=1)
    while True:
        frontier=marked[qe]&~marked[opposite]
        if not frontier.any():break
        marked[opposite[frontier]]=True
    mid=np.zeros(len(ev),I)
    mid[marked]=np.arange(marked.sum())+len(co)
    how=marked[qe].sum(axis=1)
    assert np.isin(how,[0,2,4]).all()
    keep=qc[how==0]
    crossed=qc[how==4]
    strip=qc[how==2].copy()
    rot=~marked[edge[strip[:,0]]]
    strip[rot]=np.roll(strip[rot],-1,axis=1)
    first=len(co)+int(marked.sum())
    xyz=np.concatenate((co,co[ev[marked]].mean(1),co[v[tc]].mean(1),co[v[crossed]].mean(1)))
    def ring(corners,start):
        middle=mid[edge[corners]]
        center=np.broadcast_to(np.arange(start,start+len(corners),dtype=I)[:,None],corners.shape)
        return np.stack((v[corners],middle,center,np.roll(middle,1,axis=1)),axis=2).reshape(-1,4)
    a,b,c,d=strip.T
    e,g=mid[edge[a]],mid[edge[c]]
    faces=np.concatenate((v[keep],np.stack((v[a],e,g,v[d]),axis=1),np.stack((e,v[b],v[c],g),axis=1),
                         ring(tc,first),ring(crossed,first+len(tc))))
    source=np.concatenate((quad[how==0],quad[how==2],quad[how==2],np.repeat(tri,3),np.repeat(quad[how==4],4)))
    assert len(faces)==len(source) and np.isfinite(xyz).all()
    n=bpy.data.meshes.new(me.name+'_Q')
    n.vertices.add(len(xyz)); n.vertices.foreach_set('co',xyz.astype(F).ravel())
    n.loops.add(faces.size); n.loops.foreach_set('vertex_index',faces.astype(I).ravel())
    n.polygons.add(len(faces)); n.polygons.foreach_set('loop_start',np.arange(0,faces.size,4,dtype=I))
    n.update(calc_edges=True)
    for m in me.materials:n.materials.append(m)
    n.polygons.foreach_set('material_index',read(me.polygons,'material_index')[source])
    n.polygons.foreach_set('use_smooth',read(me.polygons,'use_smooth',1,np.bool_)[source])
    # New vertices on the same edge share their position, never the UV of the other side.
    def interp(x):
        def around(cs):
            values=x[cs]
            m=(values+np.roll(values,-1,axis=1))*.5
            centres=np.broadcast_to(values.mean(1,keepdims=True),values.shape)
            return np.stack((values,m,centres,np.roll(m,1,axis=1)),axis=2).reshape(-1,4,x.shape[1])
        i,j=(x[a]+x[b])*.5,(x[c]+x[d])*.5
        return np.concatenate((x[keep],np.stack((x[a],i,j,x[d]),1),np.stack((i,x[b],x[c],j),1),
                               around(tc),around(crossed))).reshape(-1,x.shape[1])
    for uv in me.uv_layers:
        u=n.uv_layers.new(name=uv.name,do_init=False)
        u.uv.foreach_set('vector',interp(read(uv.uv,'vector',2,F)).ravel())
    for color in me.color_attributes:
        assert color.domain=='CORNER'
        col=n.color_attributes.new(name=color.name,type=color.data_type,domain='CORNER')
        col.data.foreach_set('color',interp(read(color.data,'color',4,F)).ravel())
    def code(ab):
        return ab.min(1).astype(np.int64)*len(xyz)+ab.max(1)
    ne=code(read(n.edges,'vertices',2))
    for flag in ['use_seam','use_edge_sharp']:
        tags=read(me.edges,flag,1,np.bool_)
        if not tags.any():continue
        split=tags&marked
        ids=np.concatenate((code(ev[tags&~marked]),code(np.stack([ev[split,0],mid[split]],1)),
                            code(np.stack([ev[split,1],mid[split]],1))))
        n.edges.foreach_set(flag,np.isin(ne,ids))
    normals=interp(read(me.corner_normals,'vector',3,F))
    normals/=np.maximum(np.linalg.norm(normals,axis=1,keepdims=True),1.e-10)
    n.normals_split_custom_set(normals.tolist())
    n.update()
    assert len(n.polygons)==len(faces) and (read(n.polygons,'loop_total')==4).all()
    assert np.array_equal(read(n.vertices,'co',3,F)[:len(co)],co)
    assert len(n.uv_layers)==len(me.uv_layers) and len(n.materials)==len(me.materials)
    name=me.name
    me.user_remap(n)
    bpy.data.meshes.remove(me)
    n.name=name

def condition_normals(me):
    # Blender encodes a split normal in a frame shared by a smooth fan.
    # If opposite surfaces meet, the frame may collapse. Isolate just the
    # offending corners, retaining the authored normals everywhere else.
    target=read(me.corner_normals,'vector',3,F)
    length=np.linalg.norm(target,axis=1)
    bad=np.flatnonzero((length<.999)|(length>1.001))
    if not len(bad):return 0
    count=len(bad)
    target/=np.maximum(length[:,None],1.e-12)
    target[bad]=read(me.polygons,'normal',3,F)[bad//4]
    edge=read(me.loops,'edge_index')
    for _ in range(4):
        sharp=read(me.edges,'use_edge_sharp',1,np.bool_)
        before=4*(bad//4)+(bad+3)%4
        sharp[edge[bad]]=True
        sharp[edge[before]]=True
        me.edges.foreach_set('use_edge_sharp',sharp)
        me.update()
        me.normals_split_custom_set(target.tolist())
        me.update()
        n=read(me.corner_normals,'vector',3,F)
        length=np.linalg.norm(n,axis=1)
        bad=np.flatnonzero((length<.999)|(length>1.001))
        if not len(bad):return count
    raise RuntimeError('unstable corner normals in '+me.name)

meshes={o.data for o in S.objects if o.type=='MESH'}
for i,me in enumerate(sorted(meshes,key=lambda m:m.name)):
    name=me.name
    old=len(me.polygons)
    refine(me)
    n=bpy.data.meshes[name]
    repaired=condition_normals(n)
    report['meshes'].append(dict(name=name,original=old,quads=len(n.polygons),uv=len(n.uv_layers),normalsRepaired=repaired))
    if not i%20:print('PATCH',i,len(meshes),name,old,len(n.polygons),flush=True)

# The eight instances keep independent armatures and a single editable source mesh.
with bpy.data.libraries.load(crew,link=False) as (src,dst):
    dst.objects=src.objects
    dst.actions=src.actions
body=next(o for o in dst.objects if o and o.type=='MESH' and o.name.startswith('Crewmate_mesh'))
rig=next(o for o in dst.objects if o and o.type=='ARMATURE')
for act in dst.actions:
    if act:act.use_fake_user=True
people=bpy.data.collections.new('Team')
S.collection.children.link(people)
Z=read(body.data.vertices,'co',3,F)[:,2]
scale=.92/float(Z.max()-Z.min())
palette={'Michael':'273961','Tommy':'2570ff','CJ':'ff5c52','Niko':'00bddd',
         'Franklin':'ffbd17','Jason':'f56cb1','Trevor':'13aa50','You':'8951eb'}
for i,(k,hexcode) in enumerate(palette.items()):
    pos=st['marks']['SEAT_'+('Daniel' if k=='Michael' else k)]
    x,z=pos[:2]
    yaw=math.radians(pos[2]) if len(pos)>2 else (math.pi if z>1 else 0)
    root=bpy.data.objects.new(k,None)
    people.objects.link(root)
    root.location=(x,-z, (.00725 if k=='Michael' else .004)-float(Z.min())*scale)
    root.rotation_euler.z=yaw
    root.scale=(scale,)*3
    root.empty_display_size=.08
    skin=body.copy()
    arm=rig.copy()
    skin.name=k+' Body'
    arm.name=k+' Rig'
    for o in (skin,arm):
        people.objects.link(o)
        o.parent=root
    arm.hide_set(True)
    for mod in skin.modifiers:
        if mod.type=='ARMATURE':mod.object=arm
    for slot in skin.material_slots:
        if slot.material and slot.material.name=='Visor':
            mat=slot.material.copy()
            slot.link='OBJECT'
            mat.name='Visor '+k
            rgb=tuple((int(hexcode[j:j+2],16)/255.)**2.2 for j in [0,2,4])+(1,)
            mat.diffuse_color=rgb
            if mat.use_nodes:
                node=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
                inp=node.inputs['Base Color']
                for link in list(inp.links):mat.node_tree.links.remove(link)
                inp.default_value=rgb
            slot.material=mat
    assert skin.find_armature()==arm
body_name=skin.data.name
for o in (body,rig):bpy.data.objects.remove(o,do_unlink=True)
# The source shell's floating panels are runtime placeholders. Use the display
# surfaces on the actual monitors here, and keep the web panels in the GLB.
for o in list(S.objects):
    if o.name.startswith('SCREEN_'):
        bpy.data.objects.remove(o,do_unlink=True)
    elif o.type=='EMPTY' and o.name in st['marks']:
        pos=st['marks'][o.name]
        if isinstance(pos,list):
            o.location.x=pos[0]; o.location.y=-pos[1]
            if len(pos)>2:o.rotation_euler.z=math.radians(pos[2])

def finish(model,name):
    name=name.lower()
    if name.startswith('visor '):return None
    if name in ('bodycolor','visorrim'):return 'ffffff'
    if model=='Room':
        return {'baked_floor':'ffffff','baked_walls':'ffffff','floor':'ffffff','felt':'305cf8',
                'trim':'c8d6f5','window':'b3dcff','glass':'95cdff','fluted_glass':'88b8ff'}.get(name,'f4f8ff')
    if model.startswith('kit-rug'):return 'cadbff'
    if model.startswith('kit-books'):return 'cbdcfa'
    if model=='kit-billy' and 'medium' in name:return '62b3fc'
    if model=='kit-reception' and 'wood' in name:return '098bfa'
    if model=='executive-office-desk' and 'blue' in name:return '58bdff'
    if model=='bk-fluted-sideboard':
        if 'recess' in name:return '7495c3'
        if 'lacquer' in name:return 'b1cdf4'
        if 'chrome' in name:return '9ab5dc'
    if model=='bk-whiteboard':
        if 'metal' in name or 'adjustment' in name:return '5380da'
        if name.startswith('paint '):
            return {'paint _baked':'47ccef','paint .001_baked':'829cff','paint .002_baked':'ffaf79','paint .003_baked':'6b9aff'}.get(name,'b5ddff')
    if model=='bk-notebook' and 'pen' in name:return 'ff8c61'
    if model in ('bk-notebook','bk-calculator'):return '92bdfa'
    if model in ('bk-ip-phone','bk-ipad-stand','bk-charger-stand'):return 'a0c9ff'
    if model=='bk-tv-55':return '0070f8' if 'plane' in name else '3c89ed'
    if model.startswith(('apple-imac','mac-studio')):
        if re.search('second color|logo|black|screen|display',name):return '1662ed'
        if re.search('keys|mouse',name):return 'b5cef7'
    if re.search('notebook_mat_2|buttons_display',name):return '729efe'
    return 'f2f6ff'

def desk_laminates():
    # A rounded cuboid, with six regular quad patches sharing their boundaries.
    # The same thickness and footprint are used for the instanced insert on web.
    from mathutils import Vector
    vertices, faces, indices, normals = [], [], {}, []
    def vertex(idx):
        if idx in indices:return indices[idx]
        sign = [1 if k>=4 else -1 for k in idx]
        d = Vector([sign[j]*(3-min(k,7-k)) for j,k in enumerate(idx)]).normalized()
        p = Vector([a*b for a,b in zip(sign,(.805,.296,.002))]) + d*.073
        p.z *= .064/.15
        n = Vector((d.x,d.y,d.z*.15/.064)).normalized()
        indices[idx] = len(vertices)
        vertices.append(p)
        normals.append(n)
        return indices[idx]
    for axis in range(3):
        for side in (0,7):
            for u in range(7):
                for v in range(7):
                    ring=[]
                    for i,j in [(0,0),(1,0),(1,1),(0,1)]:
                        xyz=[0,0,0]
                        xyz[axis],xyz[(axis+1)%3],xyz[(axis+2)%3]=side,u+i,v+j
                        ring.append(vertex(tuple(xyz)))
                    faces.append(ring if side else ring[::-1])
    mesh=bpy.data.meshes.new('Desk acrylic insert')
    mesh.from_pydata(vertices,[],faces)
    mesh.update()
    mesh.polygons.foreach_set('use_smooth',np.ones(len(faces),dtype=np.bool_))
    mesh.normals_split_custom_set_from_vertices(normals)
    mesh.materials.append(bpy.data.materials.new('Acrylic edge'))
    collection=bpy.data.collections.new('Desk laminate')
    S.collection.children.link(collection)
    for desk in st['instances']:
        if desk['m']!='electric-desk':continue
        t=desk['t']
        item=bpy.data.objects.new(desk['n']+' inset',mesh)
        item.location=(t[12],-t[14],t[13]+.446)
        collection.objects.link(item)
    report['meshes'].append(dict(name=mesh.name,quads=len(faces),uv=0))

def travelling_strips(nt, uv, clock, colour, emission):
    """Decode the same flow map and capsule profile as studio.js. At 24 fps
    five 60-frame pulses make one seamless 300-frame travel cycle."""
    link = nt.links.new
    def node(kind, col, row):
        n = nt.nodes.new('ShaderNode' + kind)
        n.location = (-2780 + 205*col, -1480 - row*245)
        return n

    def inputs(n, *args):
        for socket, a in zip(n.inputs, args):
            if isinstance(a, bpy.types.NodeSocket):
                link(a, socket)
            else:
                socket.default_value = a
        return n.outputs[0]

    def op(kind, col, row, *args):
        n = node('Math', col, row)
        n.operation = kind
        return inputs(n, *args)

    def falloff(d, lo, hi, col, row):
        n = node('MapRange', col, row)
        n.interpolation_type = 'SMOOTHSTEP'
        return inputs(n, d, lo, hi, 1., 0.)

    def mix(col, row, amount, a, b, mode='MIX'):
        n = node('MixRGB', col, row)
        n.blend_type = mode
        return inputs(n, amount, a, b)

    tex = node('TexImage', -1, 1)
    tex.image = bpy.data.images.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'flow.png'))
    tex.image.colorspace_settings.name = 'Non-Color'
    tex.image.pack()
    link(uv, tex.inputs['Vector'])
    dot = node('VectorMath', 1, 0)
    dot.operation = 'DOT_PRODUCT'
    inputs(dot, tex.outputs['Color'], (512/257, 2/257, 0.))
    time = op('MULTIPLY_ADD', 1, 1, clock, 1/(5*math.tau), 0.165)
    diff = op('SUBTRACT', 2, 0, dot.outputs['Value'], time)
    # Wrap to [-0.5,0.5) so there's no pause at the loop seam.
    w = op('WRAP', 3, 0, diff, 0.5, -0.5)
    along = op('ABSOLUTE', 4, 0, w)
    cap = op('MAXIMUM', 6, 0, op('MULTIPLY_ADD', 5, 0, along, 12.582002, -0.12), 0.)
    channels = node('SeparateXYZ', 1, 2)
    link(tex.outputs['Color'], channels.inputs[0])
    lane = op('MULTIPLY_ADD', 2, 2, channels.outputs[2], 255/127, -128/127)
    warm = op('GREATER_THAN', 3, 3, lane, 0.)
    ink = mix(4, 3, warm, (0.024, 0.12, 1.32, 1.), (1.55, 0.18, 0.009, 1.))
    across = op('MULTIPLY_ADD', 5, 2, op('ABSOLUTE', 4, 2, lane), -0.16, 0.16)
    v = inputs(node('CombineXYZ', 7, 1), cap, across, 0.)
    length = node('VectorMath', 8, 1)
    length.operation = 'LENGTH'
    link(v, length.inputs[0])
    d = length.outputs['Value']
    core = falloff(d, 0.021, 0.037, 9, 1)
    rim = falloff(d, 0.034, 0.048, 9, 0)
    halo = falloff(d, 0.01, 0.147, 9, 2)
    plate = mix(10, 0, rim, colour, (0.86, 0.94, 1.14, 1.))
    surface = mix(11, 0, core, plate, ink)
    glow = op('MULTIPLY', 10, 2, halo, halo)
    lit = mix(12, 2, op('MULTIPLY', 11, 2, glow, 2.52), emission, ink, 'ADD')
    return surface, lit


def route_lights(nt, pos, uv, base):
    """Pulse the mint contacts and advance the strips from a shared clock."""
    def node(kind, x, y):
        n = nt.nodes.new(kind)
        n.location = (x, y)
        return n

    link = nt.links.new
    lamp = node('ShaderNodeTexImage', -1570, -490)
    lamp.image = bpy.data.images.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'beacons.png'))
    lamp.image.colorspace_settings.name = 'Non-Color'
    lamp.image.pack()
    link(uv, lamp.inputs['Vector'])

    clock = node('ShaderNodeValue', -2120, -930)
    clock.name = 'Route phase'
    clock.label = '2.5 s at 24 fps'
    clock.outputs[0].driver_add('default_value').driver.expression = f'frame * {math.tau / 60}'
    offset = node('ShaderNodeVectorMath', -2120, -1130)
    offset.operation = 'DOT_PRODUCT'
    link(pos, offset.inputs[0])
    offset.inputs[1].default_value = (0.87, -1.19, 0)  # Blender Y = -Web Z
    phase = node('ShaderNodeMath', -1890, -950)
    phase.operation = 'SUBTRACT'
    link(clock.outputs[0], phase.inputs[0])
    link(offset.outputs['Value'], phase.inputs[1])
    wave = node('ShaderNodeMath', -1680, -950)
    wave.operation = 'SINE'
    link(phase.outputs[0], wave.inputs[0])
    fade = node('ShaderNodeMapRange', -1410, -950)
    fade.interpolation_type = 'SMOOTHSTEP'
    fade.inputs['From Min'].default_value = -0.45
    fade.inputs['From Max'].default_value = 0.92
    fade.inputs['To Max'].default_value = 10.0  # The floor emission strength is 0.23.
    link(wave.outputs[0], fade.inputs['Value'])
    glow = node('ShaderNodeVectorMath', -1150, -570)
    glow.operation = 'SCALE'
    link(lamp.outputs['Color'], glow.inputs[0])
    link(fade.outputs[0], glow.inputs['Scale'])
    combine = node('ShaderNodeVectorMath', -770, -530)
    combine.operation = 'ADD'
    link(base, combine.inputs[0])
    link(glow.outputs[0], combine.inputs[1])
    return travelling_strips(nt, uv, clock.outputs[0], base, combine.outputs[0])


def artwork(nt,bsdf,name):
    # Project the same surface artwork as studio-art.js. Keep each image
    # inside the editable file, independent of the paths used during export.
    is_floor=name=='inlays'
    coords=nt.nodes.new('ShaderNodeTexCoord')
    coords.location=(-1420,0)
    uv=nt.nodes.new('ShaderNodeMapping')
    uv.location=(-1100,0)
    if is_floor:
        uv.inputs['Scale'].default_value=(1/22.4,1/16.8,1.)
        uv.inputs['Location'].default_value=(.5,.5,0)
    else:
        uv.inputs['Rotation'].default_value.x=-math.pi*.5
        if name=='agenda':
            uv.inputs['Scale'].default_value=(.9848,1.,.9778)
            uv.inputs['Location'].default_value=(.0076,.0111,0)
    card=nt.nodes.new('ShaderNodeTexImage')
    card.location=(-770,0)
    card.image=bpy.data.images.load(os.path.join(os.path.dirname(os.path.abspath(__file__)),name+'.png'))
    card.image.pack()
    nt.links.new(coords.outputs['Object' if is_floor else 'Generated'],uv.inputs['Vector'])
    if is_floor:
        geom=nt.nodes.new('ShaderNodeNewGeometry')
        geom.location=(-2480,0)
        uv.location=(-2060,0)
        nt.nodes.remove(coords)
        nt.links.new(geom.outputs['Position'],uv.inputs['Vector'])
    nt.links.new(uv.outputs['Vector'],card.inputs['Vector'])
    colour = emission = card.outputs['Color']
    if is_floor:
        colour, emission = route_lights(nt, geom.outputs['Position'], uv.outputs['Vector'], colour)
    nt.links.new(colour,bsdf.inputs['Base Color'])
    nt.links.new(emission,bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value=.60 if name=='ribbons' else .23

def style(m,model):
    code=finish(model,m.name)
    rgb=tuple((int(code[j:j+2],16)/255.)**2.2 for j in [0,2,4]) if code else tuple(m.diffuse_color[:3])
    alpha={'glass':.15,'fluted_glass':.17,'window':.47,'felt':.77}.get(m.name,1.)
    m.diffuse_color=(*rgb,alpha)
    m.use_nodes=True
    nt=m.node_tree
    # Keep only printed cutouts. Light the suits and visors without photo textures.
    mask=next((n.image for n in nt.nodes if n.type=='TEX_IMAGE' and n.image),None) if m.name in ('paper_tray_mat','decal','transparent') else None
    nt.nodes.clear()
    output=nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf=nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.location=(-400,0)
    bsdf.inputs['Base Color'].default_value=(*rgb,1)
    lens=m.name.startswith('Visor ')
    suit=m.name in ('BodyColor','VisorRim')
    bsdf.inputs['Roughness'].default_value=.20 if lens else .53 if suit else .25 if alpha<1 else .78
    if suit or lens:
        bsdf.inputs['Coat Weight'].default_value=.68 if lens else .19
        bsdf.inputs['Coat Roughness'].default_value=.16 if lens else .38
    if lens:
        bsdf.inputs['Metallic'].default_value=.14
        bsdf.inputs['Emission Color'].default_value=(*rgb,1)
        bsdf.inputs['Emission Strength'].default_value=.22
    bsdf.inputs['Alpha'].default_value=alpha
    if model=='Room' and m.name.lower() in ('baked_floor','floor'):
        bsdf.inputs['Emission Color'].default_value=(1,1,1,1)
        bsdf.inputs['Emission Strength'].default_value=.22
        bsdf.inputs['Roughness'].default_value=.68
    if model=='bk-whiteboard' and m.name=='Plane.004_Baked':
        artwork(nt,bsdf,'agenda')
    if model=='Room' and m.name.lower()=='baked_floor':
        artwork(nt,bsdf,'inlays')
    if model=='bk-tv-55' and m.name.lower()=='plane_baked':
        artwork(nt,bsdf,'ribbons')
    if model=='Desk laminate':
        bsdf.inputs['Roughness'].default_value=.24
        bsdf.inputs['Metallic'].default_value=.13
    if model=='bk-whiteboard' and m.name.startswith('Paint '):
        bsdf.inputs['Emission Color'].default_value=(*rgb,1)
        bsdf.inputs['Emission Strength'].default_value=.32
    gradient=None
    if model=='Room':
        gradient={'felt':(.60,.85,'193acd','d2f6ff'),
                  'window':(.85,2.12,'619dff','f5fbff'),
                  'glass':(.1,2.42,'2344cd','85eaff'),
                  'fluted_glass':(.1,2.42,'2344cd','85eaff')}.get(m.name)
    elif model=='bk-fluted-sideboard' and 'lacquer' in m.name.lower():gradient=(.18,.82,'8babee','deeeff')
    elif model=='kit-reception' and 'wood' in m.name.lower():gradient=(.045,.52,'1637c1','5dbeff')
    elif model=='Desk laminate':gradient=(.426,.48,'1235c7','70c4ff')
    if gradient:
        bottom,top,low,high=gradient
        coords=nt.nodes.new('ShaderNodeNewGeometry')
        coords.location=(-1470,0)
        xyz=nt.nodes.new('ShaderNodeSeparateXYZ')
        xyz.location=(-1270,0)
        height=nt.nodes.new('ShaderNodeMapRange')
        height.location=(-1060,0)
        height.interpolation_type='SMOOTHSTEP'
        height.inputs['From Min'].default_value=bottom
        height.inputs['From Max'].default_value=top
        tint=nt.nodes.new('ShaderNodeMixRGB')
        tint.location=(-800,0)
        for j,code in enumerate((low,high),1):
            tint.inputs[j].default_value=tuple((int(code[k:k+2],16)/255.)**2.2 for k in (0,2,4))+(1.,)
        nt.links.new(coords.outputs['Position'],xyz.inputs[0])
        nt.links.new(xyz.outputs['Z'],height.inputs[0])
        nt.links.new(height.outputs['Result'],tint.inputs[0])
        nt.links.new(tint.outputs[0],bsdf.inputs['Base Color'])
        nt.links.new(tint.outputs[0],bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value=.26
    if mask:
        tex=nt.nodes.new('ShaderNodeTexImage')
        tex.location=(-780,-170)
        tex.image=mask
        nt.links.new(tex.outputs['Alpha'],bsdf.inputs['Alpha'])
    nt.links.new(bsdf.outputs['BSDF'],output.inputs['Surface'])

if st.get('look')=='cobalt':
    desk_laminates()
    seen=set()
    for o in S.objects:
        if o.type!='MESH':continue
        model=re.sub(r' [0-9]+$','',o.users_collection[0].name)
        for slot in o.material_slots:
            m=slot.material
            if m and m not in seen:
                style(m,model)
                seen.add(m)
    # Keep a white backdrop separate from the sky that lights the miniature.
    world=S.world.node_tree
    sky=world.nodes['Background']
    sky.inputs[0].default_value=(.85,.916,1.,1.)
    sky.inputs[1].default_value=.92
    camera=world.nodes.new('ShaderNodeLightPath')
    camera.location=(-950,320)
    white=world.nodes.new('ShaderNodeMixRGB')
    white.location=(-560,100)
    white.inputs[1].default_value=(.85,.916,1.,1.)
    white.inputs[2].default_value=(32.,32.,32.,1.)
    world.links.new(camera.outputs['Is Camera Ray'],white.inputs[0])
    world.links.new(white.outputs[0],sky.inputs[0])
    S.objects['Sun'].data.energy=4.4
    S.objects['Sun'].data.color=(1.,.969,.92)
    S.objects['Sun'].data.angle=.23
    S.view_settings.view_transform='AgX'
    S.view_settings.look='AgX - Medium High Contrast'
    S.view_settings.exposure=.52
    S.camera.data.ortho_scale=30.5
    S.camera.rotation_euler.x=math.radians(58)
    S.camera.location=S.camera.rotation_euler.to_matrix().col[2]*60
    S.render.resolution_x=1800
    S.render.resolution_y=1200
    S.render.resolution_percentage=100
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                view=area.spaces.active
                view.shading.color_type='MATERIAL'
                view.shading.show_cavity=True
                view.overlay.show_overlays=False
                view.region_3d.view_perspective='CAMERA'
                view.region_3d.view_camera_zoom=1
    # Remove the now-unused photo maps, never the armatures, actions or UVs.
    bpy.data.orphans_purge(do_recursive=True)
S.frame_set(1)
bpy.context.view_layer.update()
S.render.fps=24
S.frame_end=300
report.update(characters=len(palette),actions=sorted(a.name for a in dst.actions if a))
all_meshes=set(o.data for o in S.objects if o.type=='MESH')
report.update(uniqueMeshes=len(all_meshes),quads=sum(len(m.polygons) for m in all_meshes),
             nonQuads=sum(int((read(m.polygons,'loop_total')!=4).sum()) for m in all_meshes))
# Report only objects still in the final scene, after removing runtime markers.
report['meshes']=[row for row in report['meshes'] if row['name'] in {m.name for m in all_meshes}]
report['meshes'].append(dict(name=body_name,quads=len(skin.data.polygons),uv=len(skin.data.uv_layers)))
assert not report['nonQuads']
assert len(report['actions'])>=13
print('QA', {k:v for k,v in report.items() if k!='meshes'},flush=True)
bpy.ops.wm.save_as_mainfile(filepath=out,compress=True)
json.dump(report,open(os.path.splitext(out)[0]+'.json','w'),indent=2)
