"""Metre-scale animation controls for the five fighters, independent of Blender.

Z up, +X toward the opponent, -Y toward camera. XZ weapon angles are in
radians. Hand points are the grip centres, 7 cm beyond the wrist.
"""
from math import cos, dist, hypot, pi, radians, sin, sqrt


def _sum(a, b):
    return tuple(i + j for i, j in zip(a, b))


def _scale(a, t):
    return tuple(i * t for i in a)


def _mix(a, b, t):
    return tuple(i + (j - i) * t for i, j in zip(a, b))


def _hinge(origin, end, pole, first, second):
    """Two-bone IK with a fixed bend hemisphere and soft-looking extension."""
    delta = _sum(end, _scale(origin, -1))
    direction = _scale(delta, 1 / hypot(*delta))
    projection = sum(i * j for i, j in zip(pole, direction))
    bend = _sum(pole, _scale(direction, -projection))
    reach = min(first + second - .002, hypot(*delta))
    run = (first * first - second * second + reach * reach) / (2 * reach)
    height = sqrt(first * first - run * run)
    joint = _sum(_sum(origin, _scale(direction, run)), _scale(bend, height / hypot(*bend)))
    return joint, _sum(origin, _scale(direction, reach))


def _ease(t):
    t = max(0, min(1, t))
    return t * t * (3 - 2 * t)


def _track(t, keys):
    for index in range(1, len(keys)):
        start, a = keys[index - 1]
        end, b = keys[index]
        if t <= end:
            return _mix(a, b, _ease((t - start) / (end - start)))
    return keys[-1][1]


# Each grip is (X, Y, Z, angle in degrees) relative to the shoulder midpoint.
# Right arm first. The bow hand and drawing hand share an arrow line at release.
_REST = (
    (.235, -.327, -.29, 20,   .395, .207, -.035, 0),
    (.176, -.351, -.28, 53,   .478, .192, -.145, 0),
    (.174, -.231, -.19, 0,    .452, -.101, -.19, 82),
    (.155, -.357, -.287, 43,  .416, .251, -.123, 8),
    (.206, -.375, -.306, 37,  .355, .207, -.053, 0),
)
_COIL = (
    (-.186, -.365, .144, 131,  .502, .175, -.162, 0),
    (-.135, -.339, .222, 117,  .422, .214, -.201, 0),
    (-.037, -.178, .028, 0,    .731, -.178, .028, 88),
    (-.227, -.385, .063, 152,  .297, .282, .069, 54),
    (-.223, -.371, .168, 138,  .451, .232, -.135, 0),
)
_STRIKE = (
    (.624, -.268, -.018, 1,    .068, .271, -.233, 0),
    (.609, -.278, -.099, -9,   .169, .316, -.244, 0),
    (-.059, -.178, .032, 0,    .734, -.178, .032, 90),
    (.613, -.276, -.067, -13,  .139, .338, -.235, 18),
    (.623, -.264, -.010, 6,    .156, .326, .01, 0),
)
_FOLLOW = (
    (.386, -.352, -.319, -33, .093, .292, -.113, 0),
    (.314, -.369, -.366, -39, .348, .268, -.18, 0),
    (-.253, -.335, .081, 0,   .709, -.142, -.033, 96),
    (.101, -.381, -.253, -41, .588, .269, -.063, -9),
    (.498, -.338, -.232, -18, .117, .253, -.148, 0),
)
_DEFEND = (
    (.331, -.315, -.216, 80, .348, .142, .043, 0),
    (.248, -.349, -.215, 71, .598, .043, -.015, 0),
    (.295, -.254, -.091, 0,  .379, -.046, -.038, 106),
    (.356, -.292, -.126, 67, .441, .19, .058, -50),
    (.353, -.315, -.209, 72, .401, .189, -.041, 0),
)


def _stride(t, side):
    # A 1.18 m stride. Both halves meet with identical ground-relative velocity.
    phase = (t + (.5 if side == 1 else 0)) % 1
    swing = max(0, (phase - .5) * 2)
    x = 1.18 * (.25 - phase + _ease(swing))
    return x, .133 * side, .095 + .153 * sin(pi * swing) ** 2


