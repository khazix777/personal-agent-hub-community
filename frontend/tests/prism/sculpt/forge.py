"""Build the five articulated characters in Blender 4.3.2; no network, add-ons or external assets.

blender -b --factory-startup -t 4 --python-exit-code 1 --python tests/prism/sculpt/forge.py -- OUTPUT [01234]
"""
import math
from pathlib import Path
import sys
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).parent))
from geo import Geo
from motion import pose
from raiment import raiment
from visage import visage
from armour import limbs, weapons

# Explicit beats. Contact for attack and skill is at t=.58, matching the engine.
CLIPS = {
    'idle': [i/6 for i in range(6)],
    'move': [i/10 for i in range(10)],
    'attack': [0,.12,.22,.32,.414,.5,.58,.66,.72,.81,.91,1],
    'skill': [0,.125,.225,.32,.4,.46,.52,.58,.65,.72,.79,.87,.94,1],
    'guard': [0,.38,.76,1],
    'dash': [0,.14,.27,.38,.5,.62,.73,.86,1],
    'hurt': [0,.145,.31,.46,.64,.8,1],
    'down': [0,.14,.28,.42,.56,.70,.86,1],
}
T=Matrix.Translation


def rot(axis, angle):
    return Matrix.Rotation(angle,4,axis)


def along(start,end,front,length=1):
    z=(Vector(start)-Vector(end)).normalized()
    y=z.cross(Vector(front)).normalized()
    x=y.cross(z).normalized()
    return T(start) @ Matrix((x,y,z*length)).transposed().to_4x4()


def matrices(kind,clip,t):
    state=pose(kind,clip,t)
    root=Vector(state['root'])
    lean,yaw=state['lean'],state['yaw']
    body=T(root) @ rot('Y',lean) @ rot('Z',yaw) @ T((0,0,-.955))
    anchor=body @ Vector((0,0,1.555))
    # The skull pivots at the base of the neck. Limit counter-rotation during a lunge.
    nod=lean*.39
    if clip=='down':
        nod+=.38*t*t
    if clip=='hurt':
        nod-=.14*math.sin(math.pi*t)
    angle=min(1.17,.40+yaw*.39)
    m={'torso':body,'pelvis':T(root) @ rot('Z',yaw) @ T((0,0,-.955)),
       'head':T(anchor) @ rot('Y',nod) @ rot('Z',angle) @ T((0,0,-1.555))}
    for side,sign in [('R',-1),('L',1)]:
        def point(name):
            return Vector(state[name+side])
        shoulder,elbow,hand=[point(key) for key in ('shoulder','elbow','hand')]
        hip,knee,foot=[point(key) for key in ('hip','knee','ankle')]
        # Outboard vectors are biased slightly upward to keep bracers from rolling.
        m['upper'+side]=along(shoulder,elbow,(-.45,sign,.28))
        m['lower'+side]=along(elbow,hand,(.2,sign,.49))
        m['thigh'+side]=along(hip,knee,(0,sign,0))
        m['shin'+side]=along(knee,foot,(0,1,0))
        m['shoe'+side]=T(foot) @ rot('Z',1.28+.28*sign)
        grip=T(hand) @ rot('Y',-state['angle'+side])
        m['palm'+side]=grip
        m['weapon'+side]=grip
        if kind==1 and side=='L':
            m['weaponL']=T(hand+Vector((.069,-.012,0))) @ rot('Z',.89)
    if kind==2:
        for suffix,sign in [('A',1),('B',-1)]:
            tip=m['weaponL'] @ Vector((.52*sign,0,.046))
            nock=Vector(state['handR'])
            m['string'+suffix]=along(tip,nock,(0,1,0),(nock-tip).length)
    return m


