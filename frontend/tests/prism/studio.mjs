import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const renderer = new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})
const scene = new T.Scene()
const camera = new T.OrthographicCamera(-1,1,1,-1,.05,50)
const group=new T.Group()
const key = new T.DirectionalLight(0xffeedc,2.02)
key.position.set(3,6,5)
const rim = new T.DirectionalLight(0x91d3ff,2.6)
rim.position.set(-2,2,-3)
const glow=new T.DirectionalLight(0xffc188,1.45)
glow.position.set(4,2,-3)
scene.add(group,key,rim,glow,new T.HemisphereLight(0xf4f9ff,0xffc4cb,1.82))
function sheet(w,h,back=false){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  const ctx=c.getContext('2d',{willReadFrequently:true})
  ctx.imageSmoothingQuality='high'
  if(back){
    const ramp=ctx.createLinearGradient(0,0,0,h)
    ramp.addColorStop(0,'#182c45')
    ramp.addColorStop(.66,'#254260')
    ramp.addColorStop(1,'#10233b')
    ctx.fillStyle=ramp
    ctx.fillRect(0,0,w,h)
  }
  return ctx
}
const heroes=sheet(3000,840), faces=sheet(2400,480)
let mixer,kind,model
window.openSculpt=async(raw,id)=>{
  if(model){
    model.traverse(mesh=>{
      if(mesh.isMesh){mesh.geometry.dispose();mesh.material.dispose()}
    })
    group.remove(model)
    mixer.uncacheRoot(model)
  }
  kind=id
  const gltf=await new GLTFLoader().parseAsync(raw,'')
  model=gltf.scene
  group.add(model)
  mixer=new T.AnimationMixer(model)
  const action=mixer.clipAction(gltf.animations[0])
  action.setLoop(T.LoopOnce,1)
  action.clampWhenFinished=true
  action.play()
  model.traverse(o=>{
    if(!o.isMesh)return
    o.material=new T.MeshPhongMaterial({vertexColors:true,side:T.DoubleSide,
      specular:0x211d24,shininess:32})
    o.frustumCulled=false
  })
}
function frame(i,degrees,w,h,width,x,y,offset=false) {
  const a=degrees*Math.PI/180
  group.rotation.y=a
  mixer.setTime((i+1)/24-1.e-7)
  group.updateMatrixWorld(true)
  const height=width*h/w
  if(offset){
    const pivot=model.getObjectByName('head').getWorldPosition(new T.Vector3())
    x+=pivot.x; y+=pivot.y
  }
  camera.left=x-width/2;camera.right=x+width/2
  camera.top=y+height/2;camera.bottom=y-height/2
  camera.position.set(0,0,6)
  camera.updateProjectionMatrix()
  const c=renderer.domElement
  if(c.width!==w||c.height!==h) renderer.setSize(w,h)
  renderer.render(scene,camera)
  return c
}

window.proof=()=>{
  const w=500,h=470,ctx=sheet(w*4,h*5,true)
  for(const [r,frames] of [[0,[0,0,0,0]],[1,[6,9,12,15]],[2,[19,22,24,26]],[3,[32,35,37,40]],[4,[45,50,57,69]]]){
    for(let k=0;k<4;k++){
      const angle=r===0?[-47,0,43,135][k]:0
      ctx.drawImage(frame(frames[k],angle,w,h,r===0?2.52:3.72,r===0?.1:.2,r===0?1.05:1.42),k*w,r*h)
    }
  }
  return ctx.canvas.toDataURL()
}
window.fullBody=()=>{
  return frame(0,-24,1092,1120,2.12,.155,1.04).toDataURL()
}
window.closeup=()=>{
  const c=sheet(820,890,true)
  c.drawImage(frame(0,-22,820,890,.596,0,.033,true),0,0)
  return c.canvas.toDataURL()
}
window.portraits=()=>heroes.canvas.toDataURL('image/webp',.96)
window.heads=()=>faces.canvas.toDataURL('image/webp',.96)

window.bake=()=>{
  if(kind<3){
    heroes.drawImage(frame(0,-8,1300,1092,3.05,.335,1.21),kind*1000,0,1000,840)
  }
  faces.drawImage(frame(0,-23,720,720,.479,0,.053,true),480*kind,0,480,480)
  const cells=[]
  // Oversample and trim each pose independently, retaining its fixed foot origin.
  const w=720,h=576, ox=333, oy=540
  const ctx=sheet(w,h)
  for(let i=0;i<70;i++){
    ctx.clearRect(0,0,w,h)
    ctx.drawImage(frame(i,0,w,h,4,.15,1.4),0,0)
    const data=ctx.getImageData(0,0,w,h).data
    let left=w,right=0,top=h,bottom=0
    for(let j=3;j<data.length;j+=4){
      if(!data[j])continue
      const x=(j>>2)%w,y=Math.floor((j>>2)/w)
      if(x<left) left=x
      if(y<top) top=y
      if(x>right) right=x
      if(y>bottom) bottom=y
    }
    if(left<2||top<2||right>w-3||bottom>h-3||top>=bottom) throw Error('Frame out of bounds '+kind+' / '+i+' '+[left,top,right,bottom])
    left-=2; top-=2
    const a=right-left+3,b=bottom-top+3
    cells.push({i,dx:ox-left,dy:oy-top,a,b,data:ctx.getImageData(left,top,a,b)})
  }
  let x=0,y=0,row=0
  const frames=[]
  cells.sort((a,b)=>b.b-a.b)
  for(const f of cells){
    if(x+f.a>=3072){x=0;y+=row;row=0}
    frames[f.i]=[x,y,f.a,f.b,f.dx,f.dy]
    f.x=x;f.y=y
    x+=f.a+4
    row=Math.max(f.b+4,row)
  }
  const c=sheet(3072,y+row)
  for(const f of cells)c.putImageData(f.data,f.x,f.y)
  return {frames,url:c.canvas.toDataURL('image/webp',.90)}
}
