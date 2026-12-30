"""Sample the five rigs at subframe resolution without a Blender installation."""
from math import cos, dist, hypot, isfinite, sin
import unittest

from motion import pose


ACTIONS = ('idle', 'move', 'attack', 'skill', 'guard', 'dash', 'hurt', 'down')
SAMPLES = 120
LENGTH = (.86, .56, .58, .46, .87)


def line_distance(point, a, b):
    # Nearest distance to a *finite* weapon, including its pommel.
    x, y, z = (i - j for i, j in zip(point, a))
    u, v, w = (i - j for i, j in zip(b, a))
    f = max(0, min(1, (x*u + y*v + z*w) / (u*u + v*v + w*w)))
    return hypot(x-f*u, y-f*v, z-f*w)


def bend_axis(a, hinge, b):
    # Unit normal of the elbow or knee plane; sign flips expose IK discontinuities.
    x, y, z = (i - j for i, j in zip(a, hinge))
    u, v, w = (i - j for i, j in zip(b, hinge))
    normal = (y*w - z*v, z*u - x*w, x*v - y*u)
    return tuple(i / hypot(*normal) for i in normal)


class TestMotion(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.clips = {
            (k, action): [pose(k, action, i / SAMPLES) for i in range(SAMPLES+1)]
            for k in range(5) for action in ACTIONS
        }

    def test_bone_lengths_and_world_coordinates(self):
        for (kind, _), frames in self.clips.items():
            for p in frames:
                x, _, z = p['root']
                lean = p['lean']
                centre = (x + .5*sin(lean), 0., z + .5*cos(lean))
                shoulder_width = .204 if kind in (1, 4) else .179
                for s in 'RL':
                    self.assertAlmostEqual(dist(p['hip'+s], p['root']), .098)
                    self.assertAlmostEqual(dist(p['shoulder'+s], centre), shoulder_width)
                    self.assertAlmostEqual(dist(p['hip'+s], p['knee'+s]), .43)
                    self.assertAlmostEqual(dist(p['knee'+s], p['ankle'+s]), .43)
                    self.assertAlmostEqual(dist(p['shoulder'+s], p['elbow'+s]), .31)
                    self.assertAlmostEqual(dist(p['elbow'+s], p['hand'+s]), .34)
                    self.assertTrue(isfinite(p['angle'+s]))
                self.assertLess(p['shoulderR'][1], p['shoulderL'][1])
                self.assertGreater(dist(p['handL'], p['handR']), .13)

    def test_foot_plant_and_stride_speed(self):
        for (_, action), frames in self.clips.items():
            for frame, p in enumerate(frames):
                self.assertAlmostEqual(min(p['ankleR'][2], p['ankleL'][2]), .095)
                for side in 'RL':
                    self.assertGreater(p['knee'+side][2], .078)
                    foot = p['ankle'+side]
                    if action == 'move':
                        phase = (frame / SAMPLES + (.5 if side == 'L' else 0)) % 1
                        if phase <= .5:
                            self.assertAlmostEqual(foot[2], .095)
                            self.assertAlmostEqual(foot[0]+phase*1.18, .295)
                        else:
                            self.assertGreater(foot[2], .095)
                    elif action != 'down':
                        self.assertLess(dist(foot, frames[0]['ankle'+side]), 1e-8)

    def test_elbows_and_knees_keep_bend_direction(self):
        for key, frames in self.clips.items():
            for side in 'RL':
                for chain in [('shoulder', 'elbow', 'hand'), ('hip', 'knee', 'ankle')]:
                    previous = None
                    for i, p in enumerate(frames):
                        axis = bend_axis(*(p[j+side] for j in chain))
                        if previous:
                            self.assertLess(dist(previous, axis), .8, (key, side, chain, i))
                        previous = axis

    def test_grips_and_weapons_clear_the_body_and_ground(self):
        # Capsule proxies for the trunk and head. Mesh/cloth intersections need
        # review in the baked frames; this test checks the skeletal controls.
        for (kind, action), frames in self.clips.items():
            for i, p in enumerate(frames):
                x, _, z = p['root']
                lean = p['lean']
                def spine(height):
                    return (x + height*sin(lean), 0., z + height*cos(lean))
                for side in 'RL':
                    self.assertGreater(line_distance(p['hand'+side], p['root'], spine(.56)), .164)
                    self.assertGreater(line_distance(spine(.739), p['elbow'+side], p['hand'+side]), .169)
                for s in ('L' if kind == 2 else 'RL' if kind == 3 else 'R'):
                    angle = p['angle'+s]
                    a, b, c = p['hand'+s]
                    def shaft(length):
                        return (a + length*cos(angle), b, c + length*sin(angle))
                    tip = shaft(LENGTH[kind])
                    base = shaft(-LENGTH[kind] if kind == 2 else -.1)
                    self.assertGreater(min(tip[2], base[2]), .06)
                    self.assertGreater(line_distance(spine(.735), base, tip), .17)
                    for n in range(8):
                        self.assertGreater(line_distance(spine(n*.08), base, tip), .165, (kind, action, i))
                    for leg in 'RL':
                        self.assertGreater(line_distance(p['knee'+leg], base, tip), .10)

    def test_clip_loops_and_return_to_stance(self):
        for (kind, action), frames in self.clips.items():
            if action in ('down', 'guard'):
                continue
            reference = frames[0] if action == 'move' else self.clips[kind, 'idle'][0]
            for p in (frames[0], frames[-1]):
                for key, value in reference.items():
                    if isinstance(value, tuple):
                        self.assertLess(dist(p[key], value), 1e-8)
                    else:
                        self.assertAlmostEqual(p[key], value)

    def test_contact_lines_and_bow_draw(self):
        for k in range(5):
            for action in ('attack', 'skill'):
                hit = pose(k, action, .58)
                if k == 2:
                    self.assertAlmostEqual(hit['handL'][1], hit['handR'][1])
                    self.assertAlmostEqual(hit['handL'][2], hit['handR'][2])
                    self.assertGreater(hit['handL'][0] - hit['handR'][0], .72)
                else:
                    self.assertGreater(hit['handR'][0], pose(k, action, 0)['handR'][0] + .35)
                    self.assertGreater(cos(hit['angleR']), .95)
                self.assertGreater(pose(k, 'idle', 0)['root'][2], pose(k, 'down', 1)['root'][2] + .28)


if __name__ == '__main__':
    unittest.main()
