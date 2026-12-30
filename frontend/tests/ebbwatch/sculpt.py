"""Ebbwatch | Lin. Original proportion and shield-step study for the 2.5D rig.

From the repository root: blender -b --factory-startup --python frontend/tests/ebbwatch/sculpt.py
All modelling coordinates are [lateral, down from crown, depth away from viewer].
"""
import json
import math
from pathlib import Path

import bpy
from mathutils import Euler, Vector

OUT = Path('.cache/ew2/sculpt').resolve()
OUT.mkdir(parents=True, exist_ok=True)
UNIT = 1.8 / 300
TAU = math.tau
sin, cos = math.sin, math.cos
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def world(v):
    x, y, depth = v
    return Vector((x, depth, 300 - y)) * UNIT


def anchor(v):
    return [round(n, 3) for n in (v.x / UNIT, 300 - v.z / UNIT, v.y / UNIT)]


skeleton = {}


def bone(name, head, tail, parent=None):
    skeleton[name] = (head, tail, parent)


bone('pelvis', (0, 143, 0), (0, 120, 0))
bone('spine', (0, 120, 0), (0, 89, 1), 'pelvis')
bone('chest', (0, 89, 1), (0, 54, 0), 'spine')
bone('neck', (0, 54, 0), (0, 36, 1), 'chest')
bone('head', (0, 36, 1), (0, 0, 1), 'neck')
sides = ((1, '.L'), (-1, '.R'))
for s, suffix in sides:
    shoulder = (27*s, 61, 0)
    elbow = (41*s, 111, 0)
    wrist = (47*s, 154, -7)
    bone('clavicle'+suffix, (0, 56, 0), shoulder, 'chest')
    bone('upperArm'+suffix, shoulder, elbow, 'clavicle'+suffix)
    bone('forearm'+suffix, elbow, wrist, 'upperArm'+suffix)
    bone('hand'+suffix, wrist, (48*s, 177, -9), 'forearm'+suffix)
    bone('thigh'+suffix, (13*s, 143, 0), (15*s, 219, -2), 'pelvis')
    bone('shin'+suffix, (15*s, 219, -2), (17*s, 287, 0), 'thigh'+suffix)
    bone('foot'+suffix, (17*s, 287, 0), (20*s, 297, -25), 'shin'+suffix)
bone('lance', (-48, 164, -11), (-55, 1, -17), 'hand.R')
bone('shield', (48, 163, -10), (48, 163, -21), 'hand.L')
bone('mantle', (0, 58, 13), (0, 142, 24), 'chest')
bone('streamer', (0, 53, 13), (-44, 110, 42), 'chest')

armature = bpy.data.armatures.new('Lin · 300')
rig = bpy.data.objects.new('Watchkeeper', armature)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for name, (head, tail, parent) in skeleton.items():
    b = armature.edit_bones.new(name)
    b.head, b.tail = world(head), world(tail)
    if parent:
        b.parent = armature.edit_bones[parent]
        b.use_connect = (b.parent.tail - b.head).length < .00001
bpy.ops.object.mode_set(mode='OBJECT')
rig.show_in_front = True

materials = []


