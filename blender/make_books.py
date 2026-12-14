"""Rows of books for the Billy bookcase (0.8 x 0.28 x 2.02 m): original simple boxes, spine out, pages on top.
glTF frame: x across the case, y up, +z out of the front. Writes <out>/kit-books-<v>.glb for each variant."""
import bpy, bmesh, random, sys, os
OUT = sys.argv[sys.argv.index('--') + 1]
TOPS = [0.10, 0.41, 0.725, 1.034, 1.364, 1.723]      # the shelf boards' upper faces
CEIL = [t - 0.018 for t in TOPS[1:]] + [2.016 - 0.018]  # the underside of the board above
X0, X1, BACK = -0.378, 0.378, -0.128
PAL = {'navy': '#2b3a55', 'burgundy': '#6e2a2f', 'forest': '#2f4a3a', 'ochre': '#b8893a', 'sand': '#d8cdb5',
       'white': '#ecebe6', 'charcoal': '#2e2e30', 'slate': '#5d6b78', 'terracotta': '#a65b3e', 'sage': '#8a9a82'}
def lin(c): return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
def mat(name, hexc, rough):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = [lin(int(hexc[i:i + 2], 16) / 255) for i in (1, 3, 5)] + [1]
    b.inputs['Roughness'].default_value = rough
    return m

def book(bm, mats, x, y, w, h, d, tilt=0.0, flat=False):
    """one book: x its left edge, y the board it stands on, w thick, h tall, d deep (glTF metres)"""
    import math
    if flat: w, h = h, w                                  # lying down: its height runs across the shelf
    # Blender: X = x, Y = -z, Z = y
    vs = [bm.verts.new((x + a * w, -(BACK + b * d), y + c * h)) for a in (0, 1) for b in (0, 1) for c in (0, 1)]
    if tilt:
        px, pz = (x + w, y) if tilt > 0 else (x, y)       # leaning over its foot corner
        cs, sn = math.cos(tilt), math.sin(tilt)
        for v in vs:
            dx, dz = v.co.x - px, v.co.z - pz
            v.co.x, v.co.z = px + dx * cs - dz * sn, pz + dx * sn + dz * cs
    idx = lambda a, b, c: vs[a * 4 + b * 2 + c]
    faces = [((0,0,0),(0,1,0),(0,1,1),(0,0,1)), ((1,0,0),(1,0,1),(1,1,1),(1,1,0)),     # sides
             ((0,0,0),(1,0,0),(1,1,0),(0,1,0)), ((0,0,1),(0,1,1),(1,1,1),(1,0,1)),     # bottom, top
             ((0,0,0),(0,0,1),(1,0,1),(1,0,0)), ((0,1,0),(1,1,0),(1,1,1),(0,1,1))]     # back, front (spine)
    for k, f in enumerate(faces):
        fc = bm.faces.new([idx(*p) for p in f])
        top = (k == 3) if not flat else (k in (0, 1))      # the pages show on top (lying: at its two ends)
        slot = mats['pages'] if top else mats['cover']
        for lp in fc.loops: lp[COL] = RGB[slot]

def variant(v, seed):
    random.seed(seed)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new('books'); ob = bpy.data.objects.new('kit-books-' + v, me)
    bpy.context.scene.collection.objects.link(ob)
    names = list(PAL)
    # one material, the colours in the vertices (one draw for the whole set; no picture to blur between spines)
    cols = ['#efe8d6'] + [PAL[n] for n in names]
    global RGB, COL
    RGB = [[lin(int(h[k:k + 2], 16) / 255) for k in (1, 3, 5)] + [1] for h in cols]
    m = bpy.data.materials.new('books'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = 'Color'
    nt.links.new(ca.outputs['Color'], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .6
    me.materials.append(m)
    mi = lambda key: 0 if key == 'pages' else 1 + names.index(key)
    bm = bmesh.new()
    COL = bm.loops.layers.float_color.new('Color')
    styles = ['full', 'group', 'two', 'full', 'group', 'two']
    random.shuffle(styles)
    for s, (y, ceil) in enumerate(zip(TOPS, CEIL)):
        room = ceil - y
        style = styles[s]
        series = random.sample(names, 3)                     # a shelf keeps to a few colours, as real shelves tend to
        def row(xa, xb, lean_end=False):
            x, hbase = xa, random.uniform(.19, min(.26, room - .03))
            while True:
                w = random.uniform(.018, .045)
                if x + w > xb: break
                h = min(room - .015, max(.15, hbase + random.uniform(-.03, .02)))
                d = random.uniform(.15, .21)
                c = random.choice(series) if random.random() < .8 else random.choice(names)
                book(bm, {'cover': mi(c), 'pages': mi('pages')}, x, y, w, h, d)
                x += w + random.uniform(0, .003)
            if lean_end and xb - x > .06:                    # the last one leans on the row
                w, h = random.uniform(.02, .035), min(room - .03, hbase)
                book(bm, {'cover': mi(random.choice(series)), 'pages': mi('pages')}, x + .002, y, w, h, .17, tilt=-0.28)
            return x
        def stack(xa, n):
            yy = y
            for _ in range(n):
                t, ln, d = random.uniform(.025, .04), random.uniform(.17, .23), random.uniform(.15, .2)
                book(bm, {'cover': mi(random.choice(names)), 'pages': mi('pages')}, xa + random.uniform(0, .015), yy, t, ln, d, flat=True)
                yy += t
        if style == 'full':
            row(X0, X1 - random.uniform(0, .05))
        elif style == 'group':
            side = random.random() < .5
            if side:
                row(X0, X0 + random.uniform(.38, .5), lean_end=True); stack(X1 - .25, random.randint(3, 5))
            else:
                stack(X0 + .01, random.randint(3, 5)); row(X0 + .3, X1)
        else:
            row(X0, X0 + random.uniform(.2, .28), lean_end=True); row(X1 - random.uniform(.2, .26), X1)
    bm.to_mesh(me); bm.free()
    ca_ = me.color_attributes['Color']; me.color_attributes.active_color = ca_
    me.color_attributes.render_color_index = me.color_attributes.active_color_index
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'kit-books-%s.glb' % v), export_format='GLB', use_selection=False,
                              export_yup=True, export_apply=True, export_vertex_color='ACTIVE')
    print('variant', v, len(me.polygons), 'faces,', len(me.materials), 'material')

for v, seed in (('a', 11), ('b', 23), ('c', 37)): variant(v, seed)
