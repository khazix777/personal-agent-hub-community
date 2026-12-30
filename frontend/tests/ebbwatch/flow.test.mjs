import test from 'node:test'
import assert from 'node:assert/strict'
import { begin, execute } from '../../src/modules/ebbwatch/battle.ts'
import { forecast } from '../../src/modules/ebbwatch/combat.ts'
import { routes, sight, obstruction, passable } from '../../src/modules/ebbwatch/grid.ts'
import { at } from '../../src/modules/ebbwatch/terrain.ts'
import { approach, duration, landing, Playback, reveal } from '../../src/modules/ebbwatch/flow.ts'
import { campaign } from './routes.mjs'

test('落点预演 · 高台与掩体按实际落点结算，推荐射位可达，不会提交指令',()=>{
  let plans=0, tested=0
  for (const [i,kit] of campaign.entries()) {
    const b=begin(i,kit)
    const before=structuredClone(b)
    for(const u of b.units.slice(0,3)) for(const skill of [false,true]) {
      const allowed=routes(b,u)
      for(const [pos] of allowed) {
        if(pos===u.pos) continue
        const preview=landing(b,u,pos,skill)
        const moved=structuredClone(b)
        execute(moved,u.id*10000+1000+pos)
        for(const v of moved.units) {
          const hit=forecast(moved,moved.units[u.id],v,skill)
          assert.deepEqual(preview.options.find(o=>o.unit.id===v.id)?.hit,hit)
          tested++
        }
      }
      for(const v of b.units) {
        const plan=approach(b,u,v,skill,allowed)
        if(!plan) continue
        const moved=structuredClone(b)
        execute(moved,u.id*10000+1000+plan.pos)
        const frames=[]
        execute(moved,u.id*10000+(skill?3000:2000)+v.id,frames)
        assert.equal(Math.abs(frames[0].motion.value),plan.value)
        plans++
      }
    }
    assert.deepEqual(b,before)
  }
  assert.ok(plans>20 && tested>1000)
})

test('六章射线 · 被阻拦时标出的确是石柱，反向视线结果一致',()=>{
  for(let i=0;i<6;i++)for(let a=0;a<72;a++)for(let b=0;b<72;b++) {
    if (!passable(i,a)||!passable(i,b))continue
    const block=obstruction(i,a,b)
    if(block>=0)assert.equal(at(i,block),'#')
    assert.equal(block<0,sight(i,b,a))
  }
})

test('敌方阶段 · 展示快照不泄露下一轮生命、战报或钟印，跳过不改变战斗',()=>{
  const b=begin(0,campaign[0])
  execute(b,1040)
  const mark=[]
  execute(b,3003,mark)
  assert.deepEqual(mark[0].seals,[])
  assert.deepEqual(b.seals,[40])
  execute(b,12003)
  const frames=[], eventCount=b.events.length
  execute(b,24000,frames)
  assert.equal(b.round,2)
  assert.ok(frames.length>1)
  assert.equal(frames[0].eventCount,eventCount)
  assert.ok(frames.every((f,i)=>f.round===1 && (!i||f.eventCount>frames[i-1].eventCount)))
  const saved=structuredClone(b)
  const clock=new Playback()
  clock.start(frames)
  clock.advance(450)
  clock.start([])
  assert.equal(clock.current,undefined)
  assert.deepEqual(b,saved)
})

test('终章实战 · 逐毫秒、30/60/120 Hz 与长帧交错播放，所有动作边界和最终状态一致',()=>{
  const b=begin(5,campaign[5]), frames=[]
  for(const code of campaign[5].orders) execute(b,code,frames)
  const before=structuredClone(b)
  const total=frames.reduce((n,f)=>n+duration(f),0)
  for(const cadence of [[1],[1000/30],[1000/60],[1000/120],[9,17,217,32,0,680]]) {
    const clock=new Playback()
    clock.start(frames)
    let ms=0,index=0,i=0,end=duration(frames[0])
    while(ms<total) {
      const delta=Math.min(cadence[i++%cadence.length],total-ms)
      ms+=delta
      clock.advance(delta)
      while(ms>end+1e-6 && index+1<frames.length)end+=duration(frames[++index])
      if(Math.abs(ms-end)>1e-6) {
        assert.equal(clock.current,frames[index])
        assert.ok(Math.abs((1-clock.progress)*duration(clock.current)-(end-ms))<1e-5)
      }
    }
    clock.advance(.000001)
    assert.equal(clock.current,undefined)
    assert.deepEqual(b,before)
  }
})

test('放大跟随 · 画面内无平移，越界只调整必要距离',()=>{
  assert.equal(reveal(300,360,385,555),300)
  assert.equal(reveal(300,360,598,734),374)
  assert.equal(reveal(300,360,270,366),270)
  assert.equal(reveal(20,360,-2,100),0)
})