def enamel(name, rgb, metal=0, rough=.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    color = tuple((n / 255) ** 2.2 for n in bytes.fromhex(rgb)) + (1,)
    shader = m.node_tree.nodes.get('Principled BSDF')
    for key, value in [('Base Color', color), ('Metallic', metal), ('Roughness', rough)]:
        shader.inputs[key].default_value = value
    m.diffuse_color = color
    materials.append(m)
    return len(materials)-1


skin = enamel('Warm ochre', 'e5a47d')
lip = enamel('Rouge', 'a64c44')
hair = enamel('Indigo hair', '192139', .06)
strand = enamel('Silk sheen', '364363', .23)
ink = enamel('Kohl', '170e19')
pearl = enamel('Shell', 'fff1cf', .1)
teal = enamel('Peacock bronze', '27726e', .42, .36)
jade = enamel('Patina', '49a9a0', .3)
gem = enamel('Sea glass', '41d9c9', .22, .23)
navy = enamel('Indigo leather', '142a41', .13)
cloth = enamel('Woven sea silk', '154456')
gold = enamel('Hammered brass', 'e9ad55', .64, .28)
light = enamel('Bright wire', 'ffe092', .52)
red = enamel('Vermilion', 'e13927')
wine = enamel('Shadowed silk', '941f29')
boot = enamel('Oil leather', '3a2532')
steel = enamel('Pale steel', 'abc9ca', .57, .3)

vertices, faces, finishes = [], [], []
weights = {key: [] for key in skeleton}


def ring_mesh(key, mat, rings, smooth=True):
    n = len(rings[0])
    start = len(vertices)
    for ring in rings:
        for v in ring:
            weights[key].append(len(vertices))
            vertices.append(world(v))
    faces.append(tuple(range(start, start+n)))
    finishes.append((mat, False))
    for k in range(len(rings)-1):
        base = start + k*n
        for i in range(n):
            a = base+i
            b = base+(i+1) % n
            faces.append((a, a+n, b+n, b))
            finishes.append((mat, smooth))
    end = len(vertices)
    faces.append(tuple(range(end-1, end-n-1, -1)))
    finishes.append((mat, False))


def loft(key, mat, rows, n=24, smooth=True):
    rings = [[(x + w*cos(i*TAU/n), y, z + d*sin(i*TAU/n)) for i in range(n)]
             for y, w, d, x, z in rows]
    ring_mesh(key, mat, rings, smooth)


def oval(key, mat, center, scale, n=16):
    x, y, z = center
    w, h, d = scale
    rows = []
    for i in range(13):
        a = math.pi * (.01+.98*i/12)
        rows.append((y-h*cos(a), w*sin(a), d*sin(a), x, z))
    loft(key, mat, rows, n)


def pipe(key, mat, points, radius, n=8):
    pts = [Vector(v) for v in points]
    rings = []
    for i, p in enumerate(pts):
        direction = (pts[min(len(pts)-1, i+1)]-pts[max(0, i-1)]).normalized()
        if i == 0:
            cross = direction.orthogonal().normalized()
        tangent = direction.cross(cross).normalized()
        cross = tangent.cross(direction).normalized()
        r = radius[i] if isinstance(radius, list) else radius
        rings.append([p+r*(cross*cos(j*TAU/n)-tangent*sin(j*TAU/n)) for j in range(n)])
    ring_mesh(key, mat, rings)


def panel(key, mat, points, thickness=.8):
    # Raised, solid-backed repoussé plate facing the viewer.
    pts = list(points)
    if sum(p[0]*q[1]-p[1]*q[0] for p, q in zip(pts, pts[1:]+pts[:1])) > 0:
        pts.reverse()
    ring_mesh(key, mat, [pts, [(x, y, z+thickness) for x, y, z in pts]], False)


def band(key, mat, center, w, d, h=1.6):
    x, y, z = center
    loft(key, mat, [(y-h/2, w, d, x, z), (y+h/2, w, d, x, z)])


def jewel(key, center, size):
    x, y, z = center
    for mat, scale in [(gold, 1), (navy, .75), (gem, .52)]:
        r = scale*size
        panel(key, mat, [(x, y-r, z), (x+.65*r, y, z), (x, y+r, z), (x-.65*r, y, z)])
        z -= .8


# Facial planes, tapered chin, ear jewellery, tied hair and forehead ornament.
loft('neck', skin, [(33, 6, 6, 0, 1), (45, 6.6, 6, 0, 2), (55, 10, 9, 0, 1)])
loft('head', skin, [
    (1, 5, 7, 0, 2), (5, 12, 12, 0, 2), (11, 14, 15, 0, 1),
    (17, 14.3, 15.5, 0, .5), (21, 14.2, 14.8, 0, .2),
    (24, 14.4, 14.8, 0, 0), (27, 13.8, 14.4, 0, 0),
    (31, 12.8, 13, 0, -.9), (34, 11, 11.6, 0, -2),
    (37, 7.4, 8, 0, -5.3), (39.5, 4, 4.6, 0, -8),
    (40, 2, 2, 0, -9)], 36)
loft('head', skin, [(19, 1.4, .7, 0, -14.3), (24, 1.2, 1, 0, -15),
                    (28, 1.9, 1.7, 0, -15.9), (29, 2.3, 1, 0, -15.2),
                    (30, .7, .7, 0, -14.4)])
oval('head', lip, (0, 33, -13.65), (3.4, .94, .62))
pipe('head', wine, [(-3.7, 32.5, -13.5), (0, 32.6, -14.25), (3.7, 32.5, -13.5)], [.1, .22, .1])
for s, suffix in sides:
    oval('head', skin, (14*s, 24, .8), (2.5, 4.7, 2.6))
    pipe('head', gold, [(15*s, 27, 0), (15*s, 35, -1)], .52)
    jewel('head', (15*s, 36, -2), 2.7)
    pipe('head', ink, [(2.6*s, 19, -14.65), (7*s, 17.9, -13.6),
                       (10.5*s, 18.6, -10.5)], [.35, .72, .14])
    oval('head', pearl, (5.9*s, 22.4, -13.32), (3.45, 1.53, 1.05))
    oval('head', ink, (5.55*s, 22.35, -14.27), (1.25, 1.4, .45))
    oval('head', pearl, (5.18*s, 21.95, -14.73), (.33, .33, .15), 8)
    pipe('head', ink, [(2.3*s, 22.4, -14.6), (5.3*s, 21.1, -14.7),
                       (8*s, 21.1, -14), (10.3*s, 20.35, -11.3)], [.12, .52, .53, .08])
    pipe('head', hair, [(0, 7, -12), (7*s, 8, -12), (13*s, 13, -9),
                        (14*s, 22, -6), (12*s, 32, -7)], [4, 5.2, 3.5, 1.8, .1])
    pipe('head', strand, [(3*s, 5, -15), (10*s, 8, -13), (15*s, 14, -9)], [.15, .58, .1])
    pipe('head', gold, [(0, 14, -15.9), (8*s, 12, -14.7), (15*s, 9, -7)], .8)
loft('head', hair, [(-1, 4, 5, 0, 5), (2, 12, 12, 0, 4), (7, 15, 16, 0, 3),
                    (12, 16, 16, 0, 5), (20, 15, 12, 0, 8), (30, 13, 8, 0, 9),
                    (36, 7, 5, 0, 8)])
jewel('head', (0, 13, -16.9), 4)
oval('head', hair, (0, -3, 11), (10.6, 11, 11))
band('head', gold, (0, 1, 11), 10.8, 11, 2.6)
for i in range(4):
    pipe('head', strand, [(-9, i-4, 10), (-6, i-11, 11), (2, i-13, 12),
                          (9, i-8, 14)], [.6, .85, .85, .25])
pipe('head', light, [(-18, -7, 12), (18, 0, 12)], [1.1, .35])
jewel('head', (-17, -7, 10), 4)

# Cuirass. Floating waist lames bridge the chest and pelvic articulation.
loft('chest', teal, [(48, 10, 10, 0, 1), (54, 24, 13, 0, 1), (61, 29, 15, 0, 0),
                     (72, 27, 18, 0, -1), (80, 26, 20, 0, -2), (88, 25, 18, 0, -1),
                     (96, 22, 15, 0, 0)])
for s, suffix in sides:
    pipe('chest', gold, [(0, 87, -21), (13*s, 78, -19.8), (21*s, 68, -12),
                         (23*s, 55, -6), (22*s, 54, 6)], 1.6)
    pipe('chest', jade, [(0, 92, -18), (13*s, 86, -18), (21*s, 82, -14)], .9)
    pipe('chest', light, [(0, 72, -20), (10*s, 66, -17), (19*s, 60, -11)], .9)
jewel('chest', (0, 79, -23), 7)
loft('spine', navy, [(85, 23, 16, 0, 0), (107, 18.5, 14, 0, 0), (128, 21, 15, 0, 0)])
for i in range(4):
    y = 91 + i*7
    w = [24, 22, 21, 20][i]
    loft('spine', cloth, [(y, w, 16, 0, 0), (y+8, w-1, 16, 0, 0)])
    band('spine', gold if i == 0 else teal, (0, y+7, 0), w, 16.7)
loft('pelvis', boot, [(116, 21, 16, 0, 0), (126, 23, 17, 0, 0),
                      (141, 27, 19, 0, 0), (154, 24, 16, 0, 0)])
for y, w in [(117, 22), (126, 24)]:
    band('pelvis', gold, (0, y, 0), w, 17.7)
jewel('pelvis', (0, 122, -19), 9)
for s, suffix in sides:
    thigh, shin, foot = 'thigh'+suffix, 'shin'+suffix, 'foot'+suffix
    loft(thigh, navy, [(136, 11, 14, 13*s, 0), (150, 14, 16, 13*s, 0),
                       (171, 14, 14.5, 13*s, 0), (197, 10, 12, 14*s, 0), (221, 8, 9, 15*s, -2)])
    # Skirt panels follow each thigh separately, permitting a long stride.
    loft(thigh, cloth, [(129, 11, 17, 13*s, 0), (146, 16, 21, 14*s, 0),
                        (177, 19, 23, 17*s, 0), (193, 19.7, 24, 19*s, 1)])
    band(thigh, gold, (19*s, 191, 1), 20, 24, 2.5)
    for i in range(5):
        x, y, w = (13+i)*s, 130+i*8, 14+i*1.45
        loft(thigh, teal, [(y, w, 21+i, x, 0), (y+10, w+2, 23+i, x, 0)], 12, False)
        band(thigh, gold, (x, y+9, 0), w+1.8, 23+i, 1.1)
        for j in [-1, 1]:
            oval(thigh, light, (x+8*j, y+6, -20.4-i), (1, 1, 1), 8)
    panel(thigh, navy, [(1*s, 130, -22), (13*s, 130, -24), (18*s, 179, -28),
                         (8*s, 200, -29), (1*s, 195, -29)])
    pipe(thigh, gold, [(13*s, 130, -25), (18*s, 179, -29), (8*s, 200, -30)], 1.2)
    jewel(thigh, (8*s, 154, -28), 6)
    oval(shin, navy, (15*s, 219, -2), (9, 11.5, 11))
    loft(shin, boot, [(215, 8, 8, 15*s, -2), (237, 9, 10, 16*s, 0),
                      (257, 7.2, 8.6, 16*s, 0), (279, 6, 7, 17*s, 0), (290, 7, 8, 17*s, 0)])
    loft(shin, teal, [(225, 10.2, 12, 15*s, -1), (239, 11, 13, 16*s, 0),
                      (270, 7.4, 9, 17*s, 0), (275, 8, 9, 17*s, 0)], 12, False)
    for y, x, w in [(230, 15, 11), (233, 15, 11), (274, 17, 8.4)]:
        band(shin, gold, (x*s, y, 0), w, w+2.5)
    oval(shin, teal, (15*s, 219, -10), (10, 12, 6))
    jewel(shin, (15*s, 220, -17), 8)
    pipe(shin, jade, [(15*s, 232, -14), (17*s, 274, -9)], [1.5, .65])
    loft(foot, boot, [(277, 7.4, 8, 17*s, 0), (288, 8.4, 11, 17*s, -2),
                      (292, 9, 18, 19*s, -9), (298, 9, 19, 19*s, -10)])
    band(foot, navy, (19*s, 298, -10), 9.6, 19.6, 4)
    band(foot, gold, (19*s, 296, -10), 9.6, 19.7, 1.4)
    upper, fore, hand = 'upperArm'+suffix, 'forearm'+suffix, 'hand'+suffix
    pipe(upper, cloth, [(26*s, 56, 0), (32*s, 71, 0), (36*s, 89, 0), (41*s, 112, 0)],
         [10, 11, 8.8, 7.4], 18)
    oval(upper, teal, (30*s, 62, 0), (14, 12, 15))
    for i in range(3):
        y, x = 60+i*7, (31+i*2)*s
        loft(upper, teal, [(y, 12-i, 14-i, x, 0), (y+9, 15-i, 16-i, x, 0)], 14, False)
        band(upper, gold, (x, y+8, 0), 15-i, 16-i, 1.8)
    jewel(upper, (32*s, 64, -16), 6)
    oval(fore, navy, (41*s, 111, 0), (8.5, 8.5, 8.5))
    pipe(fore, teal, [(41*s, 110, 0), (43*s, 119, -1), (46*s, 147, -6), (47*s, 155, -7)],
         [7, 9, 6, 6.3], 16)
    for x, y, z, r in [(43, 119, -1, 9.5), (46, 147, -6, 6.5), (47, 153, -7, 7)]:
        band(fore, gold, (s*x, y, z), r, r+1, 2.3)
    pipe(fore, jade, [(43*s, 119, -10.5), (46*s, 147, -12)], 1)
    oval(hand, boot, (48*s, 163, -8), (6, 10, 7))
    for i in range(4):
        oval(hand, navy, (s*48, 159+i*3.9, -13), (5, 2.3, 4), 10)
    oval(hand, boot, (44*s, 162, -12), (3, 6, 4))
    band(hand, gold, (48*s, 157, -8), 6.3, 6.6, 2)

# Silk mantle, neck wrap and loose sash. Both sides of each pleat are closed.
folds = []
for k in range(13):
    t = k/12
    row = []
    for i in range(65):
        u = i/32-1
        x = (21+30*t)*u
        y = 55+147*t-13*u*u*t
        z = 16+24*t+4*sin(math.pi*t)+(2+2.5*t)*cos(4*math.pi*u)-5*u*u
        row.append((x, y, z))
    folds.append(row)
ring_mesh('mantle', navy, [row + [(x, y, z+.85) for x, y, z in row[::-1]] for row in folds])
for i in [0, 3, -4, -1]:
    pipe('mantle', gold, [(row[i][0], row[i][1], row[i][2]+1) for row in folds], .82)
for dy in [2, 6]:
    pipe('mantle', gold, [(x, y-dy, z+1.2) for x, y, z in folds[-1]], .85)


def embroidery(coords):
    # Sample the sewn trim along the pleats instead of floating a flat badge
    # above the valleys, which would leave an air gap in the side elevation.
    result = []
    for a, b in zip(coords, coords[1:]):
        for j in range(12):
            x, y = (p+(q-p)*j/12 for p, q in zip(a, b))
            t = (y-55)/147
            u = x/(21+30*t)
            t += 13*u*u*t/147
            u = x/(21+30*t)
            z = 16+24*t+4*sin(math.pi*t)+(2+2.5*t)*cos(4*math.pi*u)-5*u*u
            result.append((x, y, z+1))
    return result


for s in (-1, 1):
    pipe('mantle', gold, embroidery([(0, 91), (15*s, 111), (0, 140)]), 1.5)
    pipe('mantle', jade, embroidery([(0, 100), (8*s, 111), (0, 128)]), 1)
loft('chest', wine, [(42, 9, 10, 0, 0), (49, 13, 12.8, 0, 0), (54, 18, 14, 0, 1)])
for i in range(3):
    pts = []
    for j in range(33):
        a = TAU*j/32
        pts.append(((9.4+2*i)*cos(a), 44+4.2*i+1.4*cos(a+i), (10.4+1.25*i)*sin(a)))
    pipe('chest', red if i != 1 else wine, pts, 2.3)
for s in [1, -1]:
    pipe('chest', red, [(18*s, 55, 1), (12*s, 56, -10), (0, 60, -15)], [3.5, 4.1, 4])
panel('streamer', red, [(2, 46, 9), (-29, 48, 25), (-38, 66, 36), (-66, 85, 51),
                        (-53, 83, 54), (-55, 98, 54), (-24, 76, 34), (-15, 60, 26), (3, 58, 9)], 2)
pipe('streamer', gold, [(-26, 52, 29), (-36, 69, 39), (-60, 84, 52)], 1)

# Long spear and embossed guard, each with a separate control bone.
pipe('lance', boot, [(-55, 13, -17), (-48, 164, -11), (-43, 296, -6)], 2.2, 14)
for y in [14, 21, 28, 138, 181, 288]:
    x, z = -48+(y-164)*.044, -11+(y-164)*.04
    band('lance', gold, (x, y, z), 3.1, 3.1, 4)
loft('lance', steel, [(-18, .25, .2, -57, -17), (7, 8, 5, -55, -17),
                      (20, 1.5, 1, -55, -17)], 4, False)
pipe('lance', light, [(-57, -18, -17), (-55, 7, -22), (-55, 20, -18)], [.3, 1.3, .4])
pipe('shield', boot, [(48, 163, -11), (48, 163, -24)], 3)
for mat, r, z in [(gold, 1, -23), (navy, .93, -25), (teal, .83, -27)]:
    points = [(48+r*x, 161+r*y, z) for x, y in [(0, -47), (30, -27), (27, 15),
              (18, 38), (0, 55), (-18, 38), (-27, 15), (-30, -27)]]
    panel('shield', mat, points, 3)
for s in [1, -1]:
    panel('shield', light, [(48, 155, -28), (48+s*25, 160, -28), (48, 165, -28)])
    pipe('shield', gold, [(48+s*19, 170, -28), (48+s*12, 185, -28), (48, 196, -28)], 1.2)
jewel('shield', (48, 160, -29), 24)

mesh = bpy.data.meshes.new('Hammered tide')
mesh.from_pydata(vertices, [], faces)
mesh.update()
body = bpy.data.objects.new('Lin · Shield bearer', mesh)
scene.collection.objects.link(body)
for material in materials:
    mesh.materials.append(material)
for poly, (material, smooth) in zip(mesh.polygons, finishes):
    poly.material_index = material
    poly.use_smooth = smooth
for key, indices in weights.items():
    group = body.vertex_groups.new(name=key)
    if indices:
        group.add(indices, 1, 'REPLACE')
body.parent = rig
modifier = body.modifiers.new('Articulation', 'ARMATURE')
modifier.object = rig

# Key angles in rest-space world axes. Convert to bone-local quaternions so
# the same curves survive Blender's conversion to glTF's Y-up coordinates.
scene.render.fps = 24
scene.frame_start, scene.frame_end = 1, 60
keys = {
    1: ('rest', {}),
    12: ('guard', {
        'chest': (2, 0, -10), 'head': (-3, 0, 9),
        'upperArm.L': (-36, 0, 0), 'forearm.L': (-48, 2, 0), 'hand.L': (84, 0, 0),
        'upperArm.R': (-18, 1, 0), 'forearm.R': (-27, 0, 0), 'hand.R': (45, 0, 0),
        'lance': (14, 4, 0), 'shield': (4, 0, 10), 'streamer': (-7, 0, 18)}),
    24: ('draw', {
        'chest': (4, 0, -16), 'head': (-3, 0, 16),
        'upperArm.L': (-55, 0, 0), 'forearm.L': (-37, 0, 0), 'hand.L': (92, 0, 0),
        'upperArm.R': (26, 0, 0), 'forearm.R': (-91, 0, 0), 'hand.R': (65, 0, 0),
        'lance': (74, 0, 15), 'shield': (3, 0, 13), 'streamer': (-6, 2, 6)}),
    32: ('thrust', {
        'pelvis': (0, 0, 4), 'chest': (9, 0, 12), 'head': (-7, 0, -17),
        'upperArm.L': (-18, 0, 9), 'forearm.L': (-48, 1, 0), 'hand.L': (66, 0, 0),
        'upperArm.R': (-87, -7, -11), 'forearm.R': (-8, 0, 0), 'hand.R': (95, 0, 0),
        'lance': (81, 0, -4), 'shield': (2, 0, -12),
        'thigh.R': (-31, 1, 0), 'shin.R': (34, 0, 0), 'foot.R': (-3, 0, 0),
        'thigh.L': (18, 0, 0), 'shin.L': (11, 0, 0), 'foot.L': (-29, 0, 0),
        'mantle': (13, 0, -4), 'streamer': (15, 0, 14)}),
    46: ('recover', {
        'chest': (4, 0, 7), 'head': (-3, 0, -6),
        'upperArm.L': (-36, 0, 0), 'forearm.L': (-48, 2, 0), 'hand.L': (84, 0, 0),
        'upperArm.R': (-48, 0, 0), 'forearm.R': (-17, 0, 0), 'hand.R': (65, 0, 0),
        'lance': (33, 0, -10), 'streamer': (24, 0, 6)}),
    60: ('rest', {}),
}
data = {'unitHeight': 300, 'metresPerUnit': UNIT, 'axes': ['right', 'down', 'back'],
        'fps': scene.render.fps, 'bones': {}, 'poses': []}
for b in armature.bones:
    data['bones'][b.name] = {'head': anchor(b.head_local), 'tail': anchor(b.tail_local),
                             'length': round(b.length/UNIT, 3), 'parent': b.parent.name if b.parent else None}
for frame, (name, angles) in keys.items():
    scene.frame_set(frame)
    for pb in rig.pose.bones:
        rest = pb.bone.matrix_local.to_3x3()
        angle = Euler(tuple(math.radians(a) for a in angles.get(pb.name, (0, 0, 0))))
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = (rest.inverted() @ angle.to_matrix() @ rest).to_quaternion()
        pb.keyframe_insert(data_path='rotation_quaternion', frame=frame)
    root = rig.pose.bones['pelvis']
    root.location = root.bone.matrix_local.to_3x3().inverted() @ Vector((0, -.345, -.073)) if frame == 32 else Vector()
    root.keyframe_insert(data_path='location', frame=frame)
    bpy.context.view_layer.update()
    data['poses'].append({'name': name, 'frame': frame, 'bones': {
        pb.name: {'head': anchor(pb.head), 'tail': anchor(pb.tail)}
        for pb in rig.pose.bones}})
rig.animation_data.action.name = 'Lin · Shield, thrust and recover'
(OUT / 'lin.json').write_text(json.dumps(data, indent=2), encoding='utf-8')


def draw_rig_reference():
    """Calibrated orthographic diagrams from the sampled joint coordinates."""
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 1040" width="1500" height="1040">',
           '<rect width="1500" height="1040" fill="#112637"/>',
           '<g font-family="sans-serif" fill="#f6d89a">',
           '<text x="56" y="56" font-size="27" letter-spacing="4">EBBWATCH   /   LIN</text>',
           '<text x="1440" y="56" text-anchor="end" font-size="17">23 BONES   ·   300 UNITS   ·   24 FPS</text>']
    for row in range(2):
        top = 125 + row*490
        for y in [0, 40, 61, 120, 143, 219, 287, 300]:
            mark = top+y*1.22
            svg.append(f'<path d="M85 {mark}H1440" stroke="#406272" stroke-dasharray="4 5"/>')
            svg.append(f'<text x="68" y="{mark+5}" text-anchor="end" font-size="13">{y}</text>')
    for caption, pose, center, angle in [('FRONT', 0, 240, 0), ('SIDE', 0, 585, -90),
                                         ('BACK', 0, 930, 180), ('THREE QUARTER', 0, 1270, -38),
                                         ('GUARD  /  F12', 1, 260, 35), ('DRAW  /  F24', 2, 615, -70),
                                         ('THRUST  /  F32', 3, 1015, -68)]:
        top = 125 if pose == 0 else 615
        a = math.radians(angle)

        def xy(v):
            x, y, z = v
            return (center+1.22*(x*cos(a)+z*sin(a)), top+y*1.22)

        marks = set()
        for key, values in data['poses'][pose]['bones'].items():
            p, q = xy(values['head']), xy(values['tail'])
            color = '#ff8366' if key.endswith('.R') else '#6cd8cf' if key.endswith('.L') else '#f3cf88'
            if key in ('mantle', 'streamer', 'lance', 'shield'):
                color = '#7e95b1'
            else:
                marks.update((p, q))
            svg.append(f'<path d="M{p[0]} {p[1]}L{q[0]} {q[1]}" stroke="{color}" stroke-width="4"/>')
        for x, y in sorted(marks):
            svg.append(f'<circle cx="{x}" cy="{y}" r="4" stroke="#f9dcac" fill="#152837"/>')
        svg.append(f'<text x="{center}" y="{top+398}" text-anchor="middle" '
                   f'font-size="16" letter-spacing="2">{caption}</text>')
    svg.append('</g></svg>')
    (OUT / 'lin-rig.svg').write_text('\n'.join(svg), encoding='utf-8')


