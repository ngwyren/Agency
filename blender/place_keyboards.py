"""Puts each computer's keyboard and mouse at the front edge of its desk, within a seated Minion's reach:
    python3 place_keyboards.py <app scene dir>      (after stream_lods.cjs and split_keyboards.cjs)
A Minion's goggles stick out further than its short arms reach, so nothing may stand between its face and the screen:
the keyboard set (split off the iMac and the Mac Studio set by split_keyboards.cjs) lies MARGIN (6 cm) in from the
desk's edge, close enough to reach and far enough not to look about to fall off,
its keys centred on the chair, and the screen stands about 30 cm behind the keys (at the back of the desk it looked far away). It also puts the computers, chairs, phones
and SEAT_ anchors where build_office_plan.py now puts them, so an office built before that matches too.
Idempotent: every position is worked out from the desks, and earlier keyboards are taken away first."""
import json, math, struct, sys

DIR = sys.argv[1]
man = json.load(open(f'{DIR}/stream.json'))
man['instances'] = [r for r in man['instances'] if not r['m'].endswith('-keyboard')]
I, M = man['instances'], man['models']
pos = lambda r: (r['t'][12], r['t'][13], r['t'][14])
yaw = lambda r: math.atan2(r['t'][8], r['t'][10])


def setpos(r, x, z):
    r['t'][12] = round(x, 4)
    r['t'][14] = round(z, 4)


def near(model, x, z, rad):
    best = None
    for r in I:
        if r['m'] != model:
            continue
        p = pos(r)
        d = math.hypot(p[0] - x, p[2] - z)
        if d < rad and (best is None or d < best[0]):
            best = (d, r)
    return best and best[1]


def keyboard(comp, x, z, edge):
    """The keyboard set of computer `comp`, facing the sitter as the computer does, its keys centred on x and its front
    MARGIN in from the edge at `edge` (a z). The model's +z points at the sitter."""
    kb = comp['m'] + '-keyboard'
    K, t = M[kb], comp['t']
    lx, lz = (K['keys'][0][0] + K['keys'][1][0]) / 2, K['box'][1][2]     # the keys' middle and the set's front, own space
    to = 1 if t[10] > 0 else -1                                            # which way the model's +z points in z
    r = {'m': kb, 't': list(t)}
    # origin = W - R·L, with R's columns t[0:3] (x) and t[8:11] (z)
    wx, wz = x, edge - to * MARGIN
    r['t'][12] = round(wx - t[0] * lx - t[8] * lz, 4)
    r['t'][14] = round(wz - t[2] * lx - t[10] * lz, 4)
    I.append(r)
    K['copies'] = K.get('copies', 0) + 1
    return r


for k in M:
    if k.endswith('-keyboard'):
        M[k]['copies'] = 0
MARGIN = .06                                   # the keyboard set's front, in from the desk's edge: 1 cm looked about to fall off
EDGE = .4055                                   # the Electric desk's half depth
SEAT_BACK = .85                                # the chair's distance from the desk's middle
SMALL = ('CJ', 'Franklin', 'Trevor')           # the smaller Minion (staff2.glb): its belly is rounder, its chair 6 cm further
SEATS = {}
for r in [r for r in I if r['m'] == 'electric-desk']:
    x, _, z = pos(r)
    d = 1 if abs(yaw(r)) > 1.5 else -1         # turned round: the sitter is on +z
    mac = near('apple-imac-2024', x - .15, z - d * .15, .2)
    setpos(mac, x - .15, z - d * .08)          # the screen 30 cm behind the keys, looking back at the sitter
    keyboard(mac, x - .1, z, z + d * EDGE)     # the keys on the chair's line (build_office_plan.workplace: x - .1)
    if r.get('n'):                             # the chair stands back: a Minion's belly is rounder than the seat finder allows
        who = r['n'][5:]                       # for, and stays clear of the desk's edge
        ch = near('hm-embody-chair-white-white', x - .1, z + d * .84, .1)
        back = SEAT_BACK + (.06 if who in SMALL else 0)
        setpos(ch, x - .1, z + d * back)
        SEATS['SEAT_' + who] = (x - .1, round(z + d * back, 4))
    ph = near('iphone-17-pro-and-macbook-m4-pro-set-iphone', x + .15, z + d * .22, .3) or near('iphone-17-pro-and-macbook-m4-pro-set-iphone', x - .5, z + d * .25, .05)
    if ph:                                     # the phone to the left of the keyboard, clear of the mouse
        setpos(ph, x - .5, z + d * .25)

# Michael: the keyboard at his desk's front edge (z -5.41), the Mac Studio set 28 cm behind it, his chair 0.37 m off the edge
studio = near('mac-studio-computer-set', -8.3, -4.9, .15)
setpos(studio, -8.3, -4.95)
keyboard(studio, -8.3, 0, -5.41)
SEAT_M = (-8.3, -5.78)
setpos(near('executive-chair', -8.3, -6.05, .3), *SEAT_M)
# you, at the reception counter (front edge z 6.7825): the keyboard at its edge, the iMac 29 cm behind it, both centred
# on your chair, 0.4 m off the edge
you = near('apple-imac-2024', -.2, 6.42, .3)
setpos(you, 0, 6.31)
keyboard(you, 0, 0, 6.7825)
SEAT_Y = (0, 7.18)
setpos(near('office-chair', 0, 7.2, .1), *SEAT_Y)
json.dump(man, open(f'{DIR}/stream.json', 'w'), separators=(',', ':'))

# the shell's seat anchors
p = f'{DIR}/stream/shell.glb'
b = open(p, 'rb').read()
jl = struct.unpack('<I', b[12:16])[0]
j = json.loads(b[20:20 + jl])
rest = b[20 + jl:]
SEATS.update(SEAT_Daniel=SEAT_M, SEAT_You=SEAT_Y)
for n in j['nodes']:
    if n.get('name') in SEATS:
        n['translation'][0], n['translation'][2] = SEATS.pop(n['name'])
assert not SEATS, SEATS
js = json.dumps(j, separators=(',', ':')).encode()
js += b' ' * (-len(js) % 4)
out = b[:12] + struct.pack('<I', len(js)) + b'JSON' + js + rest
out = out[:8] + struct.pack('<I', len(out)) + out[12:]
open(p, 'wb').write(out)
print('done; instances', len(I), {k: M[k]['copies'] for k in M if k.endswith('-keyboard')})
