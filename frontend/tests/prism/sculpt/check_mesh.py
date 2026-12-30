"""Offline checks of the rigidly skinned mesh in Blender, in metres.

blender -b --factory-startup --python-exit-code 1 -P tests/prism/sculpt/check_mesh.py

Uses Blender's bundled NumPy and mathutils. No exports, images or files written.
The test covers self-contact, not contact with an opponent. Cloth trim, trailing
fabric and the forearm immediately behind a weapon grip can meet neighbouring
surfaces. These are not simulated as hard contact constraints.
"""
from collections import defaultdict
from pathlib import Path
import sys

import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from forge import CLIPS, matrices
from geo import Geo
from armour import limbs, weapons
from raiment import raiment
from visage import visage, Face


class Part:
    def __init__(self, data):
        verts, self.faces = data[:2]
        self.points = np.asarray(verts, dtype=np.float64)
        self.xyz = self.points.T.copy()
        self.low, self.high = self.xyz.min(axis=1), self.xyz.max(axis=1)
        self.centre, self.extent = (self.low + self.high) / 2, (self.high - self.low) / 2
        self.tree = None

    def bvh(self):
        if self.tree is None:
            self.tree = BVHTree.FromPolygons(self.points.tolist(), self.faces)
        return self.tree

    def posed(self, matrix):
        m = np.asarray(matrix)
        return self.points @ m[:3, :3].T + m[:3, 3]

    def bounds(self, matrix):
        m = np.asarray(matrix)
        rotation = m[:3, :3]
        centre = rotation @ self.centre + m[:3, 3]
        extent = np.abs(rotation) @ self.extent
        return centre - extent, centre + extent

    def floor(self, matrix):
        # Do the exact vertex projection only for close floor candidates.
        x, y, z = self.xyz
        a, b, c, d = matrix[2]
        return float(np.min(a*x + b*y + c*z)) + d


def build(kind):
    g = Geo()
    raiment(g, kind)
    visage(g, kind)
    for side in 'RL':
        limbs(g, kind, side)
    weapons(g, kind)
    # Use the same facial surface as the render, excluding hair, earrings and crown.
    h = Geo()
    h.part('skull')
    Face(h, kind).cranium()
    parts = {name: Part(data) for name, data in g.bins.items() if data[0]}
    parts['skull'] = Part(h.bins['skull'])
    return parts


def midpoint(name, a, b):
    # Same pivots as the independent bones in forge.build. Interpolate location
    # and scale linearly and use the shortest arc between the two rotations.
    z = 1.555 if name == 'head' else .955 if name in ('torso', 'pelvis') else 0
    pivot = Matrix.Translation((0, 0, z))
    x, q, s = (a @ pivot).decompose()
    y, r, d = (b @ pivot).decompose()
    return Matrix.LocRotScale(x.lerp(y, .5), q.slerp(r, .5), s.lerp(d, .5)) @ pivot.inverted()


def samples(kind):
    for action, times in CLIPS.items():
        if action in ('idle', 'move'):
            times = [*times, 1.]
        prev = None
        for t in times:
            current = matrices(kind, action, t)
            yield f'{action}:{t:.4f}', current
            if prev is not None:
                tm = (t + prev_t) / 2
                yield f'{action}:{tm:.4f}:ik', matrices(kind, action, tm)
                yield f'{action}:{tm:.4f}:blend', {
                    n: midpoint(n, prev[n], current[n]) for n in current
                }
            prev_t, prev = t, current


