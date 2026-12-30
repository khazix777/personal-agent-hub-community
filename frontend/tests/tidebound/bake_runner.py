"""Blender 4.3 background bake. Run via export-runner.mjs, not from the player."""
import json
from math import pi
from pathlib import Path

import bpy
from mathutils import Matrix, Vector


def world(values):
    """Three stores matrices as four consecutive columns."""
    return Matrix([values[i:i + 4] for i in range(0, 16, 4)]).transposed()


def rows(values, n=3):
    return zip(*[iter(values)] * n, strict=True)


cache = Path(__file__).resolve().parents[3] / '.cache' / 'tide'
source = json.loads((cache / 'runner-source.json').read_text())
bones = source['bones']
axis = Matrix.Rotation(pi / 2, 4, 'X')  # Three Y-up -> Blender Z-up
inv_axis = axis.inverted()
bind_inv = [world(b['inverse']) for b in bones]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = source['fps']
scene.frame_start = 0
scene.frame_end = max(len(c['frames']) - 1 for c in source['clips'])

mesh = bpy.data.meshes.new('Lanxiao')
mesh.from_pydata([(x, -z, y) for x, y, z in rows(source['position'])],
                 [], list(rows(source['indices'])))
mesh.update()
for face in mesh.polygons:
    face.use_smooth = True
colors = mesh.color_attributes.new(name='Pigment', type='FLOAT_COLOR', domain='POINT')
for point, rgb in zip(colors.data, rows(source['color']), strict=True):
    point.color = (*rgb, 1.0)
material = bpy.data.materials.new('Lanxiao')
material.use_nodes = True
graph = material.node_tree
pigment = graph.nodes.new('ShaderNodeVertexColor')
pigment.layer_name = colors.name
surface = graph.nodes.get('Principled BSDF')
surface.inputs['Roughness'].default_value = .73
graph.links.new(pigment.outputs['Color'], surface.inputs['Base Color'])
mesh.materials.append(material)
runner = bpy.data.objects.new('Lanxiao', mesh)
scene.collection.objects.link(runner)

armature = bpy.data.armatures.new('Tidebound')
rig = bpy.data.objects.new('Tidebound', armature)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
heads = [(axis @ m.inverted()).translation for m in bind_inv]
for i, joint in enumerate(bones):
    bone = armature.edit_bones.new(joint['name'])
    bone.head = heads[i]
    # Preserve even coincident origins (spine and pelvis) as separate joints.
    children = (heads[j] for j, b in enumerate(bones) if b['parent'] == i
                and (heads[j] - heads[i]).length > .001)
    bone.tail = next(children, heads[i] + Vector((0, 0, .08)))
    if joint['parent'] >= 0:
        bone.parent = armature.edit_bones[bones[joint['parent']]['name']]
bpy.ops.object.mode_set(mode='OBJECT')
runner.parent = rig
runner.modifiers.new('Skin', 'ARMATURE').object = rig
groups = [runner.vertex_groups.new(name=b['name']) for b in bones]
for vertex, (ids, weights) in enumerate(zip(rows(source['skinIndex'], 4),
                                           rows(source['skinWeight'], 4), strict=True)):
    for joint, weight in zip(ids, weights):
        if weight > 0:
            groups[joint].add([vertex], weight, 'REPLACE')

rest = [armature.bones[b['name']].matrix_local.copy() for b in bones]
pose = [rig.pose.bones[b['name']] for b in bones]
rig.animation_data_create()
for clip in source['clips']:
    action = bpy.data.actions.new(clip['name'])
    action.use_fake_user = True
    rig.animation_data.action = action
    previous = [None] * len(bones)
    for frame, sample in enumerate(clip['frames']):
        # Deformation in armature space, followed by the new rest transform.
        # Derive local pose deltas without making assumptions about bone roll.
        target = [axis @ world(m) @ bind_inv[i] @ inv_axis @ rest[i]
                  for i, m in enumerate(sample)]
        for i, bone in enumerate(pose):
            parent = bones[i]['parent']
            base = rest[i]
            if parent >= 0:
                base = target[parent] @ rest[parent].inverted() @ base
            delta = base.inverted() @ target[i]
            q = delta.to_quaternion()
            if previous[i] and previous[i].dot(q) < 0:
                q.negate()
            previous[i] = q
            bone.location = delta.translation
            bone.rotation_quaternion = q
            bone.keyframe_insert('location', frame=frame)
            bone.keyframe_insert('rotation_quaternion', frame=frame)
rig.animation_data.action = None
scene.frame_set(0)
bpy.ops.export_scene.gltf(
    filepath=str(cache / 'Tidebound-Lanxiao.glb'), export_format='GLB',
    export_yup=True, export_skins=True, export_vertex_color='ACTIVE',
    export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
    export_frame_range=False, export_anim_single_armature=True, export_rest_position_armature=True,
    export_optimize_animation_size=False, export_leaf_bone=False, export_texcoords=False,
)