def build(kind,output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    g=Geo()
    raiment(g,kind)
    visage(g,kind)
    for side in ('R','L'):
        limbs(g,kind,side)
    weapons(g,kind)
    rest=matrices(kind,'idle',0)
    # Bind each armour panel to its moving segment, with padding over the hinge.
    positions,faces,colors,smooth,parts=[],[],[],[],{}
    for name,(v,f,c,s) in g.bins.items():
        offset=len(positions)
        positions.extend([rest[name] @ Vector(p) for p in v])
        faces.extend([tuple(offset+i for i in face) for face in f])
        colors.extend(c)
        smooth.extend(s)
        parts[name]=list(range(offset,len(positions)))
    mesh=bpy.data.meshes.new('Cloth and armour')
    mesh.from_pydata(positions,[],faces)
    mesh.polygons.foreach_set('use_smooth',smooth)
    mesh.update()
    pigment=mesh.color_attributes.new(name='Pigment',type='BYTE_COLOR',domain='POINT')
    pigment.data.foreach_set('color_srgb',[value/255 for col in colors for value in (*col,255)])
    material=bpy.data.materials.new('Painted silk')
    material.use_nodes=True
    nodes=material.node_tree.nodes
    color=nodes.new('ShaderNodeVertexColor')
    color.layer_name=pigment.name
    skin=nodes.get('Principled BSDF')
    skin.inputs['Roughness'].default_value=.59
    material.node_tree.links.new(color.outputs['Color'],skin.inputs['Base Color'])
    mesh.materials.append(material)
    actor=bpy.data.objects.new(['Ember','Tide','Bough','Veil','Corona'][kind],mesh)
    scene.collection.objects.link(actor)
    data=bpy.data.armatures.new('Rig')
    rig=bpy.data.objects.new('Rig',data)
    scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    for name in parts:
        # Independent world-space IK tracks. Each pivot lies at the physical joint.
        bone=data.edit_bones.new(name)
        origin=rest[name].translation.copy()
        if name in ('torso','pelvis'):
            origin=rest[name] @ Vector((0,0,.955))
        elif name=='head':
            origin=rest[name] @ Vector((0,0,1.555))
        bone.head=origin
        bone.tail=origin+Vector((0,.08,0))
    bpy.ops.object.mode_set(mode='OBJECT')
    actor.parent=rig
    actor.modifiers.new(name='Rig',type='ARMATURE').object=rig
    for name,indices in parts.items():
        actor.vertex_groups.new(name=name).add(indices,1.0,'REPLACE')

    scene.render.fps=24
    frame=1
    previous={}
    for action,times in CLIPS.items():
        scene.timeline_markers.new(action,frame=frame)
        for time in times:
            for name,m in matrices(kind,action,time).items():
                if name not in parts:
                    continue
                b=rig.pose.bones[name]
                pivot=b.bone.matrix_local
                transform=pivot.inverted() @ m @ rest[name].inverted() @ pivot
                loc,q,scale=transform.decompose()
                if name in previous and previous[name].dot(q)<0:
                    q.negate()
                previous[name]=q.copy()
                b.rotation_mode='QUATERNION'
                b.location=loc
                b.rotation_quaternion=q
                b.scale=scale
                for key in ('location','rotation_quaternion','scale'):
                    b.keyframe_insert(data_path=key,frame=frame,group=name)
            frame+=1
    scene.frame_start=1
    scene.frame_end=frame-1
    scene.frame_set(1)
    rig.animation_data.action.name='Combat'
    bpy.ops.export_scene.gltf(filepath=str(output/f'actor{kind}.glb'),export_format='GLB',
                              export_yup=True,export_animations=True,export_skins=True,
                              export_frame_range=True,export_force_sampling=True,
                              export_animation_mode='ACTIVE_ACTIONS',export_cameras=False,
                              export_lights=False,export_extras=False)
    print('actor',kind, 'vertices',len(positions),'parts',len(parts),'frames',frame-1,flush=True)


if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    folder=Path(args[0]).resolve()
    folder.mkdir(parents=True,exist_ok=True)
    for i in (args[1] if len(args)>1 else '01234'):
        build(int(i),folder)