def report(kind):
    parts = build(kind)
    arms = [k for k in parts if k.startswith(('weapon', 'string'))]
    segments = [k for k in parts if k.startswith(('upper', 'lower', 'palm', 'thigh', 'shin', 'shoe'))]
    pairs = [(p, 'skull') for p in arms + segments]
    pairs.extend((p, 'torso') for p in arms)
    pairs.extend((p, leg) for p in arms for leg in segments if leg.startswith(('shin', 'thigh', 'shoe')))
    hits = defaultdict(int)
    worst = {}
    total = 0

    def record(metric, value, where):
        if not np.isfinite(value):
            raise ValueError((kind, where, metric, 'non-finite geometry'))
        if metric not in worst or worst[metric][0] < value:
            worst[metric] = float(value), where

    for label, m in samples(kind):
        total += 1
        m['skull'] = m['head']
        # Rigid segments have one bone per vertex. The bind transform cancels.
        bounds = {}
        for name, part in parts.items():
            low, high = part.bounds(m[name])
            if not (np.isfinite(low).all() and np.isfinite(high).all()):
                raise ValueError((kind, label, name, 'non-finite geometry'))
            bounds[name] = low, high
            if name.startswith('shoe') or low[2] < .01:
                record('floorDepth', -part.floor(m[name]), label + '/' + name)
        sole = min(parts[name].floor(m[name]) for name in ['shoeR', 'shoeL'])
        record('supportGap', sole, label)
        for a, b in pairs:
            amin, amax = bounds[a]
            bmin, bmax = bounds[b]
            if (amax < bmin).any() or (bmax < amin).any():
                continue
            moved = parts[a].posed(m[b].inverted() @ m[a])
            local_tree = BVHTree.FromPolygons(moved.tolist(), parts[a].faces)
            intersections = local_tree.overlap(parts[b].bvh())
            if intersections:
                pair = a + '/' + b
                hits[pair] += 1
                record(pair, len(intersections), label)

        # The closest actual surface of the handle must be within the closed
        # fist. The shield intentionally has an offset from its hand pivot.
        for name in arms:
            if not name.startswith('weapon'):
                continue
            palm = m['palm' + name[-1]].translation
            local = m[name].inverted() @ palm
            distance = parts[name].bvh().find_nearest(local)[3]
            record('gripDistance', distance, label + '/' + name)
        for side in 'RL':
            wrist = m['lower'+side] @ Vector((0, 0, -.34))
            palm = m['palm'+side].translation
            record('wristPivot', (wrist - palm).length, label + '/' + side)
            # The chord of an interpolated elbow arc is shorter than its radius.
            # Check that the real sleeve stays inside the glove at every sample.
            local = m['lower'+side].inverted() @ palm
            distance = parts['lower'+side].bvh().find_nearest(local)[3]
            record('sleeveDistance', distance, label + '/' + side)
            if not label.endswith('blend'):
                record('ikWristPivot', (wrist - palm).length, label + '/' + side)
            if kind == 2:
                string = m['stringA' if side == 'R' else 'stringB']
                nock = string @ Vector((0, 0, -1))
                record('nockPivot', (nock - m['palmR'].translation).length, label + '/' + side)

    print('actor', kind, 'samples', total, 'vertices', sum(len(part.points) for name, part in parts.items()
                                                        if name != 'skull'), flush=True)
    for metric, (value, label) in sorted(worst.items()):
        if metric == 'floorDepth':
            print(f'  floor clearance: {-value*1000:.3f} mm at {label}', flush=True)
        elif metric in hits:
            print(f'  {metric}: {hits[metric]} samples, max {value:.0f} face pairs at {label}', flush=True)
        else:
            print(f'  {metric}: {value*1000:.3f} mm at {label}', flush=True)
    return hits, worst


if __name__ == '__main__':
    requested = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    failures = []
    # At least one foot stays grounded. On the smallest hand the central
    # ellipsoid has radius 40 mm and the surface is offset 3 mm from the grip.
    limits = {'floorDepth': .0001, 'supportGap': .002, 'gripDistance': .037,
              'sleeveDistance': .037, 'nockPivot': .037, 'ikWristPivot': .0001}
    for k in (requested[0] if requested else '01234'):
        contacts, measurements = report(int(k))
        failures.extend((k, pair) for pair in contacts)
        for name, limit in limits.items():
            if name in measurements and measurements[name][0] > limit:
                failures.append((k, name))
    if failures:
        raise AssertionError(f'Collision or detached grip: {failures}')
