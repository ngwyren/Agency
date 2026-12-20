"""The office's clips for the crewmate rig (used by export_crewmate.py), on the same machinery as the Minions' (minion_clips.py).

The crewmate is one bean: its head is its body, its legs are stubs and its hands float beside it, on arms nobody sees (the
exporter adds them, so the app's typing IK can reach for the keys). The rig was renamed to the Minions' bone names, so the
app drives both the same way. Two bones are kept quiet because the skin around them folds: the top of the head (HeadTop:
the dome and the visor) turns under 10 degrees, and the backpack never turns on its own. Everything the body does is the
hips' and the neck's ("Spine"), which carry the whole bean without a crease.

Poses are built in the armature's own space: the character faces -Y, +Z is up and its left hand is on +X.
"""
import math

from mathutils import Vector

from minion_clips import FWD, X, Y, Z, L, R, add, b, frames, side

WALK_CYCLE = 0.6   # seconds a cycle (two steps) as written: short legs, quick steps
KNEE_MAX = math.radians(20)   # the most a knee bends: past 25 degrees the stubs' skin folds
SIT_LEG = (0.0, -1, -0.12)    # the legs on a seat: straight out along the cushion (splayed, the thighs meet the armrests), a little down
HEAD_MAX = 0.15    # radians: the most HeadTop ever turns in a clip (the skin folds past 10 degrees, 0.17)


def arms(ops, s, upper, fore):
    add(ops, b(s + 'Arm'), 'aim', side(upper, s))
    add(ops, b(s + 'ForeArm'), 'aim', side(fore, s))


def head(ops, axis, angle):
    add(ops, b('HeadTop'), 'turn', axis, max(-HEAD_MAX, min(HEAD_MAX, angle)))


def float_hands(ops, t, cycles=2, k=1.0):
    """The hands at the sides, a little lower than modelled, bobbing as if on water (each a beat apart)."""
    for i, s in enumerate((L, R)):
        w = math.sin(2 * math.pi * cycles * t + i * 1.3)
        arms(ops, s, (0.78, -0.04, -0.62 + 0.06 * k * w), (0.82, -0.12, -0.56 + 0.1 * k * w))


def breathe(ops, t, cycles=1, depth=0.02):
    w = math.sin(2 * math.pi * cycles * t)
    add(ops, b('Spine'), 'turn', X, -depth * w)
    head(ops, Y, 0.025 * math.sin(2 * math.pi * cycles * t + 1.1))


def seated(ops, lift):
    """On a seat the way a crewmate sits: the bean on the cushion, its stubby legs straight out along it (bent down at
    the hips they would go into the cushion: they are shorter than the bean is deep). The crease this makes where the
    thighs meet the belly holds because the exporter evened out the weights there. A sofa is sat on as upright as a
    chair: leaning back, the backpack goes into the backrest (the bean and its pack are deeper than a sofa's seat)."""
    add(ops, b('Hips'), 'move', lift)
    for s in (L, R):
        add(ops, b(s + 'UpLeg'), 'aim', side(SIT_LEG, s))
        add(ops, b(s + 'Leg'), 'aim', side(SIT_LEG, s))


