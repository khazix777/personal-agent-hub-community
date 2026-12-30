import * as T from 'three'
import { bind, full, lite } from './athlete.ts'

type Pose = {
  time: number
  lean: number
  tuck: number
  brake: number
  air: number
  flip: number
  impact: number
  crash: number
}

const down = new T.Vector3(0,-1,0)
const side = new T.Vector3(1,0,0)
type Joint = keyof typeof bind

// Two influences per vertex, shared bind pose. All vertex data, including
// stitched details and the lens, is indexed and submitted in one draw.
function tailoredMesh(low:boolean) {
  const bytes = Uint8Array.from(atob(low ? lite : full),c=>c.charCodeAt(0))
  const data = new DataView(bytes.buffer)
  const count = data.getUint32(0,true)
  const position = new Float32Array(count*3)
  const normal = new Int8Array(count*3)
  const dye = new Uint8Array(count*4)
  const skin = new Uint8Array(count*4)
  const weight = new Uint8Array(count*4)
  for(let i=0,p=4;i<count;i++,p+=16) {
    for (let k=0;k<3;k++) {
      position[i*3+k]=data.getInt16(p+2*k,true)/4000
      normal[i*3+k]=data.getInt8(p+6+k)
    }
    dye.set(bytes.subarray(p+9,p+13),4*i)
    skin[4*i]=bytes[p+13]
    skin[4*i+1]=bytes[p+14]
    weight[4*i]=255-bytes[p+15]
    weight[4*i+1]=bytes[p+15]
  }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(new T.BufferAttribute(new Uint16Array(bytes.buffer,4+16*count),1))
  geometry.setAttribute('position',new T.BufferAttribute(position,3))
  geometry.setAttribute('normal',new T.BufferAttribute(normal,3,true))
  geometry.setAttribute('dye',new T.BufferAttribute(dye,4,true))
  geometry.setAttribute('skinIndex',new T.BufferAttribute(skin,4))
  geometry.setAttribute('skinWeight',new T.BufferAttribute(weight,4,true))
  // Colours and lighting are in display space to match the baked piste.
  // The game sun stays in world space while the skier rotates.
  const material = new T.ShaderMaterial({
    vertexShader:`
      attribute vec4 dye;
      varying vec4 cloth;
      varying vec3 surface;
      varying vec3 eye;
      #include <skinning_pars_vertex>
      void main() {
        mat4 deform = getBoneMatrix(skinIndex.x) * skinWeight.x;
        if (skinWeight.y > 0.) deform += getBoneMatrix(skinIndex.y) * skinWeight.y;
        mat4 local = bindMatrixInverse * deform * bindMatrix;
        vec4 point = modelViewMatrix * local * vec4(position, 1.);
        surface = normalMatrix * mat3(local) * normal;
        cloth = dye;
        eye = -point.xyz;
        gl_Position = projectionMatrix * point;
      }`,
    fragmentShader:`
      varying vec4 cloth;
      varying vec3 surface;
      varying vec3 eye;
      void main() {
        vec3 n = normalize(surface);
        vec3 v = isOrthographic ? vec3(0.,0.,1.) : normalize(eye);
        vec3 sun = normalize(mat3(viewMatrix)*vec3(5.,8.,-4.));
        float up = dot(n,viewMatrix[1].xyz);
        float rim = pow(1.-clamp(dot(n,v),0.,1.),3.);
        float key = max(0.,dot(n,sun));
        float glint = pow(max(0.,dot(n,normalize(v+sun))),mix(12.,76.,cloth.w));
        vec3 sky = mix(vec3(.62,.68,.78),vec3(.86,.89,.94),.5+.5*up);
        vec3 lit = cloth.rgb*(sky+key*vec3(.29,.24,.16));
        vec3 sheen = vec3(.71,.87,1.)*rim*(.15+cloth.w*.25);
        vec3 result = lit + sheen + vec3(1.,.96,.84)*glint*(.035+cloth.w*.58);
        gl_FragColor = vec4(result,1.);
      }`
  })
  return new T.SkinnedMesh(geometry,material)
}

