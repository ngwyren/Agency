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

from minion_clips import X, Y, Z, L, R, add, b, frames, side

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


def stride(rig, running):
    """Two mirrored steps facing -Y. Walk exchanges support on the floor.
    Run cuts contact short, with two airborne samples before the next landing.
    """
    thigh, shin, feet = {}, {}, {}
    for s in (L, R):
        a, k, f, toe = [rig.head_of(b(s + n)) for n in ('UpLeg', 'Leg', 'Foot', 'ToeBase')]
        thigh[s] = rig.local(b(s + 'UpLeg'), k - a)
        shin[s] = rig.local(b(s + 'Leg'), f - k)
        feet[s] = rig.local(b(s + 'Foot'), toe - f)
    half = abs(a.x)
    # Fore-aft angles from vertical. Carry the loaded boot back at an even
    # pace, pick up the heel, pass the standing foot, then lead with the toe.
    if running:
        contact, yaw, rock, counter = 5, .095, .139, .088
        reach = (.34, .207, .071, -.071, -.207, -.34, -.75, -1.025, -1.04, -.9, -.47, .24, .69, .87, .775, .54)
        flex = (4, 7, 10, 9, 6, 4, 6, 9, 11, 12, 13, 12, 9, 6, 4, 4)
    else:
        # Short, quick steps. Let the whole bean tip over the support leg
        # by reducing the counter-rotation instead of twisting the waist.
        contact, yaw, rock, counter = 8, .078, .219, .116
        reach = (.343, .238, .135, .037, -.058, -.151, -.245, -.345, -.453, -.63, -.69, -.54, .045, .47, .614, .51)
        flex = (3, 6, 9, 10, 9, 8, 6, 4, 3, 6, 10, 13, 14, 10, 6, 4)

    poses = []
    for i in range(17):
        p = i % 16
        phase = math.tau * (p - contact / 2) / 16
        support, swing = math.cos(phase), -math.sin(phase)
        ops = {}
        # Settle over each boot a little longer on the walk. Leave the
        # forward timing alone to keep the contact patch from skating.
        if not running:
            support *= 1 + .13 * swing ** 2
        shift = (.105 if running else .155) * half * support
        add(ops, b('Hips'), 'move', Vector((shift, 0, 0)))
        add(ops, b('Hips'), 'turn', Z, -yaw * swing)
        # Bias the leading hip down a little at the walking handover. The
        # sculpted toe is higher than the heel at equal and opposite angles.
        land = 0 if running else .036 * swing
        add(ops, b('Hips'), 'turn', Y, rock * support + land)
        add(ops, b('Hips'), 'turn', X, .055 if running else .012)
        add(ops, b('Spine'), 'turn', Z, (.119 if running else .07) * swing)
        add(ops, b('Spine'), 'turn', Y, -counter * support - land)
        add(ops, b('Spine'), 'turn', X, (.081 if running else .017) + .014 * math.cos(2 * phase + .24))
        head(ops, X, -.026 if running else -.009)
        for s, j, sign in ((L, p, 1), (R, (p + 8) % 16, -1)):
            lean, bend = reach[j], math.radians(flex[j])

            # Sweep the unloaded boot in a small arc out from the hip.
            # The extra angle and its velocity vanish at both handovers.
            spread = .032 if running else .032 + .105 * max(0, -sign * support) ** 2

            def axis(angle):
                return Vector((sign * spread, -math.sin(angle), -math.cos(angle)))

            add(ops, b(s + 'UpLeg'), 'point', thigh[s], axis(lean + .48 * bend))
            add(ops, b(s + 'Leg'), 'point', shin[s], axis(lean - .52 * bend))
            add(ops, b(s + 'Foot'), 'point', feet[s], Vector((0, -1, lean * .55 if j > contact else 0)))
        poses.append(rig.pose(ops))
    return poses


def lap(ops, s):
    """A hand on the knee, the mitten resting forward over the thigh."""
    arms(ops, s, (0.45, -0.55, -0.7), (0.25, -0.85, -0.45))


def author(rig, seat, bottom, fps):
    """{clip name: [armature-space pose per frame]}. seat: chair-top height,
    bottom: where the bean rests on a seat at rest (rig units). Every clip loops: its last pose is its first."""
    lift = Vector((0, 0, seat - bottom + 0.004))
    clips = {}

    def clip(name, seconds, build):
        clips[name] = [rig.pose(build(t)) for t in frames(fps, seconds)]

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

    clips['Walk'] = stride(rig, running=False)
    clips['Run'] = stride(rig, running=True)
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
    return clips
