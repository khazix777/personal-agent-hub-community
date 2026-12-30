import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { buildSync } from 'esbuild'
import { Animator, heightScale, stagePositions } from '../../src/modules/prism/animation.ts'
import { createBattle } from '../../src/modules/prism/battle.ts'
import frames from '../../src/modules/prism/frames.json' with { type: 'json' }

// Exercise the real drawing code without decoding atlases or starting a browser.
const built=buildSync({
  entryPoints:[resolve(import.meta.dirname,'../../src/modules/prism/render.ts')],
  bundle:true, write:false, format:'esm', loader:{'.webp':'empty'},
})
const { Theatre }=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'))
const noop=()=>{}
function context(canvas={width:1600,height:840}) {
  return {
    canvas, draws:[], text:[], clears:0,
    clearRect(){this.clears++},
    drawImage(...draw){this.draws.push(draw)},
    fillText(text){this.text.push(text)},
    translate:noop, rotate:noop, scale:noop, save:noop, restore:noop,
    fill:noop, stroke:noop, ellipse:noop, arc:noop, moveTo:noop, lineTo:noop,
    beginPath:noop, closePath:noop, strokeText:noop, fillRect:noop, strokeRect:noop,
  }
}

function setup(t) {
  const original=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas')
  t.after(()=>{
    if(original) Object.defineProperty(globalThis,'OffscreenCanvas',original)
    else delete globalThis.OffscreenCanvas
  })
  globalThis.OffscreenCanvas=class {
    constructor(){assert.fail('creating an intermediate surface during combat')}
  }
  const battle=createBattle(1,{kind:0,core:1,gear:-1,level:0})
  const actor=battle.left[0]
  const stage=new Theatre()
  const screen=context()
  const images=frames.map((_,kind)=>({kind}))
  const draw=(reduced=false,fall=0)=>stage.draw(screen,images,battle,reduced,fall)
  return {stage,images,screen,battle,actor,draw}
}

test('extra refreshes cannot insert idle poses between steps, but a blocked step stops',t=>{
  const {draw,actor,battle,screen}=setup(t)
  actor.action='move'
  draw()
  const advance=()=>{battle.time+=.1; actor.x+=heightScale(0)*1.18/5; draw()}
  const crop=()=>screen.draws.at(-1).slice(1,5)
  advance()
  assert.deepEqual(crop(),frames[0][8].slice(0,4))
  draw()
  draw()
  assert.equal(screen.clears,2)
  assert.equal(screen.draws.length,4)
  screen.canvas.width=1200
  draw()
  assert.deepEqual(crop(),frames[0][8].slice(0,4))
  advance()
  assert.deepEqual(crop(),frames[0][10].slice(0,4))
  battle.time+=.1
  draw()
  assert.deepEqual(crop(),frames[0][0].slice(0,4))
})

test('new effects, reduced motion, resize, practice rewind and knockout all invalidate the frame',t=>{
  const {draw,actor,battle,screen,stage}=setup(t)
  battle.time=79.9
  draw()
  stage.add({type:'hit',text:'−31',from:1120,x:370,element:0,side:1},battle.time)
  draw()
  assert.deepEqual(screen.text,['−31'])
  draw(true)
  screen.canvas.width=800
  draw(true)
  battle.time=0
  draw(true)
  assert.equal(screen.clears,5)
  assert.equal(screen.text.length,3)
  actor.hp=0
  actor.action='down'
  draw(true,.42)
  draw(true,.42)
  assert.equal(screen.clears,6)
  assert.deepEqual(screen.draws.at(-1).slice(1,5),frames[0][69].slice(0,4))
})

test('recoil cannot mask a committed strike, recovery, guard, dash or knockout',t=>{
  const {actor}=setup(t)
  const animator=new Animator()
  const pose=()=>animator.frame(actor,370,.1,false,.42)
  actor.hurt=.07
  assert.equal(pose(),58)
  Object.assign(actor,{action:'skill',casting:'core',progress:.58})
  assert.equal(pose(),35)
  Object.assign(actor,{casting:'',recovery:.21})
  assert.equal(pose(),35)
  Object.assign(actor,{action:'guard',braced:.09})
  assert.equal(pose(),45)
  Object.assign(actor,{action:'dash',dashTime:.18,progress:.5,braced:0,recovery:0})
  assert.equal(pose(),50)
  Object.assign(actor,{action:'down',hp:0,dashTime:0})
  assert.equal(pose(),69)
})

test('dash ghosts keep the original source, fractional foot anchor and spacing',t=>{
  const {draw,actor,images,screen}=setup(t)
  Object.assign(actor,{action:'dash',dashTime:.18,dashDir:1,progress:.5})
  draw()
  const [x,y,w,h,ox,oy]=frames[0][50]
  const scale=heightScale(0)/180
  assert.equal(screen.draws.length,5)
  for(const [index,shift] of [-108,-72,-36,0].entries()){
    assert.deepEqual(screen.draws[index+1],[images[0],x,y,w,h,-ox*scale+shift,-oy*scale,w*scale,h*scale])
  }
  draw(true)
  assert.equal(screen.draws.length,7)
  assert.deepEqual(screen.draws.at(-1),screen.draws[4])
})

test('bow attack, skill and core draw every windup pose directly, even with OffscreenCanvas available',t=>{
  const {draw,actor,images,battle,screen}=setup(t)
  actor.kind=2
  actor.x+=.375
  const [hero]=stagePositions(actor.x,battle.right[0].x)
  const scale=heightScale(2)/180
  const translations=[]
  screen.translate=(x,y)=>translations.push([x,y])
  for(const [casting,first,last] of [['attack',16,22],['skill',28,35],['core',28,35]]){
    for(let frame=first;frame<=last;frame++){
      const progress=(frame-first)/(last-first)
      Object.assign(actor,{action:casting==='attack'?'attack':'skill',casting,
        progress:.58*progress,duration:.3,windup:.3*(1-progress)})
      battle.time+=1/60
      translations.length=screen.draws.length=0
      draw()
      const [x,y,w,h,ox,oy]=frames[2][frame]
      assert.equal(screen.draws.length,2)
      assert.deepEqual(screen.draws[1],[images[2],x,y,w,h,-ox*scale,-oy*scale,w*scale,h*scale])
      assert.deepEqual(translations[1],[hero,675])
      assert.ok(translations[2].every(Number.isFinite))
    }
  }
})

test('damage does not obscure a skill label over the same fighter or lift the other side',t=>{
  const {draw,battle,screen,stage}=setup(t)
  const labels=[]
  screen.fillText=(text,x,y)=>labels.push({text,x,y})
  const [me,foe]=[battle.left[0].x,battle.right[0].x]
  stage.add({type:'cast',text:'涌潮震',from:foe,x:me,side:1,element:1},0)
  stage.add({type:'cast',text:'符核',from:me,x:foe,side:0,element:0},0)
  stage.add({type:'hit',text:'−72',from:me,x:foe,side:0,element:0},.36)
  battle.time=.4
  draw()
  assert.equal(labels[0].x,labels[2].x)
  assert.ok(labels[2].y-labels[0].y>55)
  assert.ok(labels[1].y>labels[0].y)
})
