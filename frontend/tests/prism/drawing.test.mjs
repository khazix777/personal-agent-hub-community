import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { buildSync } from 'esbuild'
import { Animator, heightScale } from '../../src/modules/prism/animation.ts'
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

function setup(t,cache=false) {
  const surfaces=[]
  const original=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas')
  t.after(()=>{
    if(original) Object.defineProperty(globalThis,'OffscreenCanvas',original)
    else delete globalThis.OffscreenCanvas
  })
  class Surface extends EventTarget {
    constructor(width,height) {
      super()
      this.width=width
      this.height=height
      this.ctx=context(this)
      surfaces.push(this)
    }
    getContext(){return this.ctx}
  }
  globalThis.OffscreenCanvas=cache?Surface:undefined
  const battle=createBattle(1,{kind:0,core:1,gear:-1,level:0})
  const actor=battle.left[0]
  const stage=new Theatre()
  const screen=context()
  const images=frames.map((_,kind)=>({kind}))
  const draw=(reduced=false,fall=0)=>stage.draw(screen,images,battle,reduced,fall)
  return {stage,images,screen,battle,actor,draw,surfaces}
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

test('dash ghosts and repeated poses reuse a single scaled crop with the original foot anchor',t=>{
  const {draw,actor,battle,screen,surfaces}=setup(t,true)
  Object.assign(actor,{action:'dash',dashTime:.18,dashDir:1,progress:.5})
  draw()
  battle.time=.01
  draw()
  assert.equal(surfaces.length,2)
  assert.equal(screen.draws.length,10)
  const sheet=screen.draws.at(-1)[0]
  assert.equal(sheet.ctx.draws.length,1)
  const [src,sx,sy,w,h,left,top,width,height]=sheet.ctx.draws[0]
  assert.equal(src.kind,0)
  const [x,y,cw,ch,ox,oy]=frames[0][50]
  assert.deepEqual([sx,sy,w,h],[x,y,cw,ch])
  const scale=heightScale(0)/180
  assert.deepEqual([width,height],[cw*scale,ch*scale])
  const main=screen.draws.at(-1)
  assert.equal(main[5]+left,-ox*scale)
  assert.equal(main[6]+top,-oy*scale)
  assert.deepEqual(screen.draws.slice(-4).map(d=>d[5]-main[5]),[-108,-72,-36,0])
  draw(true)
  assert.equal(screen.draws.length,12)
})

test('all poses fit the bounded pool and context loss falls back to direct drawing',t=>{
  const {draw,actor,images,battle,screen,surfaces}=setup(t,true)
  for(let kind=0;kind<frames.length;kind++) {
    const scale=heightScale(kind)/180
    for(const [,,w,h,x,y] of frames[kind]) {
      assert.ok(Math.ceil(x*scale)+Math.ceil((w-x)*scale)<=400)
      assert.ok(Math.ceil(y*scale)+Math.ceil((h-y)*scale)<=400)
    }
    actor.kind=kind
    for(let i=0;i<14;i++) {
      Object.assign(actor,{action:'skill',progress:i/13})
      battle.time+=.01
      draw()
    }
  }
  assert.ok(surfaces.length>0 && surfaces.length<=20)
  for(const cell of surfaces) {
    assert.ok(cell.width<=400 && cell.height<=400)
    for(const [, , , , ,x,y,w,h] of cell.ctx.draws) {
      assert.ok(x>=0 && y>=0 && x+w<=cell.width && y+h<=cell.height)
    }
  }
  assert.ok(screen.draws.every(draw=>surfaces.includes(draw[0])))
  surfaces[0].dispatchEvent(new Event('contextlost'))
  battle.time+=.01
  draw()
  assert.equal(screen.draws.at(-1)[0],images[actor.kind])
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
