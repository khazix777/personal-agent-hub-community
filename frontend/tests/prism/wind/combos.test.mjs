import test from 'node:test'
import assert from 'node:assert/strict'
import { createFight, step, HP } from '../../../src/modules/prism/wind/fight.ts'
import { roster, getMove } from '../../../src/modules/prism/wind/moves.ts'

const neutral={x:0,y:0}
const motions={
  lp:['5','lp'],lk:['5','lk'],clp:['2','lp'],clk:['2','lk'],chp:['2','hp'],
  nearHp:['5','hp'],nearHk:['5','hk'],wave:['236','lp'],moon:['214','lk'],jhk:['5','hk'],
  rise:['623','hp'],super:['236236','hp'],
}

// The drill uses actual Pad samples, never a move ID or a forced animation.
// Only the initial positions and the selected fighter differ between runs.
function perform(kind,side,ids,delay,halfSuper=false) {
  const f=createFight(kind,kind)
  const p=f.players[side],q=f.players[1-side]
  f.players[0].x=720
  f.players[1].x=880
  const hits=[],starts=[]
  const frame=(dir=5,button)=>{
    const pad={x:((dir-1)%3-1)*p.face,y:1-Math.floor((dir-1)/3),button}
    step(f,side?neutral:pad,side?pad:neutral)
    for(const e of f.events) {
      assert.notEqual(e.type,'reject',e.text)
      if(e.type==='start')starts.push(e.move.id)
      if(e.type==='hit') {
        assert.equal(e.side,side)
        assert.equal(p.combo,hits.length+1)
        hits.push({id:e.move.id,frame:f.elapsed,damage:e.damage})
      }
    }
  }
  for(const id of ids) {
    const count=hits.length
    if(id==='jhk'){
      frame(8)
      for(let i=0;i<12;i++)frame()
    }
    const [code,button]=motions[id]
    const directions=halfSuper && id==='super'?'236':code
    for(let i=0;i<directions.length;i++)frame(Number(directions[i]),i===directions.length-1?button:undefined)
    for(let i=0;i<65 && hits.length===count;i++)frame()
    assert.equal(hits.at(-1)?.id,id)
    for(let i=0;i<delay;i++)frame()
  }
  assert.deepEqual(starts,ids)
  assert.deepEqual(hits.map(h=>h.id),ids)
  assert.equal(p.combo,ids.length)
  const total=ids.reduce((sum,id,i)=>sum+Math.round(getMove(kind,id).damage*(1-i*.12)),0)
  assert.equal(p.comboDamage,total)
  assert.equal(q.hp,HP-total)
  assert.ok(p.meter>=0 && (ids.includes('super')?p.meter<100:p.meter>=100))
  return hits
}

for(const [kind,kit] of roster.entries()){
  test(kit.name+' · all four drills connect facing either way with early or late inputs',()=>{
    assert.equal(kit.combos.length,4)
    assert.equal(kit.moves.length,19)
    assert.equal(new Set(kit.moves.map(m=>m.id)).size,kit.moves.length)
    assert.equal(kit.moves.filter(m=>m.type==='special').length,3)
    assert.equal(kit.moves.filter(m=>m.type==='super').length,1)
    for(const [index,combo] of kit.combos.entries()){
      const ids=combo.ids
      assert.equal(ids.length,index===3?4:3)
      assert.equal(getMove(kind,ids[0]).type,'normal')
      const original=perform(kind,0,ids,1)
      const mirrored=perform(kind,1,ids,1)
      assert.deepEqual(mirrored,original)
      perform(kind,0,ids,7)
      perform(kind,1,ids,7)
      if(ids.includes('super'))perform(kind,0,ids,1,true)
    }
  })
}

test('contact ticks and scaled damage are reproducible, including projectile travel',()=>{
  assert.deepEqual(perform(0,0,['lp','nearHp','wave'],1),[
    {id:'lp',frame:4,damage:38},{id:'nearHp',frame:10,damage:74},{id:'wave',frame:21,damage:85},
  ])
  assert.deepEqual(perform(0,0,['nearHp','wave','super'],1),[
    {id:'nearHp',frame:6,damage:84},{id:'wave',frame:17,damage:99},{id:'super',frame:25,damage:231},
  ])
  assert.equal(perform(2,1,['lk','nearHk','moon'],1).at(-1).frame,30)
})

test('each fighter has a distinct set of special effects, with positive valid frame data',()=>{
  assert.equal(new Set(roster.map(k=>k.moves.filter(m=>m.type==='special').map(m=>m.effect).join('/'))).size,roster.length)
  for(const kit of roster)for(const m of kit.moves){
    for(const n of [m.startup,m.active,m.recovery,m.damage,m.hitstun,m.blockstun])assert.ok(Number.isInteger(n)&&n>0)
    assert.ok(m.bottom<m.top && m.reach>42)
    assert.ok(m.effect!=='shot'||m.speed>0)
    assert.ok(m.tip.length>0)
  }
})
