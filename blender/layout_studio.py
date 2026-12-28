"""Apply the standing office's 90 cm plan to its stream manifest and glass shell.

python blender/layout_studio.py app/scene
Keeps the supplied shell, meshes, bindings, Y heights and source textures intact.
The output is also the placement input to the light bake and editable Blender scene.
"""
from pathlib import Path
import json
import struct
import sys

root = Path(sys.argv[1])
manifest = root / 'stream.json'
st = json.loads(manifest.read_text('utf-8'))
items = st['instances']
pitch = .9
step = pitch / 16
# Migrate earlier standing layouts without changing the other transforms.
removed = {'bk-water-bottle', 'bk-water-dispenser', 'bk-printer', 'bk-display-cabinet'}
items[:] = [item for item in items if item['m'] not in removed]
# Only the sideboard under the meeting room's TV stays, the first of the two.
boards = [item for item in items if item['m'] == 'bk-fluted-sideboard']
items[:] = [item for item in items if not any(item is board for board in boards[1:])]
st['models']['bk-fluted-sideboard']['copies'] = 1
for model in removed:
    st['models'].pop(model, None)
for marker in ('POI_coffee', 'POI_coffee.001', 'ZONE_Pantry'):
    st['marks'].pop(marker, None)
    if marker not in st['shellHide']:
        st['shellHide'].append(marker)
assert len(items) == 52 and st['look'] == 'cobalt'


def snap(x):
    return round(round(x / step) * step, 5)


placed = set()


def put(index, model, x, z):
    # Check each copy before writing so a reordered scene cannot silently
    # assign the layout to a different set of models.
    item = items[index]
    assert index not in placed and item['m'] == model, (index, item['m'], model)
    placed.add(index)
    item['t'][12], item['t'][14] = snap(x), snap(z)


def keyboard(idx, display):
    # Keyboard and mouse share one asset. The display's positive local
    # Z is its front, including the rotated Mac on the director's desk.
    t = items[display]['t']
    put(idx, items[display]['m'] + '-keyboard', t[12]+4*step*t[8], t[14]+4*step*t[10])


put(0,'kit-rug3',-8.55,-5.85)
put(1,'executive-office-desk',-9.225,-5.85)
put(2,'mac-studio-computer-set',-8.6625,-5.85)
keyboard(32,2)
put(3,'paper-piles-pile-5',-8.6625,-6.75)
for i,j,z in [(4,43,-6.3),(5,44,-5.4),(23,40,4.05),(24,41,4.95),(25,42,5.85)]:
    put(i,'kit-billy',-10.8,z)
    put(j,{40:'kit-books-a',41:'kit-books-b',42:'kit-books-c',43:'kit-books-c',44:'kit-books-a'}[j],-10.8,z)
put(6,'kit-rug2',-.9,-5.85)
put(7,'modern-white-conference-room-set',-.9,-5.85)
seats = {}
for j,x in enumerate((-1.8,0,1.8)):
    for side in (0,1):
        desk = 8+4*j+2*side
        dz = 1 if side==0 else -1
        put(desk,'electric-desk',x,.9+dz*.45)
        put(desk+1,'apple-imac-2024',x,.9+dz*.3375)
        keyboard(26+2*j+side,desk+1)
        seats['SEAT_'+items[desk]['n'].removeprefix('DESK_')]=[x,snap(.9+dz*1.2375)]
put(21,'kit-reception',0,6.3)
put(22,'apple-imac-2024',0,6.1875)
keyboard(33,22)
for i,x,z in [(20,1.2375,.61875),(34,.5625,.61875),(35,-1.2375,1.18125)]:
    put(i,'paper-piles-pile-5',x,z)
put(36,'bk-fluted-sideboard',-4.275,-5.85)
put(37,'bk-tv-55',-4.275,-5.85)
put(38,'bk-video-bar',-4.275,-5.85)
put(39,'bk-whiteboard',-4.5,2.25)
put(45,'bk-ipad-stand',-1.2375,1.575)
put(46,'bk-led-lamp',1.2375,1.125)
put(47,'bk-notebook',1.2375,1.51875)
put(48,'bk-calculator',-1.2375,.3375)
put(49,'bk-mesh-tray',-.5625,.61875)
put(50,'bk-ip-phone',1.2375,.225)
put(51,'bk-charger-stand',2.3625,.3375)
assert len(placed)==len(items)
for k,names in enumerate([('Tommy','CJ','Niko'),('Franklin','Jason','Trevor')]):
    for i,name in enumerate(names):
        seats['MEET_'+name]=[snap(-i*pitch), -7.0875 if k else -4.6125, 0 if k else 180]
