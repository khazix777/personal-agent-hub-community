import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { createFight, step } from '../../../src/modules/prism/wind/fight.ts'

// Bundle the runtime module with the same TS and JSON imports as the app.
// The recorder verifies paint decisions, never estimates frame rate.
const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('../../../src/modules/prism/wind/scene.ts',import.meta.url))],
  format:'esm',bundle:true,write:false,platform:'node'})
const { Scene }=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
function recorder(){
  const calls={clears:0,draws:0,rects:0}
  const ctx=new Proxy({
    clearRect(){calls.clears++},
    drawImage(_img,sx,sy,w,h,x,y,dw,dh){
      assert([sx,sy,w,h,x,y].every(Number.isFinite))
      assert(sx>=0&&sy>=0&&w>0&&h>0)
      assert.equal(dw,w)
      assert.equal(dh,h)
      calls.draws++
    },
    rect(){calls.rects++},
    createRadialGradient(){return {addColorStop(){}}},
  },{get:(object,key)=>object[key]??(()=>{})})
  return {ctx,calls}
}
const empty={x:0,y:0}
test('each full-detail frame preserves native sprite resolution, movement and debug overlays',()=>{
  const f=createFight(0,3),scene=new Scene(),{ctx,calls}=recorder()
  const display=(boxes=false)=>scene.draw(ctx,f,[],1,false,boxes)
  scene.prepare(f)
  display()
  display()
  assert.equal(calls.clears,2)
  f.players[0].progress=.54
  display()
  f.players[1].x+=1
  display()
  assert.equal(calls.clears,4)
  display(true)
  assert.equal(calls.rects,2)
  display()
  assert.equal(calls.clears,6)
  assert.equal(calls.draws,12)
})
test('every attack, impact, stun and projectile uses real unscaled cells at 60 and 120 samples per second',()=>{
  for(let k=0;k<6;k++){
    const f=createFight(k,(k+3)%6),scene=new Scene(),{ctx,calls}=recorder()
    f.players[0].x=720
    f.players[1].x=880
    for(let i=0;i<165;i++){
      const input=i===0?{...empty,button:'hp'}:i===53?{x:0,y:1}:i===54?{x:1,y:1}:
        i===55?{x:1,y:0,button:'lp'}:i===120?{...empty,button:'roll'}:empty
      scene.prepare(f)
      step(f,input,empty)
      scene.events(f)
      const before=calls.draws
      scene.draw(ctx,f,[],.25,false,false)
      scene.draw(ctx,f,[],.75,false,false)
      if(f.players[0].move || f.stop || f.shots.length || f.players[0].roll)assert.equal(calls.draws-before,4)
    }
    assert(calls.draws>200)
  }
})
