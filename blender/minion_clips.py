"""The office's clips for the Minion rig, written straight onto its deform bones (used by export_minion.py).

Poses are built in the armature's own space: the character faces -Y, +Z is up and its left hand is on +X.
Each clip is a list of armature-space poses, one per frame, built from the rig's neutral stance ("Stop") by a few
operations per bone, applied parent first: aim the bone along a direction, turn it about an axis, move it.
"""
import math

from mathutils import Matrix, Quaternion, Vector

FWD, BACK, UP, DOWN, LEFT, RIGHT = (Vector(v) for v in ((0, -1, 0), (0, 1, 0), (0, 0, 1), (0, 0, -1), (1, 0, 0), (-1, 0, 0)))
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
L, R = 'Left', 'Right'


def b(name):
    return 'mixamorig:' + name


class Rig:
    def __init__(self, DEF, PAR, REL, REST, base_pose):
        self.DEF, self.PAR, self.REL, self.REST = DEF, PAR, REL, REST
        self.base = {n: REL[n].inverted() @ ((base_pose[PAR[n]].inverted() @ base_pose[n]) if PAR[n] else base_pose[n])
                     for n in DEF}
        self.stance = base_pose

    def pose(self, ops):
        """ops: {bone: [('aim', direction, weight), ('turn', axis, radians), ('move', offset)]}, all in armature space."""
        out = {}
        for n in self.DEF:
            P = out[self.PAR[n]] if self.PAR[n] else Matrix.Identity(4)
            M = P @ self.REL[n] @ self.base[n]          # where the bone is once its parent has moved, before its own change
            for op in ops.get(n, ()):
                kind = op[0]
                if kind == 'move':
                    M = Matrix.Translation(op[1]) @ M
                    continue
                if kind == 'aim':
                    cur = (M.to_3x3() @ Y).normalized()
                    q = cur.rotation_difference(Vector(op[1]).normalized())
                    if len(op) > 2 and op[2] < 1:
                        q = Quaternion().slerp(q, op[2])
                else:
                    q = Quaternion(Vector(op[1]).normalized(), op[2])
                head = M.translation.copy()
                M = Matrix.Translation(head) @ q.to_matrix().to_4x4() @ Matrix.Translation(-head) @ M
            out[n] = M
        return out

    def head_of(self, n):
        return self.stance[n].translation.copy()


def add(ops, bone, *op):
    ops.setdefault(bone, []).append(op)
    return ops


def frames(fps, seconds):
    n = max(2, int(round(fps * seconds)))
    return [i / n for i in range(n + 1)]       # 0..1 inclusive: the last pose equals the first, so the loop closes


def side(v, s):
    """A direction written for the left side (+X), mirrored for the right."""
    v = Vector(v)
    return v if s == L else Vector((-v.x, v.y, v.z))


def arms(ops, s, upper, fore, hand=None):
    add(ops, b(s + 'Arm'), 'aim', side(upper, s))
    add(ops, b(s + 'ForeArm'), 'aim', side(fore, s))
    if hand is not None:
        add(ops, b(s + 'Hand'), 'aim', side(hand, s))


def breathe(ops, t, cycles=1, depth=0.025):
    """A slow rise and fall of the chest and a little sway of the head (t: 0..1 through the clip)."""
    w = math.sin(2 * math.pi * cycles * t)
    add(ops, b('Spine1'), 'turn', X, -depth * w)
    add(ops, b('Head'), 'turn', Y, 0.03 * math.sin(2 * math.pi * cycles * t + 1.1))


def blink(ops, t, at=0.37, span=0.045):
    """One blink at fraction `at` of the clip: the upper lid drops over the eye and lifts again."""
    k = (t - at) / span
    c = math.sin(math.pi * k) if 0 <= k <= 1 else 0
    if c:
        add(ops, 'upper eyelid', 'turn', X, 0.75 * c)
        add(ops, 'lower eyelid', 'turn', X, -0.2 * c)


def jaw(ops, t, cycles, open_=0.14):
    """Chatter: the lower jaw opens and closes, unevenly so it reads as speech, not a metronome."""
    w = 0.5 + 0.5 * math.sin(2 * math.pi * cycles * t) * math.sin(2 * math.pi * 3 * t + 0.6)
    add(ops, 'lower jaw', 'turn', X, open_ * abs(w))