def _motion(kind, action, t):
    wave = sin(2 * pi * t)
    # Whole body (shift, hip height, yaw, lean). A high bow line, a deeper
    # crouch for the paired sickles, and a still, upright silhouette for the king.
    idle = (0, (.875, .864, .892, .829, .895)[kind],
            (.86, .80, .72, .96, .84)[kind], (.093, .117, .046, .189, .022)[kind])
    grips = _REST[kind]
    if action == 'idle':
        return (0, idle[1] + .006 * wave, idle[2] + .029 * wave, idle[3] - .016 * wave), grips
    if action == 'move':
        swing = cos(2 * pi * t)
        body = (.014 * wave, .855 + .035 * wave ** 2, idle[2] + .173 * swing, idle[3] + .121)
        drift = (.153, -.014, .053, -17, -.115, .029, -.043, 9)
        amplitude = swing * (.35 if kind == 2 else .7 if kind == 1 else 1)
        return body, _sum(grips, _scale(drift, amplitude))
    if action in ('attack', 'skill'):
        heavy = action == 'skill'
        if kind == 2:
            coil = (-.058, .807 if heavy else .863, .501, -.047)
            fire = (.063, .862, .57, .044)
            finish = (.074, .853, .464, .022)
        else:
            coil = (-.084, .738 if heavy else .815, .499, -.162 if heavy else -.069)
            fire = (.137, .75, 1.57, .362) if heavy else (.105, .797, 1.421, .231)
            finish = (.09, .768, .61 if kind == 3 else 1.32, .278)
        peak = .40 if heavy else .32
        body = _track(t, [(0, idle), (peak, coil), (.58, fire), (.72, finish), (1, idle)])
        raised = _COIL[kind]
        if heavy and kind != 2:
            raised = _sum(raised, (-.078, -.023, .083, 22, 0, 0, -.031, 0))
        return body, _track(t, [(0, grips), (peak, raised), (.58, _STRIKE[kind]),
                                (.72, _FOLLOW[kind]), (1, grips)])
    if action == 'guard':
        return _mix(idle, (.033, .762, .734, .224), _ease(t)), _mix(grips, _DEFEND[kind], _ease(t))
    if action == 'dash':
        low = (-.353, -.307, -.306, 173, .324, .24, -.157, 25)
        if kind == 2:
            low = (-.184, -.317, -.248, 0, .369, -.131, -.226, 58)
        weight = sin(pi * t) ** 2
        hands = _mix(grips, low, weight)
        if kind != 2:
            hands = _sum(hands, _scale((.06, -.05, .282, 0, 0, 0, 0, 0), 4 * weight * (1 - weight)))
        return _mix(idle, (.106, .69, 1.086, .512), weight), hands
    if action == 'hurt':
        weight = _ease(t / .31) if t <= .31 else _ease((1 - t) / .69)
        shaken = (-.033, -.391, -.373, 65, .22, .323, -.357, 22)
        if kind == 2:
            shaken = (.065, -.359, -.291, 0, .543, -.224, -.154, 96)
        return _mix(idle, (-.123, .758, .992, -.337), weight), _mix(grips, shaken, weight)
    if action == 'down':
        fallen = (.113, -.313, -.479, -20, .398, .216, -.471, -26)
        if kind == 2:
            fallen = (.11, -.318, -.449, 0, .371, -.11, -.362, 34)
        return _mix(idle, (-.058, .525, .826, .671), _ease(t)), _mix(grips, fallen, _ease(t))
    raise ValueError('Unknown motion: ' + action)


def pose(kind, action, t):
    """Sample a normalized clip at 0..1. Idle and walk are periodic."""
    (shift, height, yaw, lean), grips = _motion(kind, action, t)
    sx, sy = cos(yaw), sin(yaw)
    width = .204 if kind in (1, 4) else .179
    spread = (.291, .276, .254, .343, .246)[kind]
    feet = {}
    for side in (-1, 1):
        foot = (side * spread, side * .164, .095)
        if action == 'move':
            foot = _stride(t, side)
        elif action == 'down':
            foot = _mix(foot, (-.473 if side < 0 else .334, side * .175, .095), _ease(t))
        feet[side] = foot
        # Lower the pelvis instead of allowing either planted foot to drift.
        horizontal = dist((shift + side * .098 * sx, side * .098 * sy), foot[:2])
        height = min(height, foot[2] + sqrt(.848 ** 2 - horizontal ** 2))

    root = (shift, 0., height)
    centre = _sum(root, (.5 * sin(lean), 0, .5 * cos(lean)))
    out = {'root': root, 'yaw': yaw, 'lean': lean}
    for side, suffix, start in [(-1, 'R', 0), (1, 'L', 4)]:
        hip = _sum(root, (side * .098 * sx, side * .098 * sy, 0))
        knee, ankle = _hinge(hip, feet[side], (1, side * .44, 0), .43, .43)
        dx = side * width * sx
        shoulder = _sum(centre, (dx * cos(lean), side * width * sy, -dx * sin(lean)))
        grip = _sum(centre, grips[start:start+3])
        pole = (-.52, side * .96, -.87)
        if kind == 2 and side == -1:
            pole = (-1.45, -.46, -.45)
        elif action == "dash" and side == -1:
            pole = _mix(pole, (-2, -.5, -1), sin(pi * t) ** 2)
        elbow, hand = _hinge(shoulder, grip, pole, .31, .34)
        out['hip' + suffix] = hip
        out['knee' + suffix] = knee
        out['ankle' + suffix] = ankle
        out['shoulder' + suffix] = shoulder
        out['elbow' + suffix] = elbow
        out['hand' + suffix] = hand
        out['angle' + suffix] = radians(grips[start+3])
    return out