def walk(rig, fps, seconds, log, body, swing=0.42, duty=0.58, roll=0.1, lift=0.006):
    """The walk: short steps on straight legs, the bean rocking from foot to foot (a crewmate's waddle). A knee bent past
    25 degrees folds the skin of these stubs, so each leg swings from the hip, nearly straight: on the ground the foot
    slides back under the body at exactly the walking speed while the hips ride over it, as high as that leg holds them;
    in the air it swings forward, the hips' roll lifting that side clear of the floor. Returns the poses and the speed
    (rig units a second at the clip's own rate)."""
    legs = {}
    for s in (L, R):
        up, kn, an, toe = (rig.head_of(b(s + n)) for n in ('UpLeg', 'Leg', 'Foot', 'ToeBase'))
        legs[s] = dict(ankle=an, l1=(kn - up).length, l2=(an - kn).length, d0=(an - up).length, half=abs(up.x),
                       thigh=rig.local(b(s + 'UpLeg'), kn - up), shin=rig.local(b(s + 'Leg'), an - kn),
                       foot=rig.local(b(s + 'Foot'), toe - an), sole=(toe - an).normalized())
    d0 = legs[L]['d0']
    reach = d0 * math.sin(swing)                  # how far ahead of the hip a foot lands, and behind it leaves
    sway = 0.1 * legs[L]['half']

    def phase(s, t):
        return (t + (0.5 if s == R else 0)) % 1

    def foot(s, t):
        a = legs[s]['ankle']
        ph = phase(s, t)
        if ph < duty:
            return Vector((a.x, a.y - reach + 2 * reach * ph / duty, a.z)), True
        u = (ph - duty) / (1 - duty)
        return Vector((a.x, a.y + reach - 2 * reach * (1 - math.cos(math.pi * u)) / 2, a.z + lift * math.sin(math.pi * u))), False

    def upper(t, up=0.0):
        ops = {}
        c = math.cos(2 * math.pi * t)
        over = math.cos(2 * math.pi * (t - duty / 2))
        add(ops, b('Hips'), 'move', Vector((sway * over, 0, up)))
        add(ops, b('Hips'), 'turn', Z, -0.16 * c)
        add(ops, b('Hips'), 'turn', Y, roll * over)
        body(ops, t, c, over, 0.16, roll)
        return ops

    def solve(ops, P, t):
        bends = []
        for s in (L, R):
            g = legs[s]
            A, _ = foot(s, t)
            H = P[b(s + 'UpLeg')].translation
            D = A - H
            d = min(D.length, 0.9995 * (g['l1'] + g['l2']))
            u = D.normalized()
            pole = (FWD - u * u.dot(FWD)).normalized()
            ca = max(-1, min(1, (g['l1'] ** 2 + d * d - g['l2'] ** 2) / (2 * g['l1'] * d)))
            th = u * ca + pole * math.sqrt(1 - ca * ca)
            K = H + th * g['l1']
            add(ops, b(s + 'UpLeg'), 'point', g['thigh'], th)
            add(ops, b(s + 'Leg'), 'point', g['shin'], (H + u * d) - K)
            add(ops, b(s + 'Foot'), 'point', g['foot'], g['sole'])
            bends.append(math.degrees(th.angle((H + u * d) - K)))
        return bends

    poses, knee, err = [], 0, 0
    for t in frames(fps, seconds):
        P = rig.pose(upper(t))
        # the hips as high as the planted legs hold them: no higher than each reaches straight, no lower than each reaches
        # with its knee bent KNEE_MAX; when the two cannot both be had (one foot far ahead, the other far behind), the
        # front one, landing, is the one that bends
        hi, lo = [], []
        for s in (L, R):
            A, planted = foot(s, t)
            if not planted:
                continue
            g, H = legs[s], P[b(s + 'UpLeg')].translation
            flat2 = (A - H).xy.length ** 2
            bent = g['l1'] ** 2 + g['l2'] ** 2 + 2 * g['l1'] * g['l2'] * math.cos(KNEE_MAX)
            hi.append(math.sqrt(max(0, (0.9995 * (g['l1'] + g['l2'])) ** 2 - flat2)) + A.z - H.z)
            lo.append(math.sqrt(max(0, bent - flat2)) + A.z - H.z)
        up = min(hi) if min(hi) >= max(lo) else max(lo)
        ops = upper(t, up)
        knee = max(knee, *solve(ops, rig.pose(ops), t))
        pose = rig.pose(ops)
        for s in (L, R):
            err = max(err, (pose[b(s + 'Foot')].translation - foot(s, t)[0]).xy.length if foot(s, t)[1] else 0)
        poses.append(pose)
    speed = 2 * reach / (duty * seconds)
    log('walk: leg', round(d0, 4), 'step', round(2 * reach, 4), 'most knee bend', round(knee, 1), 'deg; planted foot slip',
        round(err, 5), 'speed', round(speed, 4), 'rig units/s')
    return poses, speed


def lap(ops, s):
    """A hand on the knee, the mitten resting forward over the thigh."""
    arms(ops, s, (0.45, -0.55, -0.7), (0.25, -0.85, -0.45))


