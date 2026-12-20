"""The office's clips for the Minion rigs, written straight onto its deform bones (used by export_minion.py).

Poses are built in the armature's own space: the character faces -Y, +Z is up and its left hand is on +X.
Each clip is a list of armature-space poses, one per frame, built from the rig's neutral stance by a few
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

    def local(self, n, v):
        """An armature-space vector as seen from bone n in the stance (for a 'point' op)."""
        return self.stance[n].to_quaternion().inverted() @ Vector(v)

    def pose(self, ops):
        """ops: {bone: [('aim', direction, weight), ('point', local vector, direction), ('turn', axis, radians),
        ('move', offset)]}, all in armature space. 'aim' turns the bone's own axis onto the direction; 'point' turns a
        vector fixed in the bone (from its head to its child's head, say) onto it, which is what a leg needs."""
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
                elif kind == 'point':
                    cur = (M.to_quaternion() @ Vector(op[1])).normalized()
                    q = cur.rotation_difference(Vector(op[2]).normalized())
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


def seated(ops, lift, deep=False):
    """On a chair: hips raised to the seat, thighs forward along it, shins and feet hanging over its front. deep: on a
    sofa or an armchair, whose cushion reaches further forward than a Minion's legs: the legs lie out along it, toes up,
    and the body leans back a little into the backrest."""
    add(ops, b('Hips'), 'move', lift)
    if deep:
        add(ops, b('Hips'), 'turn', X, -0.12)
    for s in (L, R):
        add(ops, b(s + 'UpLeg'), 'aim', side((0.12, -1, -0.05), s))
        if deep:
            add(ops, b(s + 'Leg'), 'aim', side((0.1, -1, 0.06), s))
            add(ops, b(s + 'Foot'), 'aim', side((0.08, -0.35, 1), s))
        else:
            add(ops, b(s + 'Leg'), 'aim', side((0.04, -0.4, -1), s))
            add(ops, b(s + 'Foot'), 'aim', side((0.05, -1, -0.45), s))


def lap(ops, s):
    """A hand resting on the lap, the arm close to the body (an armchair's arms are right beside it)."""
    arms(ops, s, (0.16, -0.5, -1), (-0.45, -1, -0.2))


WALK_CYCLE = 0.875   # seconds: one cycle (two steps) as written; the app plays it about twice as fast (21 frames at 24/s)


def walk_cycle(rig, fps, seconds, log=print, yaw=0.30, sink=0.14, duty=0.58, body=None):
    """The walk: a Minion's waddle. Its legs are a hand long, so most of the stride comes from the hips, as with a
    penguin: the pelvis swings each hip forward with its foot, and the body rocks over the foot on the ground. Each foot
    is placed by two-bone IK: on the ground it slides back under the body at exactly the walking speed (so in the office
    it stays put on the floor), in the air it swings forward, toes up to clear the floor.
    Returns the poses and the speed it walks at (rig units a second, played at its own rate). The clip is written slower
    than it is played (the app speeds it up to the walking speed): more frames in a step, smoother at 24 a second.
    body: for another rig, what the body above the hips does (body(ops, t, c, over, yaw, roll); c: 1 as the left foot
    lands, over: 1 over the left foot), in place of the Minion's back, head and arms."""
    DUTY = duty                       # share of the cycle a foot is on the ground
    legs = {}
    for s in (L, R):
        up, kn, an, toe = (rig.head_of(b(s + n)) for n in ('UpLeg', 'Leg', 'Foot', 'ToeBase'))
        legs[s] = dict(ankle=an, l1=(kn - up).length, l2=(an - kn).length, half=abs(up.x),
                       thigh=rig.local(b(s + 'UpLeg'), kn - up), shin=rig.local(b(s + 'Leg'), an - kn),
                       foot=rig.local(b(s + 'Foot'), toe - an), sole=(toe - an).normalized())
    leg = legs[L]['l1'] + legs[L]['l2']
    half = legs[L]['half']
    YAW, ROLL, SWAY = yaw, 0.08, 0.10 * half              # the waddle: hips turn, the body rocks and shifts over the foot
    SINK, BOB, LIFT = sink * leg, 0.05 * leg, 0.38 * leg  # knees bent, a bob each step, how high a foot lifts

    def upper(t):
        """Hips, back, head and arms at t (0..1 through the cycle); the left foot lands at 0, the right at 0.5."""
        ops = {}
        c = math.cos(2 * math.pi * t)
        over = math.cos(2 * math.pi * (t - DUTY / 2))      # 1 over the left foot (mid-stance), -1 over the right
        add(ops, b('Hips'), 'move', Vector((SWAY * over, 0, -SINK + BOB * math.cos(4 * math.pi * (t - DUTY / 2)))))
        add(ops, b('Hips'), 'turn', Z, -YAW * c)            # the left hip forward as the left foot lands
        add(ops, b('Hips'), 'turn', Y, ROLL * over)         # leaning over the foot on the ground
        if body:
            body(ops, t, c, over, YAW, ROLL)
            return ops
        add(ops, b('Spine'), 'turn', Z, 0.55 * YAW * c)     # the back turns most of it out again, the head the rest
        add(ops, b('Spine1'), 'turn', Y, -0.45 * ROLL * over)
        add(ops, b('Head'), 'turn', Z, 0.3 * YAW * c)
        add(ops, b('Head'), 'turn', Y, -0.3 * ROLL * over)
        for s, k in ((L, c), (R, -c)):                      # each arm swings with the opposite leg
            arms(ops, s, (0.34, -0.02 + 0.32 * k, -1), (0.2, -0.38 + 0.36 * k, -1))
        return ops

    def foot(s, t, sweep):
        """Where the ankle is (armature space) and how far the toes tip up."""
        a = legs[s]['ankle']
        ph = (t + (0.5 if s == R else 0)) % 1
        if ph < DUTY:                                      # on the ground: from in front to behind, at a steady speed
            return Vector((a.x, a.y - sweep / 2 + sweep * ph / DUTY, a.z)), 0.0
        u = (ph - DUTY) / (1 - DUTY)                       # in the air: back to the front, eased, lifted
        return Vector((a.x, a.y + sweep / 2 - sweep * (1 - math.cos(math.pi * u)) / 2, a.z + LIFT * math.sin(math.pi * u))), \
            -0.4 * math.sin(math.pi * u)

    ts = frames(fps, seconds)
    tops = [(t, upper(t)) for t in ts]
    hips_at = [rig.pose(ops) for _, ops in tops]

    def reach(sweep):
        worst = 0
        for (t, _), P in zip(tops, hips_at):
            for s in (L, R):
                A, _ = foot(s, t, sweep)
                worst = max(worst, (A - P[b(s + 'UpLeg')].translation).length / (legs[s]['l1'] + legs[s]['l2']))
        return worst

    sweep = 3 * leg                                        # the longest stride the legs reach without locking straight
    while sweep > 0.2 * leg and reach(sweep) > 0.97:
        sweep *= 0.97
    poses, err = [], 0
    for (t, ops), P in zip(tops, hips_at):
        for s in (L, R):
            g = legs[s]
            A, tip = foot(s, t, sweep)
            H = P[b(s + 'UpLeg')].translation
            D = A - H
            d = min(D.length, 0.995 * (g['l1'] + g['l2']))
            u = D.normalized()
            pole = (FWD - u * u.dot(FWD)).normalized()     # knees bend forward
            ca = max(-1, min(1, (g['l1'] ** 2 + d * d - g['l2'] ** 2) / (2 * g['l1'] * d)))
            th = u * ca + pole * math.sqrt(1 - ca * ca)
            K = H + th * g['l1']
            add(ops, b(s + 'UpLeg'), 'point', g['thigh'], th)
            add(ops, b(s + 'Leg'), 'point', g['shin'], A - K)
            add(ops, b(s + 'Foot'), 'point', g['foot'], Matrix.Rotation(tip, 3, X) @ g['sole'])
        pose = rig.pose(ops)
        for s in (L, R):
            err = max(err, (pose[b(s + 'Foot')].translation - foot(s, t, sweep)[0]).length)
        poses.append(pose)
    speed = sweep / (DUTY * seconds)
    log('walk: leg', round(leg, 4), 'stride', round(sweep / DUTY, 4), 'sweep', round(sweep, 4), 'reach',
        round(reach(sweep), 3), 'ankle error', round(err, 5), 'speed', round(speed, 4), 'rig units/s')
    return poses, speed


def author(rig, seat, bottom, fps, cheer=False, log=print, walk=None):
    """({clip name: [armature-space pose per frame]}, the walk's speed in rig units a second at the clip's own rate).
    seat: chair-top height, bottom: the body's lowest point at rest (rig units); cheer: also write a standing Cheer
    (for a rig with no dance of its own); walk: the waddle's shape (walk_cycle's yaw, sink, duty). Every clip loops: its last pose is its first. The face (jaw, lids, eyes) is
    left out: the app moves it."""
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
        return ops

    def sit(t, deep=False):
        ops = {}
        seated(ops, lift, deep)
        breathe(ops, t, 2)
        for s in (L, R):
            lap(ops, s)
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
        return ops

    def talk_arms(ops, t):
        g = math.sin(2 * math.pi * 2 * t)
        arms(ops, L, (0.5, -0.45, -0.75), (0.15, -1, 0.15 + 0.3 * g))       # one hand makes the point
        arms(ops, R, (0.3, -0.1, -1), (0.15, -0.45, -1))
        add(ops, b('Head'), 'turn', X, 0.05 * math.sin(2 * math.pi * 4 * t))
        add(ops, b('Spine1'), 'turn', Z, 0.05 * g)

    def talk(t):
        ops = {}
        breathe(ops, t, 1, 0.015)
        talk_arms(ops, t)
        return ops

    def sit_talk(t, deep=False):
        ops = {}
        seated(ops, lift, deep)
        talk_arms(ops, t)
        if deep:
            lap(ops, R)                                                    # the other hand stays on the lap
        return ops

    def sit_cheer(t, deep=False):
        ops = {}
        w = math.sin(2 * math.pi * 3 * t)
        seated(ops, lift + Vector((0, 0, 0.012 * abs(math.sin(2 * math.pi * 3 * t)))), deep)   # a little bounce on the seat
        for i, s in enumerate((L, R)):
            k = w if i == 0 else -w
            arms(ops, s, (0.5, -0.15, 0.85), (0.3 + 0.3 * k, -0.15, 1))                    # both arms up, waving
        add(ops, b('Spine1'), 'turn', Z, 0.06 * w)
        add(ops, b('Head'), 'turn', X, -0.08)                                              # chin up
        return ops

    def wave(t):
        ops = {}
        breathe(ops, t, 1, 0.015)
        arms(ops, L, (0.32, -0.05, -1), (0.18, -0.4, -1))
        w = math.sin(2 * math.pi * 3 * t)
        arms(ops, R, (0.6, -0.25, 0.75), (0.25 + 0.45 * w, -0.2, 1))
        add(ops, b('Spine1'), 'turn', Y, -0.06)
        add(ops, b('Head'), 'turn', Y, 0.05 * w)
        return ops

    def cheer_up(t):
        ops = {}
        w = math.sin(2 * math.pi * 3 * t)
        hop = abs(math.sin(2 * math.pi * 3 * t))
        add(ops, b('Hips'), 'move', Vector((0, 0, 0.03 * hop)))                            # a little hop
        for i, s in enumerate((L, R)):
            k = w if i == 0 else -w
            arms(ops, s, (0.5, -0.15, 0.85), (0.3 + 0.3 * k, -0.15, 1))                    # both arms up, waving
        add(ops, b('Spine1'), 'turn', Z, 0.06 * w)
        add(ops, b('Head'), 'turn', X, -0.08)                                              # chin up
        return ops

    clips['Walk'], speed = walk_cycle(rig, fps, WALK_CYCLE, log, **(walk or {}))
    clip('Idle', 4, idle)
    clip('Sit', 4, sit)
    clip('Typing', 2, typing)
    clip('Talk', 2, talk)
    clip('SitTalk', 2, sit_talk)
    clip('SitCheer', 2, sit_cheer)
    clip('Wave', 2, wave)
    clip('SitDeep', 4, lambda t: sit(t, True))                 # the same three on a sofa or an armchair
    clip('SitDeepTalk', 2, lambda t: sit_talk(t, True))
    clip('SitDeepCheer', 2, lambda t: sit_cheer(t, True))
    if cheer:
        clip('Cheer', 2, cheer_up)
    return clips, speed
