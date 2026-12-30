import test from 'node:test'
import assert from 'node:assert/strict'
import { Run } from '../../src/modules/tidebound/run.ts'
import { guide } from '../../src/modules/tidebound/guide.ts'

const step=1/120
function advance(r, until) {
  for(let n=0;n<50000 && !r.over;n++) {
    if(until()) return
    r.step(step)
  }
  assert.fail('Unexpected stop at '+r.distance+' '+r.reason)
}

test('a visible turn intent just before the old cutoff is not spent changing lanes',()=>{
  const r=new Run(4)
  for(const [m,key] of [[14.5,'up'],[34,'down'],[50,'left']]) {
    advance(r,()=>r.distance>=m)
    r.input(key)
  }
  advance(r,()=>r.distance>=66)
  assert.equal(guide(r).next,'right')
  const coins=r.coins
  r.input('right')
  assert.equal(r.planned,1)
  advance(r,()=>r.turns===1)
  assert.equal(r.coins,coins+1)
  assert.equal(r.x,0)
  assert.equal(r.rescued,false)
  assert.equal(r.gap,6)
})

test('first new action in the recovery window survives, opposing early swipes cannot cancel an action',()=>{
  for(const [first,next,field] of [['up','down','slide'],['down','up','jump']]) {
    const r=new Run(4)
    r.input(first)
    r.input(next)
    for(let i=0;i<120;i++) r.step(step)
    assert.equal(r[field],0)
    r.input(first)
    advance(r,()=>Math.max(r.jump,r.slide)>.9)
    r.input(next)
    r.input(first)
    assert.equal(r[field],0)
    advance(r,()=>r[field])
    assert.equal(r.jump*r.slide,0)
    assert.ok(r[field]<.02)
  }
})

// Fully generated routes, no state editing. First evade late, then follow the
// next gold cue before the previous action has completed its recovery.
function play(seed, leg, mode='adjacent') {
  const run=new Run(seed)
  let previous, moved=false, buffered=0
  const gate=i=>i.kind==='duck'||i.kind==='vault'
  advance(run,()=>{
    if(run.turns===leg) {
      if(mode!=='adjacent') {
        if(!moved && mode==='trail') { run.input('left'); moved=true }
        if(run.along>16) return true
      } else if(run.along>run.seg.items.filter(gate).at(-1).at+.1) return true
    }
    if(run.inTurn && !run.planned && !(mode==='rescue'&&run.turns===2)) {
      run.input((run.seg.exit || (leg===3?1:-1))===1?'right':'left')
    }
    const g=run.seg.items.find(i=>!i.taken&&(gate(i)||i.kind==='pillar'))
    if(!g || g===previous) return false
    let threshold=.425
    if(mode==='adjacent' && run.turns===leg) {
      const target=run.seg.items.filter(gate)
      if(g===target.at(-2)) threshold=.16
      if(g===target.at(-1)) threshold=.63
    }
    if((g.at-run.along)/run.speed>threshold) return false
    if(g.kind==='pillar') {
      const x=[-1.62,0,1.62].find(x=>!run.seg.items.some(i=>i.at===g.at&&i.x===x))
      const dir=x/1.62-run.lane
      if(dir) run.input(dir>0?'right':'left')
    } else {
      if(run.jump || run.slide) buffered++
      run.input(g.kind==='vault'?'up':'down')
      previous=g
    }
    return false
  })
  if(mode==='adjacent') assert.equal(buffered,1)
  return run
}

test('jump → slide and slide → jump at late-game speeds honour the next cue',()=>{
  for(const [seed,leg] of [[0,13],[4,16],[54321,15],[1,30]]) {
    const run=play(seed,leg)
    assert.equal(run.gap,6,'seed '+seed)
    assert.equal(run.rescued,false)
    assert.ok(!run.events.includes('hurt'))
  }
})

test('fork shield follows the chosen path even when chasing coins, a rescue cannot farm double coins',()=>{
  const hold=play(4,3,'hold')
  const trail=play(4,3,'trail')
  assert.ok(trail.coins>hold.coins)
  assert.ok(trail.shield>11)
  assert.equal(trail.shield,hold.shield)
  const rescue=play(4,3,'rescue')
  assert.ok(rescue.rescued)
  assert.equal(rescue.bonus,false)
})

test('dash never repurposes a lateral dodge before the last gate, normal shields stay lane-bound',()=>{
  const r=new Run(16)
  r.distance=1800
  r.along=r.seg.length-36
  r.dash=1
  r.seg.items=[{at:r.along+5,x:0,kind:'pillar',taken:false}]
  r.step(step)
  r.input('left')
  assert.equal(r.lane,-1)
  assert.equal(r.inTurn,false)
  advance(r,()=>r.inTurn)
  assert.ok(r.seg.items[0].taken)
  const other=new Run(7)
  other.seg.items=[{at:5,x:1.62,kind:'shield',taken:false}]
  advance(other,()=>other.distance>=6)
  assert.equal(other.shield,0)
})

test('a second cue can be buffered even when the two consecutive bars have the same height',()=>{
  for(const [kind,key] of [['vault','up'],['duck','down']]) {
    const r=new Run(4)
    r.seg.items=[{at:1.1,kind,taken:false,x:0},{at:11.05,kind,taken:false,x:0}]
    r.input(key)
    advance(r,()=>r.recovering)
    const cue=guide(r)
    assert.ok(cue.visible && cue.urgent && cue.next===kind)
    r.input(key)
    assert.equal(guide(r).next,'none')
    advance(r,()=>r.distance>=11.4)
    assert.equal(r.gap,6)
    assert.equal(r.queued,null)
  }
})

test('the HUD never promises a second queued action while the first one is pending',()=>{
  const r=new Run(2)
  r.seg.items=[{at:11,kind:'duck',taken:false,x:0}]
  r.input('up')
  advance(r,()=>r.recovering)
  assert.ok(guide(r).urgent)
  r.input('up')
  assert.equal(guide(r).visible,false)
  assert.equal(guide(r).next,'none')
})
