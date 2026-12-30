import test from 'node:test'
import assert from 'node:assert/strict'
import { createFight, HP, step } from '../../../src/modules/prism/wind/fight.ts'
import { Match, command } from '../../../src/modules/prism/wind/play.ts'
import { Rival, observe } from '../../../src/modules/prism/wind/rival.ts'
import { roster, getMove } from '../../../src/modules/prism/wind/moves.ts'

const setup=(mode,kind=0)=>({mode,difficulty:1,order:[[kind,1,2],[3,5,4]],seed:11553})
const pass={x:0,y:0}
const actions={
  lp:['5','lp'],lk:['5','lk'],clp:['2','lp'],clk:['2','lk'],chp:['2','hp'],nearHp:['5','hp'],
  nearHk:['5','hk'],wave:['236','lp'],moon:['214','lk'],rise:['623','hp'],super:['236','hp'],jhk:['5','hk']
}
function perform(g,id){
  if(id==='jhk'){
    g.tick({x:0,y:-1})
    for(let i=0;i<12;i++)g.tick(pass)
  }
  const [motion,key]=actions[id]
  for(let i=0;i<motion.length;i++){
    const d=Number(motion[i])
    g.tick({x:(d-1)%3-1,y:1-Math.floor((d-1)/3),button:i===motion.length-1?key:undefined})
  }
  for(let i=0;i<45;i++){
    if(g.f.events.some(e=>['hit','block','reject','miss'].includes(e.type)))return
    g.tick(pass)
  }
  assert.fail('no impact '+id)
}
test('practice coach awards only a complete unbroken string for each of 24 drills',()=>{
  for(const [i,kit] of roster.entries()) {
    const g=new Match(setup(2,i))
    for(const [n,combo] of kit.combos.entries()){
      g.reset(n)
      for(const [k,id] of combo.ids.entries()){
        perform(g,id)
        assert.equal(g.coach.confirmed,k+1)
        assert.equal(g.coach.success,k===combo.ids.length-1)
      }
      assert.equal(g.coach.damage,HP-g.f.players[1].hp)
      assert.equal(g.f.players[0].meter,300)
    }
  }
  assert.equal(command(getMove(0,'wave'),-1),'↓↙←P')
})
test('guarded, late and incorrect presses give feedback and reset clears buffered inputs',()=>{
  const g=new Match(setup(2))
  g.guard=1
  perform(g,'lp')
  assert.equal(g.coach.confirmed,0)
  assert.match(g.coach.hint,/防住/)
  g.guard=0
  g.reset()
  perform(g,'lp')
  for(let i=0;i<50;i++)g.tick(pass)
  assert.match(g.coach.hint,/已断/)
  perform(g,'nearHp')
  assert.match(g.coach.hint,/打出/)
  assert.equal(g.coach.success,false)
  g.reset()
  assert.equal(g.f.players[0].reader.history.length,0)
  assert.equal(g.coach.confirmed,0)
  g.free=false
  g.tick(pass)
  assert.equal(g.f.players[0].meter,100)
})
test('a full seeded three-person match is repeatable and keeps survivor health, team meter and order',()=>{
  const simulate=()=>{
    const g=new Match(setup(1))
    const cpu=new Rival(1,776)
    assert(!g.advance())
    do {
      while(g.f.winner===-1 && g.f.frame<8000)g.tick(cpu.act(observe(g.f,0)))
      assert.notEqual(g.f.winner,-1)
      const {players,winner}=g.f
      if(!g.advance())break
      for(const [side,p] of g.f.players.entries()){
        assert.equal(p.kind,g.setup.order[side][g.index[side]])
        assert.equal(p.hp,winner===side?Math.min(HP,players[side].hp+120):HP)
        assert.equal(p.meter,players[side].meter)
      }
    }while(g.rounds.length<=5)
    assert.notEqual(g.result,-1)
    assert(g.rounds.length>=3 && g.rounds.length<=5)
    assert(!g.advance())
    return g.rounds
  }
  assert.deepEqual(simulate(),simulate())
})
test('AI decisions ignore pending controls, future directions, input history and unobservable state',()=>{
  const f=createFight(0,2)
  const a=new Rival(2,79),b=new Rival(2,79)
  const opponent=f.players[0]
  for(let i=0;i<600;i++){
    const normal=observe(f,1)
    const previous={dir:opponent.dir,pending:opponent.pending,reader:opponent.reader}
    Object.assign(opponent,{pending:{button:'throw'},dir:1,reader:null})
    const blind=observe(f,1)
    Object.assign(opponent,previous)
    assert.deepEqual(normal,blind)
    const ai=a.act(normal)
    assert.deepEqual(ai,b.act(blind))
    step(f,{x:opponent.face,y:0,button:i%17===0?'hk':undefined},ai)
  }
})
test('difficulty changes reaction delay and tactics without changing the rules or fighter stats',()=>{
  const wins=[0,0,0]
  for(const rank of [0,1,2]){
    let read=false,reflected=false
    const g=new Match({...setup(0),difficulty:rank})
    const snapshot=createFight(0,3)
    assert.deepEqual(g.f,snapshot)
    for(let i=0;i<[15,9,5][rank];i++)assert.deepEqual(g.rival.act(observe(g.f,1)),pass)
    for(let a=0;a<6;a++)for(let b=0;b<6;b++){
      const f=createFight(a,b)
      const cpu=new Rival(rank,419+a*167+b*893)
      while(f.winner===-1 && f.frame<6000){
        const pad={x:f.players[0].face,y:0,button:f.frame%7===0?'hp':undefined}
        step(f,pad,cpu.act(observe(f,1)))
        read ||= cpu.plan==='读招返照'
        reflected ||= f.events.some(e=>e.side===1 && e.type==='counter' && e.move?.effect==='counter')
      }
      assert.notEqual(f.winner,-1)
      if(f.winner===0)wins[rank]++
    }
    assert.equal(read,rank>0)
    if(rank>0)assert.ok(reflected)
  }
  assert(wins[0]>wins[1] && wins[1]>wins[2] && wins[2]>0,JSON.stringify(wins))
})

test('close-up projection keeps ordering and every hitbox overlap, including crossings at the edge',async()=>{
  const {projection}=await import('../../../src/modules/prism/wind/projection.ts')
  for(let gap=-350;gap<=350;gap++){
    const project=projection(750,750+gap)
    assert(Math.abs((project(750)+project(750+gap))-1500-gap)<1e-6)
    const distance=Math.abs(project(750)-project(750+gap))
    if(Math.abs(gap)>=230)assert.equal(distance,Math.abs(gap))
    if(Math.abs(gap)===152)assert(distance>=205 && distance<=215)
    const points=[750,750+gap,750-42,750+42,750+gap-42,750+gap+42]
    for(const a of points)for(const b of points)assert.equal(a<=b,project(a)<=project(b))
  }
})

test('four-hit lessons punish the indicated guards and fail against the correct defense',()=>{
  for(const [kind,guard] of [[1,1],[3,2],[5,2]]){
    const g=new Match(setup(2,kind))
    const ids=roster[kind].combos[3].ids
    g.reset(3)
    g.guard=3-guard
    perform(g,ids[0])
    assert.equal(g.coach.confirmed,0)
    assert.match(g.coach.hint,/防住/)
    g.reset(3)
    g.guard=guard
    for(const id of ids)perform(g,id)
    assert.ok(g.coach.success)
    assert.equal(g.coach.confirmed,4)
  }
})