st['marks'].update(seats)
st['marks'].update({
    'ZONE_Staff':[0,.9],'ZONE_Meeting':[-.9,-5.85],'ZONE_Director':[-8.55,-5.85],
    'ZONE_Approval':[0,5.4],'ZONE_Lounge':[-9.9,5.85],
    'SEAT_Daniel':[-9.45,-5.85,90],'MEET_Daniel':[-2.925,-5.85,90],
    'SEAT_You':[0,7.0875],'STAND_Report':[0,5.4],
    'POI_shelf':[-9.9,4.95],'POI_lounge':[-9.9,5.85,-90],
})
st['shellMove']['Divider']=[0,1.7,-.225]

# The fixed facade follows the original wall cut-outs. Partition spans
# terminate on its inside faces. The two door centres lie on travel lanes.
walls = [
    ((-11,-2.25),(-6.75,-2.25)), ((-5.85,-2.25),(-5.4,-2.25)),
    ((-5.4,-8),(-5.4,-2.25)), ((-4.5,-8),(-4.5,-3.15)),
    ((-4.5,-3.15),(1.35,-3.15)), ((2.25,-3.15),(2.7,-3.15)),
    ((2.7,-8),(2.7,-3.15)), ((-6.75,-2.25),(-5.85,-2.25)),
    ((1.35,-3.15),(2.25,-3.15)),
]
rails = [0,0,1,1,7,2,2,3,3,4,4,5,5,8,6,6]
posts = [(x,-2.25) for x in (-11,-9.9,-9,-7.875,-6.75,-5.85,-5.4,-6.75,-5.85)]
posts += [(-5.4,z) for z in (-8,-6.75,-5.625,-4.5,-3.375,-2.25)]
posts += [(-4.5,z) for z in (-8,-6.75,-5.85,-4.5,-3.15)]
posts += [(x,-3.15) for x in (-4.5,-3.375,-2.25,-1.125,0,1.35,2.25,2.7,1.35,2.25)]
posts += [(2.7,z) for z in (-8,-6.75,-5.85,-4.5,-3.15)]
blob = (root/'stream'/'shell.glb').read_bytes()
length = struct.unpack_from('<I',blob,12)[0]
doc = json.loads(blob[20:20+length])
assert blob[:4]==b'glTF' and blob[16:20]==b'JSON'
for n in doc['nodes']:
    name,_,suffix = n.get('name','').partition('.')
    if name not in ('Glass','Flutes','Mullion','Rail'):
        continue
    assert not any(k in n for k in ('matrix','translation','scale','rotation','children'))
    i = int(suffix or '0')
    acc = doc['meshes'][n['mesh']]['primitives'][0]['attributes']['POSITION']
    bounds = doc['accessors'][acc]
    lo,hi = bounds['min'],bounds['max']
    sx=sz=1
    if name=='Mullion':
        cx,cz=posts[i]
    else:
        (xa,za),(xb,zb) = walls[rails[i] if name=='Rail' else i]
        if xa!=xb: sx=(xb-xa)/(hi[0]-lo[0])
        if za!=zb: sz=(zb-za)/(hi[2]-lo[2])
        cx,cz=(xa+xb)/2,(za+zb)/2
    n['translation']=[cx-sx*(hi[0]+lo[0])/2,0,cz-sz*(hi[2]+lo[2])/2]
    n['scale']=[sx,1,sz]
# Suppress duplicate posts at the jambs and corners, keeping the wider door posts.
for i in (4,5,6,20,25,26,27):
    label='Mullion.%03d'%i
    if label not in st['shellHide']:st['shellHide'].append(label)
chunk=json.dumps(doc,separators=(',',':')).encode('utf-8')
chunk+=b' '*(-len(chunk)%4)
tail=blob[20+length:]
st['shell']='studio-shell.glb'
(root/'stream'/st['shell']).write_bytes(struct.pack('<4sIII4s',b'glTF',2,20+len(chunk)+len(tail),len(chunk),b'JSON')+chunk+tail)
manifest.write_text(json.dumps(st,separators=(',',':'),ensure_ascii=False)+'\n',encoding='utf-8')
print('Aligned', len(placed), 'assets,',len(posts),'frame positions and',len(st['marks']),'markers.')