def seated(ops, lift):
    """On a chair: hips raised to the seat, thighs forward along it, shins and feet hanging over its front."""
    add(ops, b('Hips'), 'move', lift)
    for s in (L, R):
        add(ops, b(s + 'UpLeg'), 'aim', side((0.12, -1, -0.05), s))
        add(ops, b(s + 'Leg'), 'aim', side((0.04, -0.4, -1), s))
        add(ops, b(s + 'Foot'), 'aim', side((0.05, -1, -0.45), s))


def author(rig, seat, bottom, fps):
    """{clip name: [armature-space pose per frame]}. seat: chair-top height, bottom: the body's lowest point at rest
    (rig units). Every clip loops: its last pose is its first."""
    hips = rig.head_of(b('Hips'))
    lift = Vector((0, 0, seat - bottom + 0.004))
    clips = {}

    def clip(name, seconds, build):
        clips[name] = [rig.pose(build(t)) for t in frames(fps, seconds)]

    def idle(t):
        ops = {}
        breathe(ops, t, 2)
        sway = 0.04 * math.sin(2 * math.pi * 2 * t)
        for s in (L, R):
            arms(ops, s, (0.32, -0.05 + sway, -1), (0.18, -0.4 + sway, -1))
        blink(ops, t)
        return ops

    def sit(t):
        ops = {}
        seated(ops, lift)
        breathe(ops, t, 2)
        for s in (L, R):
            arms(ops, s, (0.35, -0.25, -1), (0.1, -1, -0.55))          # hands resting on the lap
        blink(ops, t, at=0.62)
        return ops

    def typing(t):
        ops = {}
        seated(ops, lift)
        add(ops, b('Spine'), 'turn', X, 0.06)
        add(ops, b('Head'), 'turn', X, 0.07 + 0.02 * math.sin(2 * math.pi * 2 * t))
        for i, s in enumerate((L, R)):
            arms(ops, s, (0.3, -0.9, -0.25), (-0.3, -1, 0.05))          # hands at the desk's height, over its front edge
            tap = math.sin(2 * math.pi * 6 * t + i * math.pi) * math.sin(2 * math.pi * 2 * t + i)
            add(ops, b(s + 'Hand'), 'turn', side(X, s), 0.22 * tap)
        blink(ops, t, at=0.71, span=0.09)
        return ops

    def talk_arms(ops, t):
        g = math.sin(2 * math.pi * 2 * t)
        arms(ops, L, (0.5, -0.45, -0.75), (0.15, -1, 0.15 + 0.3 * g))       # one hand makes the point
        arms(ops, R, (0.3, -0.1, -1), (0.15, -0.45, -1))
        add(ops, b('Head'), 'turn', X, 0.05 * math.sin(2 * math.pi * 4 * t))
        add(ops, b('Spine1'), 'turn', Z, 0.05 * g)
        jaw(ops, t, 8)

    def talk(t):
        ops = {}
        breathe(ops, t, 1, 0.015)
        talk_arms(ops, t)
        blink(ops, t, at=0.55, span=0.09)
        return ops

    def sit_talk(t):
        ops = {}
        seated(ops, lift)
        talk_arms(ops, t)
        return ops

    def sit_cheer(t):
        ops = {}
        w = math.sin(2 * math.pi * 3 * t)
        seated(ops, lift + Vector((0, 0, 0.012 * abs(math.sin(2 * math.pi * 3 * t)))))   # a little bounce on the seat
        for i, s in enumerate((L, R)):
            k = w if i == 0 else -w
            arms(ops, s, (0.5, -0.15, 0.85), (0.3 + 0.3 * k, -0.15, 1))                    # both arms up, waving
        add(ops, b('Spine1'), 'turn', Z, 0.06 * w)
        add(ops, b('Head'), 'turn', X, -0.08)                                              # chin up
        jaw(ops, t, 6, 0.16)
        return ops

    def wave(t):
        ops = {}
        breathe(ops, t, 1, 0.015)
        arms(ops, L, (0.32, -0.05, -1), (0.18, -0.4, -1))
        w = math.sin(2 * math.pi * 3 * t)
        arms(ops, R, (0.6, -0.25, 0.75), (0.25 + 0.45 * w, -0.2, 1))
        add(ops, b('Spine1'), 'turn', Y, -0.06)
        add(ops, b('Head'), 'turn', Y, 0.05 * w)
        jaw(ops, t, 4, 0.09)
        return ops

    clip('Idle', 4, idle)
    clip('Sit', 4, sit)
    clip('Typing', 2, typing)
    clip('Talk', 2, talk)
    clip('SitTalk', 2, sit_talk)
    clip('SitCheer', 2, sit_cheer)
    clip('Wave', 2, wave)
    return clips