draw_rig_reference()
scene.frame_set(1)
body.select_set(True)
file = str(OUT / 'lin.glb')
bpy.ops.export_scene.gltf(filepath=file, export_format='GLB', use_selection=True,
                          export_animations=True, export_frame_range=True, export_force_sampling=True)
print('Lin:', len(vertices), 'vertices;', len(faces), 'faces;', len(skeleton), 'bones', flush=True)

# Re-import the actual exchange file. The reference plates are drawn from what
# an importer sees, including glTF-driven posing, not the authoring objects.
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24
bpy.ops.import_scene.gltf(filepath=file)
loaded = next(o for o in scene.objects if o.type == 'ARMATURE')
assert len(loaded.pose.bones) == len(skeleton)
assert any(o.type == 'MESH' and len(o.vertex_groups) > 0 for o in scene.objects)
scene.frame_set(1)
start = loaded.pose.bones['hand.R'].head.copy()
scene.frame_set(32)
assert (loaded.pose.bones['hand.R'].head - start).length > .3
print('Rig reimport and motion check passed', flush=True)

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 12
scene.cycles.max_bounces = 1
scene.cycles.use_denoising = False
scene.render.threads_mode = 'FIXED'
scene.render.threads = 2
scene.render.resolution_x, scene.render.resolution_y = 520, 820
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.world = bpy.data.worlds.new('Twilight')
scene.world.color = (.042, .077, .13)
scene.view_settings.view_transform = 'AgX'


