import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { createFight, step } from '../../../src/modules/prism/wind/fight.ts'
import { getMove } from '../../../src/modules/prism/wind/moves.ts'

// Bundle the runtime module with the same TS and JSON imports as the app.
// The recorder verifies paint decisions, never estimates frame rate.
const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('../../../src/modules/prism/wind/scene.ts',import.meta.url))],
  format:'esm',bundle:true,write:false,platform:'node'})
const { Scene }=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
function recorder(){
  const calls={clears:0,draws:0,rects:0,fills:0,gradients:0,strokes:0,turns:0,curves:0,labels:[]}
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
    fill(){calls.fills++},
    fillText(text){calls.labels.push(text)},
    stroke(){calls.strokes++},
    rotate(){calls.turns++},
    quadraticCurveTo(){calls.curves++},
    createRadialGradient(){calls.gradients++;return {addColorStop(){}}},
  },{get:(object,key)=>object[key]??(()=>{})})
  return {ctx,calls}
}
const empty={x:0,y:0}
const impact={type:'hit',side:0,text:'−38',x:870,y:218}
function paint(scene,f,reduced=false){
  const {ctx,calls}=recorder()
  scene.draw(ctx,f,[],1,reduced,false)
  return calls
}
test('six impact silhouettes batch their shards, reuse a gradient and do not advance hit stop',()=>{
  const patterns=new Set()
  for(let k=0;k<6;k++){
    const f=createFight(k,0),scene=new Scene(),{ctx,calls}=recorder()
    f.stop=5
    f.events=[{...impact,move:getMove(k,'lp')}]
    const before=JSON.stringify(f)
    scene.prepare(f)
    scene.events(f)
    scene.draw(ctx,f,[],.25,false,false)
    patterns.add(calls.turns)
    assert(calls.fills<=8) // shadows, petals, core and the two colours
    scene.draw(ctx,f,[],.75,false,false)
    assert.equal(calls.gradients,1)
    const quiet=paint(scene,f,true)
    assert.equal(quiet.gradients,0)
    assert.equal(quiet.turns,0)
    assert.equal(quiet.labels.at(-1),impact.text)
    assert.equal(JSON.stringify(f),before)
  }
  assert.equal(patterns.size,6)
})
test('saturated impacts keep only the last sixteen labels and retire particles before text',()=>{
  const f=createFight(0,1),scene=new Scene()
  scene.prepare(f)
  f.events=Array.from({length:35},(_,i)=>({...impact,text:String(i)}))
  const latest=f.events.slice(-16).map(e=>e.text)
  scene.events(f)
  for(const e of f.events)e.text='reused'
  f.events.length=0
  assert.deepEqual(paint(scene,f).labels.slice(2),latest)
  f.frame=16
  scene.events(f)
  const tail=paint(scene,f)
  assert.equal(tail.turns,0)
  assert.equal(tail.gradients,0)
  assert.deepEqual(tail.labels.slice(2),latest)
  f.frame=30
  scene.events(f)
  assert.deepEqual(paint(scene,f).labels,['1P','CPU'])
})
test('guard stays legible in reduced motion, super and evasive trails are optional',()=>{
  const f=createFight(3,0),scene=new Scene()
  scene.prepare(f)
  f.events=[{...impact,type:'start',move:getMove(3,'super')},{...impact,type:'block',text:'防御'}]
  scene.events(f)
  const full=paint(scene,f),quiet=paint(scene,f,true)
  assert(full.turns>0 && full.strokes>quiet.strokes)
  assert(quiet.strokes>0 && !quiet.turns)
  assert.equal(quiet.labels.at(-1),'防御')
  const dodge=new Scene()
  dodge.prepare(f)
  step(f,{...empty,button:'roll'},empty)
  dodge.events(f)
  assert(paint(dodge,f).curves>0)
  assert.equal(paint(dodge,f,true).curves,0)
  while(f.players[0].roll>8){
    dodge.prepare(f)
    step(f,empty,empty)
    dodge.events(f)
  }
  assert.equal(paint(dodge,f).curves,0)
})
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
