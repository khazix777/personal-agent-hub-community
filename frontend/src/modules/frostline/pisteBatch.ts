import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export interface Strip {
  s: number
  piste: T.BufferGeometry
  markers: T.BufferGeometry
  trees: T.Matrix4[]
  stones: T.Matrix4[]
}

// Static terrain is unlit in both modes. Bake display colours once, then
// interpolate fog per vertex rather than encoding every fragment every frame.
export function bakeColour(geo: T.BufferGeometry) {
  const src = geo.getAttribute('color')
  const bytes = new Uint8Array(src.count * 3)
  const c = new T.Color()
  for (let i=0; i<src.count; i++) {
    c.setRGB(src.getX(i),src.getY(i),src.getZ(i)).convertLinearToSRGB()
    bytes[i*3] = Math.round(255*Math.min(1,c.r))
    bytes[i*3+1] = Math.round(255*Math.min(1,c.g))
    bytes[i*3+2] = Math.round(255*Math.min(1,c.b))
  }
  geo.setAttribute('color', new T.BufferAttribute(bytes,3,true))
  return geo
}

export function paint(fog:boolean, texture?:T.Texture) {
  const material = new T.ShaderMaterial({
    side:T.DoubleSide, vertexColors:true, fog,
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog), grain:{value:texture}},
    vertexShader:`
      varying vec3 tint;
      ${texture ? 'varying vec2 coord;' : ''}
      #ifdef USE_FOG
        uniform vec3 fogColor;
        uniform float fogNear, fogFar;
      #endif
      void main() {
        vec4 p = vec4(position, 1.);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        p = modelViewMatrix * p;
        tint = color;
        #ifdef USE_FOG
          tint = mix(color, fogColor, smoothstep(fogNear, fogFar, -p.z));
        #endif
        ${texture ? 'coord = uv;' : ''}
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader:`
      varying vec3 tint;
      ${texture ? 'varying vec2 coord; uniform sampler2D grain;' : ''}
      void main() {
        gl_FragColor = vec4(tint,1.);
        ${texture ? 'gl_FragColor.rgb *= texture2D(grain,coord).rgb;' : ''}
      }`,
  })
  if(texture) material.addEventListener('dispose',()=>texture.dispose())
  return material
}

function ribbon(parts:T.BufferGeometry[],material:T.Material) {
  const offsets=[0]
  for(const g of parts) offsets.push(offsets[offsets.length-1]+(g.index?.count ?? g.getAttribute('position').count))
  const geo=bakeColour(mergeGeometries(parts))
  const mesh=new T.Mesh(geo,material)
  mesh.frustumCulled=false
  return {mesh, window(first:number,end:number) {
    geo.setDrawRange(offsets[first],offsets[end]-offsets[first])
  }}
}

// Trees and rocks retain their seeded transforms. Conservative bounds include
// the full rotated foliage/cap, even for tall cliffs near the edge of the view.
function instances(parts:T.Matrix4[][],geo:T.BufferGeometry,mat:T.Material,level?:'near'|'far') {
  geo.computeBoundingBox()
  const entries=parts.map(list=>list.map((matrix,i)=>{
    const station = -matrix.elements[14]
    const height = matrix.elements[5]
    return { matrix, bounds:geo.boundingBox!.clone().applyMatrix4(matrix),
      switchAt:station-Math.max(38,height*5), revealAt:i%2 ? station-86 : -Infinity }
  }))
  const mesh=new T.InstancedMesh(bakeColour(geo),mat,parts.reduce((n,list)=>n+list.length,0))
  mesh.frustumCulled=false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const previous:T.Matrix4[]=[]
  return {mesh, window(first:number,end:number,view:T.Frustum,s:number) {
    let count=0, changed=false
    for(let i=first;i<end;i++) {
      for(const item of entries[i]) {
        if(level==='near' && s<item.switchAt) continue
        if(level==='far' && (s>=item.switchAt || s<item.revealAt)) continue
        if(!view.intersectsBox(item.bounds)) continue
        if(previous[count]!==item.matrix) {
          previous[count]=item.matrix
          mesh.setMatrixAt(count,item.matrix)
          changed=true
        }
        count++
      }
    }
    mesh.count=count
    if(changed) {
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0,count*16)
      mesh.instanceMatrix.needsUpdate=true
    }
  }}
}

export function batchPiste(strips:Strip[],size:number,tree:T.BufferGeometry,rock:T.BufferGeometry,texture:T.Texture,farTree?:T.BufferGeometry) {
  const root=new T.Group()
  const solid=paint(true)
  texture.colorSpace=T.NoColorSpace
  if(!farTree) {
    texture.anisotropy=1
    texture.minFilter=T.LinearMipmapNearestFilter
  }
  const piste=ribbon(strips.map(e=>e.piste),paint(true,texture))
  const signs=ribbon(strips.map(e=>e.markers),solid)
  const forest=instances(strips.map(e=>e.trees),tree,solid,farTree ? 'near' : undefined)
  const cliffs=instances(strips.map(e=>e.stones),rock,solid)
  // Stagger detail changes tree by tree, retaining tall silhouettes farther
  // out. The old 48 m strip switch could swap a whole hillside in one frame.
  // Keep every tree up to the original maximum near extent (38 + 48 m).
  const distant=farTree && instances(strips.map(e=>e.trees),farTree,solid,'far')
  root.add(piste.mesh,signs.mesh,forest.mesh,cliffs.mesh)
  if(distant) root.add(distant.mesh)
  const horizon=distant ? 190 : 105
  const origin=strips[0].s, limit=strips.length
  const projection=new T.Matrix4(),view=new T.Frustum()
  return {root,update(s:number,camera:T.PerspectiveCamera) {
    camera.updateMatrixWorld()
    view.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    // Preserve the original sector boundaries, including the rear allowance.
    const first=Math.max(0,Math.floor((s-16-origin)/size))
    const end=Math.min(limit,Math.ceil((s+horizon-origin)/size))
    piste.window(first,end)
    signs.window(first,end)
    forest.window(first,end,view,s)
    distant?.window(first,end,view,s)
    cliffs.window(first,end,view,s)
  }}
}