export function createRider(low=false) {
  const root = new T.Group()
  const mesh = tailoredMesh(low)
  mesh.castShadow = true
  mesh.frustumCulled = false
  root.add(mesh)
  const bone = {} as Record<Joint,T.Bone>
  for(const key of Object.keys(bind) as Joint[]) {
    const segment = new T.Bone()
    segment.name = key
    segment.position.fromArray(bind[key])
    bone[key]=segment
    root.add(segment)
  }
  root.updateMatrixWorld(true)
  mesh.bind(new T.Skeleton(Object.values(bone)))
  mesh.geometry.addEventListener('dispose',()=>mesh.skeleton.dispose())
  const rig:Record<string,T.Vector3> = {}
  const mark = (name:string)=>rig[name]=new T.Vector3()
  const hip=mark('hip'), neck=mark('neck'), crown=mark('crown')
  const sides = (['L','R'] as const).map((suffix,i) => ({
    sign:i ? 1 : -1,
    hip:mark('hip'+suffix), knee:mark('knee'+suffix), ankle:mark('ankle'+suffix),
    hand:mark('hand'+suffix), elbow:mark('elbow'+suffix), shoulder:mark('shoulder'+suffix),
    poleTip:mark('poleTip'+suffix), skiTip:mark('skiTip'+suffix), skiTail:mark('skiTail'+suffix),
    toe:mark('toe'+suffix), heel:mark('heel'+suffix),
    boot:bone[`boot${suffix}`], thigh:bone[`thigh${suffix}`], shin:bone[`shin${suffix}`],
    arm:bone[`arm${suffix}`], fore:bone[`fore${suffix}`], grip:bone[`hand${suffix}`]
  }))
  const points = Object.values(rig)
  const joints = Object.values(bone)
  const delta=new T.Vector3(), bend=new T.Vector3(), roll=new T.Quaternion()
  function link(segment:T.Bone,a:T.Vector3,b:T.Vector3) {
    segment.position.copy(a)
    segment.quaternion.setFromUnitVectors(down,delta.subVectors(b,a).normalize())
  }
  function local(p:T.Vector3,b:T.Bone,x:number,y:number,z:number) {
    p.set(x,y,z).applyQuaternion(b.quaternion).add(b.position)
  }
  function pose({time,lean,tuck,brake,air,flip,impact,crash}:Pose) {
    const swing = Math.sin(time*7)
    const fold = Math.min(1,tuck*.93 + impact*.89 + air*.54 + crash*.37)
    const turn = lean*(1-air*.48)*(1-crash*.3)
    const shift = turn*.249 + crash*.045*swing
    const pitch = -.32 - fold*.61 + brake*.11 + crash*.12
    hip.set(shift,.976 - fold*.171 - .087*turn*turn - brake*.064
      + (1-air)*.005*Math.sin(time*11),.075 + fold*.151 + brake*.045)
    bone.hip.position.copy(hip)
    bone.hip.rotation.set(pitch,-turn*.12,-turn*.16,'ZXY')
    bone.belt.position.copy(hip)
    bone.belt.rotation.set(-.05,-turn*.12,-turn*.16,"ZXY")
    local(neck,bone.hip,0,.558,-.032)
    // The neck reaches over the collar in a tuck but the visor looks ahead.
    neck.y += fold*.034
    neck.z -= fold*.02
    bone.neck.position.copy(neck)
    bone.neck.rotation.set(pitch*.24,-lean*.27,-turn*.145,'ZXY')
    local(crown,bone.neck,0,.268,.008)
    for(const leg of sides) {
      const {sign:s,boot,ankle,knee,shoulder,elbow,hand,grip,poleTip}=leg
      boot.position.set(s*(.167+.104*brake+.022*air),Math.abs(turn)*.009+air*(.08+s*.036),-s*turn*.077)
      boot.rotation.set(air*(.051+s*.061),s*(.157*brake-.044*air),-turn*.139,'YXZ')
      local(ankle,boot,0,.15,0)
      local(leg.toe,boot,0,.069,-.189)
      local(leg.heel,boot,0,.069,.104)
      local(leg.skiTip,boot,0,.139,-1.07)
      local(leg.skiTail,boot,0,.057,.78)
      local(leg.hip,bone.hip,s*.104,0,0)
      // Two-link leg IK fixes both the binding and the hip. The outside knee
      // bends into the arc; it never swaps sides with the inside knee.
      delta.subVectors(leg.hip,ankle)
      const reach = delta.length()
      delta.divideScalar(reach)
      const along = (reach*reach+.435**2-.445**2)/(2*reach)
      const radius = Math.sqrt(Math.max(0,.435**2-along**2))
      bend.set(.31*turn+s*(.105+.18*brake),0,-1)
      bend.addScaledVector(delta,-bend.dot(delta)).normalize()
      knee.copy(ankle).addScaledVector(delta,along).addScaledVector(bend,radius)
      link(leg.shin,knee,ankle)
      link(leg.thigh,leg.hip,knee)

      local(shoulder,bone.hip,s*.214,.452,0)
      const spread = .39+brake*.36+air*.53+crash*.39-s*turn*.08+s*swing*.038
      elbow.set(s*spread,-.92+.24*fold,.13+fold*.34+turn*s*.11)
        .normalize().multiplyScalar(.314).add(shoulder)
      hand.set(s*(.18-fold*.27+air*.66+brake*.34),-.34+fold*.73+air*.12+crash*swing*.32,-1)
        .normalize().multiplyScalar(.345).add(elbow)
      link(leg.arm,shoulder,elbow)
      link(leg.fore,elbow,hand)
      grip.position.copy(hand)
      // The pole trails outboard of the forearm. Solve its tilt from hand
      // height so the tip always clears the tangent plane and both skis.
      const tilt = Math.acos(T.MathUtils.clamp((hand.y-.067)/1.14,.09,.97))
      grip.rotation.set(-tilt-.16*fold-.13*air,s*(.26+.305*fold+.095*brake),s*.095,'YXZ')
      local(poleTip,grip,0,-1.14,0)
    }
    // Rotate the complete chain about its centre of mass, including both skis.
    if(flip) {
      roll.setFromAxisAngle(side,flip)
      for(const p of points) { p.y-=.845; p.applyQuaternion(roll); p.y+=.845 }
      for(const b of joints) {
        b.position.y-=.845
        b.position.applyQuaternion(roll)
        b.position.y+=.845
        b.quaternion.premultiply(roll)
      }
    }
  }
  pose({time:0,lean:0,tuck:0,brake:0,air:0,flip:0,impact:0,crash:0})
  root.updateMatrixWorld(true)
  return {root,pose,rig}
}