def author(rig, seat, bottom, fps, log=print):
    """({clip name: [armature-space pose per frame]}, the walk's speed in rig units a second). seat: chair-top height,
    bottom: where the bean rests on a seat at rest (rig units). Every clip loops: its last pose is its first."""
    lift = Vector((0, 0, seat - bottom + 0.004))
    clips = {}

    def clip(name, seconds, build):
        clips[name] = [rig.pose(build(t)) for t in frames(fps, seconds)]

    def walk_body(ops, t, c, over, yaw, roll):
        add(ops, b('Spine'), 'turn', Z, 0.8 * yaw * c)          # the bean faces ahead while the hips swing
        add(ops, b('Spine'), 'turn', Y, -0.4 * roll * over)
        add(ops, b('Spine'), 'turn', X, -0.06)                  # leaning into the walk
        head(ops, Z, 0.15 * yaw * c)
        for s, k in ((L, c), (R, -c)):                          # each hand swings with the opposite foot
            arms(ops, s, (0.72, 0.3 * k, -0.62), (0.76, -0.1 + 0.42 * k, -0.52))

    def idle(t):
        ops = {}
        breathe(ops, t, 2)
        float_hands(ops, t, 2)
        return ops

    def sit(t):
        ops = {}
        seated(ops, lift)
        breathe(ops, t, 2)
        for s in (L, R):
            lap(ops, s)
        return ops

    def typing(t):
        ops = {}
        seated(ops, lift)
        add(ops, b('Spine'), 'turn', X, 0.02)                  # upright: the app leans the body in to the keys itself
        head(ops, X, 0.05 + 0.02 * math.sin(2 * math.pi * 2 * t))
        for i, s in enumerate((L, R)):
            arms(ops, s, (0.35, -0.85, -0.38), (0.12, -0.97, -0.2))    # hands out in front, over the keys
            tap = math.sin(2 * math.pi * 6 * t + i * math.pi) * math.sin(2 * math.pi * 2 * t + i)
            add(ops, b(s + 'Hand'), 'turn', side(X, s), 0.2 * tap)
        return ops

    def talk_arms(ops, t):
        g = math.sin(2 * math.pi * 2 * t)
        arms(ops, L, (0.62, -0.5, -0.55), (0.3, -0.92, 0.12 + 0.3 * g))   # one hand makes the point
        arms(ops, R, (0.78, -0.04, -0.62), (0.82, -0.12, -0.56))
        head(ops, X, 0.04 * math.sin(2 * math.pi * 4 * t))
        add(ops, b('Spine'), 'turn', Z, 0.06 * g)

    def talk(t):
        ops = {}
        breathe(ops, t, 1, 0.012)
        talk_arms(ops, t)
        return ops

    def sit_talk(t, deep=False):
        ops = {}
        seated(ops, lift)
        talk_arms(ops, t)
        if deep:
            lap(ops, R)
        return ops

    def arms_up(ops, w):
        for i, s in enumerate((L, R)):
            k = w if i == 0 else -w
            arms(ops, s, (0.7, -0.15, 0.7), (0.5 + 0.2 * k, -0.15, 1))       # up and out: never over the dome

    def sit_cheer(t):
        ops = {}
        w = math.sin(2 * math.pi * 3 * t)
        seated(ops, lift + Vector((0, 0, 0.01 * abs(w))))
        arms_up(ops, w)
        add(ops, b('Spine'), 'turn', Z, 0.07 * w)
        add(ops, b('Spine'), 'turn', X, -0.06)                  # chest out
        return ops

    def wave(t):
        ops = {}
        breathe(ops, t, 1, 0.012)
        float_hands(ops, t, 1)
        w = math.sin(2 * math.pi * 3 * t)
        arms(ops, R, (0.66, -0.25, 0.7), (0.48 + 0.3 * w, -0.25, 1))     # waved beside the head, not over it
        add(ops, b('Spine'), 'turn', Y, 0.06)                   # leaning away from the waving hand
        head(ops, Y, 0.04 * w)
        return ops

    def cheer(t):
        ops = {}
        w = math.sin(2 * math.pi * 3 * t)
        add(ops, b('Hips'), 'move', Vector((0, 0, 0.025 * abs(w))))   # little hops
        arms_up(ops, w)
        add(ops, b('Spine'), 'turn', Z, 0.04 * w)
        add(ops, b('Spine'), 'turn', X, -0.06)
        return ops

    clips['Walk'], speed = walk(rig, fps, WALK_CYCLE, log, walk_body)
    clip('Idle', 4, idle)
    clip('Sit', 4, sit)
    clip('Typing', 2, typing)
    clip('Talk', 2, talk)
    clip('SitTalk', 2, sit_talk)
    clip('SitCheer', 2, sit_cheer)
    clip('Wave', 2, wave)
    clip('Cheer', 2, cheer)
    clip('SitDeep', 4, sit)                     # on a sofa: the same, upright (seated)
    clip('SitDeepTalk', 2, lambda t: sit_talk(t, True))
    clip('SitDeepCheer', 2, sit_cheer)
    return clips, speed