def point_at(obj, pos):
    obj.rotation_euler = (Vector(pos)-obj.location).to_track_quat('-Z', 'Y').to_euler()


def area(name, pos, power, color):
    lamp = bpy.data.lights.new(name, 'AREA')
    lamp.energy, lamp.color, lamp.size = power, color, 2.3
    lamp.use_shadow = False
    light_obj = bpy.data.objects.new(name, lamp)
    scene.collection.objects.link(light_obj)
    light_obj.location = pos
    point_at(light_obj, (0, 0, 1))


area('Seaward', (-2, -3, 3.2), 155, (1, .89, .7))
area('Copper', (2, -1, 2), 74, (.67, .87, 1))
area('Horizon', (1, 2, 3), 210, (1, .76, .56))
camera = bpy.data.objects.new('Proportion plates', bpy.data.cameras.new('Orthographic'))
scene.collection.objects.link(camera)
scene.camera = camera
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 2.1
for name, angle, frame in [('front', 0, 1), ('side', -90, 1), ('back', 180, 1),
                           ('three-quarter', -38, 1), ('guard', 35, 12), ('thrust', -68, 32)]:
    scene.frame_set(frame)
    a = math.radians(angle)
    center = (0, 0, .95)
    if frame == 12:
        camera.data.ortho_scale = 2.23
        center = (-.065, 0, 1)
    if frame == 32:
        camera.data.ortho_scale = 2.5
        scene.render.resolution_x, scene.render.resolution_y = 920, 780
        center = (0, -.81, .92)
    camera.location = Vector(center) + Vector((sin(a)*5, -cos(a)*5, 0))
    point_at(camera, center)
    scene.render.filepath = str(OUT / (name + '.png'))
    bpy.ops.render.render(write_still=True)
