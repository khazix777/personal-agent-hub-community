import test from 'node:test'
import assert from 'node:assert/strict'
import { Run } from '../../src/modules/tidebound/run.ts'
import { corner, guide, swipe } from '../../src/modules/tidebound/guide.ts'
import { ArcadeClock } from '../../src/modules/arcade/clock.ts'

test('diagonal drift and taps are neutral, one axis wins a swipe',()=>{
  assert.equal(swipe(0,-19),undefined)
  assert.equal(swipe(-42,41),undefined)
  assert.equal(swipe(-72,38),'left')
  assert.equal(swipe(27,-68),'up')
  assert.equal(swipe(33,73),'down')
  assert.equal(swipe(57,-11),'right')
})

test('directions at a double pillar lead to its free lane in at most two moves',()=>{
  for (const from of [-1,0,1]) for (const free of [-1,0,1]) {
    const r=new Run(42)
    r.lane=from
    r.seg.items=[-1,0,1].filter(l=>l!==free).map(l=>({at:6,x:l*1.62,kind:'pillar',taken:false}))
    for(let i=0;i<Math.abs(from-free);i++) {
      const cue=guide(r)
      assert.ok(cue.visible && cue.urgent)
      r.input(cue.direction<0?'left':'right')
    }
    assert.equal(r.lane,free)
    assert.equal(guide(r).next,'none')
  }
})

test('camera and player cross both junction orientations without position or heading discontinuities',()=>{
  for (const turn of [-1,1]) {
    const r=new Run(8)
    r.seg.exit=turn
    r.seg.items=[]
    r.along=r.seg.length-1e-7
    r.inTurn=true
    r.input(turn<0?'left':'right')
    const entering=corner(r)
    const oldLength=r.seg.length
    r.step(1/120)
    r.along=1e-7
    const leaving=corner(r)
    assert.ok(Math.abs(entering.x+leaving.z*turn)<1e-6)
    assert.ok(Math.abs(entering.z+oldLength-leaving.x*turn)<1e-6)
    assert.ok(Math.abs(entering.yaw-leaving.yaw+turn*Math.PI/2)<1e-6)
  }
})

test('same input tape at four display rates preserves the 120 Hz trajectory',()=>{
  function playback(hz) {
    const run=new Run(77), clock=new ArcadeClock()
    let ticks=0
    const tape=new Map([[215,'up'],[500,'down'],[719,'left'],[1090,'right']])
    const simulate=dt=>{
      if(tape.has(ticks)) run.input(tape.get(ticks))
      run.step(dt)
      ticks++
    }
    for(let i=0;i<=12*hz;i++) clock.advance(i*1000/hz,simulate,()=>!run.over)
    assert.equal(ticks,1440)
    assert.equal(run.turns,1)
    assert.equal(run.gap,6)
    return run
  }
  const expected=playback(60)
  for(const hz of [30,120,144]) assert.deepEqual(playback(hz),expected)
})
