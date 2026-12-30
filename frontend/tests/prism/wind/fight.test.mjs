import test from 'node:test'
import assert from 'node:assert/strict'
import { createFight, step, hitbox, hurtbox, HP, LIMIT, METER, GAP } from '../../../src/modules/prism/wind/fight.ts'
import { getMove, roster } from '../../../src/modules/prism/wind/moves.ts'

const neutral={x:0,y:0}
const pad=(dir=5,button,face=1)=>({x:((dir-1)%3-1)*face,y:1-Math.floor((dir-1)/3),button})
const back=pad(4,undefined,-1)
const low=pad(1,undefined,-1)

function duel(a=0,b=0,gap=160){
  const f=createFight(a,b)
  const [p,q]=f.players
  p.x=800-gap/2
  q.x=800+gap/2
  const events=[]
  function advance(left=neutral,right=neutral,n=1){
    for(let i=0;i<n;i++){
      step(f,left,right)
      events.push(...f.events.map(e=>({...e,frame:f.frame,elapsed:f.elapsed})))
    }
  }
  function wait(condition,left=neutral,right=neutral,max=180){
    for(let i=0;i<max;i++){
      if(condition())return
      advance(left,right)
    }
    assert.fail('condition not met after '+max+' frames; events: '+events.map(e=>e.type+' '+e.move?.id))
  }
  const saw=(type,side=0)=>events.find(e=>e.type===type && e.side===side)
  function motion(path,button,right=neutral){
    for(let i=0;i<path.length;i++)advance(pad(Number(path[i]),i===path.length-1?button:undefined,p.face),right)
  }
  return {f,p,q,events,advance,wait,motion,saw}
}

test('a punch has distinct startup, active and recovery frames on a whiff',()=>{
  const {f,p,advance,saw}=duel(0,0,560)
  const m=getMove(0,'lp')
  advance(pad(5,'lp'))
  for(let frame=1;frame<m.startup+m.active+m.recovery;frame++){
    assert.equal(p.age,frame)
    assert.equal(f.elapsed,frame)
    const active=frame>=m.startup && frame<m.startup+m.active
    assert.equal(!!hitbox(p),active)
    if(active)assert.equal(p.progress,.5)
    advance()
  }
  assert.equal(p.move,null)
  assert.equal(saw('miss').elapsed,m.startup+m.active)
  assert.ok(!saw('hit'))
})

test('near and far selection uses shared positions and mirrored hurtboxes',()=>{
  for(const gap of [200,201]){
    const {p,q,advance}=duel(0,0,gap)
    advance(pad(5,'hp'),pad(5,'hp',-1))
    assert.equal(p.move.id,gap===200?'nearHp':'hp')
    assert.equal(q.move.id,p.move.id)
    assert.equal(1600-hurtbox(p).left,hurtbox(q).right)
  }
  for(const delta of [0,1]){
    const {q,advance}=duel(0,0,getMove(0,'lp').reach+delta)
    advance(pad(5,'lp'))
    advance(neutral,neutral,9)
    assert.equal(q.hp<HP,!delta)
  }
})

test('a hit holds both animation and physics while the second edge remains live',()=>{
  const {f,p,q,advance,wait}=duel()
  advance(pad(5,'lp'))
  wait(()=>f.stop)
  const hold=f.stop
  const snapshot=[p.age,p.progress,q.x,q.stun,q.hp,f.elapsed]
  advance(pad(5,'hp'))
  advance(neutral,neutral,hold-1)
  assert.equal(f.stop,0)
  assert.deepEqual([p.age,p.progress,q.x,q.stun,q.hp,f.elapsed],snapshot)
  advance()
  assert.equal(p.move.id,'nearHp')
  assert.equal(p.age,1)
  wait(()=>p.combo===2)
  assert.equal(p.comboDamage,38+Math.round(84*.88))
})

test('early, whiffed, blocked and late cancels cannot skip a punishable recovery',()=>{
  for(const timing of ['early','whiff','block','late']){
    const {f,p,advance,wait,motion,saw,events}=duel(0,0,timing==='whiff'?520:160)
    const guard=timing==='block'?back:neutral
    advance(pad(5,'hk'),guard)
    if(timing==='whiff')wait(()=>saw('miss'),neutral,guard)
    if(timing==='block')wait(()=>saw('block'),neutral,guard)
    if(timing==='late'){
      wait(()=>saw('hit'))
      wait(()=>!f.stop&&f.elapsed>p.cancelUntil)
    }
    motion('236','lp',guard)
    advance(neutral,guard,24)
    assert.ok(saw('reject'))
    assert.equal(events.filter(e=>e.type==='start').length,1)
  }
  const {advance,wait,saw}=duel(0,0,278)
  advance(pad(5,'hk'))
  wait(()=>saw('miss'))
  advance(neutral,pad(2,'hk',-1))
  wait(()=>saw('hit',1))
  assert.equal(saw('hit',1).move.id,'chk')
})

test('low, standing and overhead attacks obey guard height and ducking',()=>{
  const testCase=(guard,attack,expected)=>{
    const {f,q,advance,motion,wait,saw}=duel()
    if(attack==='moon')motion('214','hk',guard)
    else advance(pad(attack==='clk'?2:5,attack==='clk'?'lk':attack),guard)
    wait(()=>saw(expected),neutral,guard)
    if(expected==='block'){
      assert.ok(q.block>0 && q.guard<100)
      assert.equal(q.stun,0)
      if(attack==='moon')assert.ok(q.hp<HP)
    }else if(expected==='hit')assert.ok(q.stun>0 && !q.block && q.hp<HP)
    else assert.ok(!f.stop && q.hp===HP)
  }
  testCase(back,'clk','hit')
  testCase(low,'clk','block')
  testCase(low,'moon','hit')
  testCase(back,'moon','block')
  testCase(low,'lp','miss')
  testCase(low,'hp','block')
  testCase(back,'hp','block')
})

test('a guard break creates a punish window, then restores enough guard to escape',()=>{
  const {q,advance,wait,saw}=duel()
  q.guard=10
  advance(pad(5,'hp'),back)
  wait(()=>saw('break'),neutral,back)
  assert.equal(q.guard,0)
  assert.ok(q.stun>26)
  wait(()=>!q.stun)
  assert.ok(q.guard>=60 && q.guard<=100)
})

test('the training stance holds ground, tracks a side switch and releases on neutral',()=>{
  const {f,p,q,advance}=duel()
  f.training=f.stationary=true
  const origin=q.x
  advance(neutral,back,4)
  advance()
  advance(neutral,back,5)
  assert.equal(q.retreat,0)
  assert.equal(q.x,origin)
  assert.equal(q.pose,'guard')
  p.x=origin+190
  advance(neutral,back)
  assert.equal(q.face,1)
  assert.equal(q.dir,4)
  assert.equal(q.pose,'guard')
  advance(neutral,low)
  assert.equal(q.pose,'lowGuard')
  advance()
  assert.equal(q.pose,'idle')
  f.training=false
  advance(neutral,pad(4))
  assert.ok(q.x<origin)
})

test('ground throws punish guard or roll but fail against jumps and break simultaneous grabs',()=>{
  for(const defense of [back,low,pad(5,'roll',-1)]){
    const {q,advance,wait,saw}=duel()
    advance(pad(5,'throw'),defense)
    wait(()=>saw('hit'),neutral,defense.button?neutral:defense)
    assert.ok(q.down && !q.roll && !q.block)
  }
  const {q,advance,wait,saw}=duel()
  advance(pad(5,'throw'),pad(8))
  wait(()=>saw('miss'),neutral,pad(8))
  assert.equal(q.hp,HP)
  const tie=duel()
  tie.advance(pad(5,'throw'),pad(5,'throw',-1))
  tie.wait(()=>tie.saw('clash'))
  assert.equal(tie.p.hp+tie.q.hp,2*HP)
})

test('grounded command throw, counter and anti-air have different outcomes for the same motion',()=>{
  const grab=duel(1,0)
  grab.motion('623','hp',back)
  grab.wait(()=>grab.saw('hit'),neutral,back)
  assert.equal(grab.q.hp,HP-218)
  const counter=duel(4,0)
  counter.motion('62')
  counter.advance(pad(3,'hp'),pad(5,'hp',-1))
  counter.wait(()=>counter.saw('counter'))
  assert.equal(counter.p.hp,HP)
  assert.ok(counter.q.down && counter.q.hp<HP)
  const anti=duel(2,0)
  anti.motion('623','lp',pad(8))
  anti.wait(()=>anti.saw('hit'),neutral,pad(8))
  assert.ok(anti.q.y>0 && anti.q.down)
  const empty=duel(4,0)
  empty.motion('623','hp')
  empty.wait(()=>empty.saw('miss'))
  assert.equal(empty.q.hp,HP)
})

test('a roll evades a strike, crosses the rival and expires into vulnerable frames',()=>{
  const {p,q,advance,wait,saw}=duel()
  advance(pad(6,'roll'),pad(5,'lp',-1))
  wait(()=>saw('miss',1))
  assert.equal(p.hp,HP)
  wait(()=>p.roll===7)
  assert.ok(p.x>q.x)
  advance(neutral,pad(5,'lp',1))
  wait(()=>saw('hit',1))
  assert.equal(p.face,-1)
  assert.equal(q.face,1)
})

test('dash requires a double tap, and a held direction never generates a second tap',()=>{
  const {p,advance}=duel(3,1,540)
  advance(pad(6),neutral,8)
  assert.equal(p.run,false)
  advance()
  const x=p.x
  advance(pad(6))
  assert.ok(p.run && p.x-x>roster[p.kind].speed*2)
  advance(pad(4))
  assert.equal(p.run,false)
  advance()
  advance(pad(4))
  assert.ok(p.retreat)
  advance(pad(4),neutral,26)
  assert.equal(p.retreat,0)
})

test('short tap, jump, and crouch launch give distinct arcs and a legal side switch',()=>{
  const jumps=[]
  for(const mode of ['tap','hold','launch']){
    const {p,q,advance,wait,saw}=duel()
    if(mode==='launch')advance(pad(2))
    advance(pad(9))
    const heights=[]
    while(p.y>0 && heights.length<80){
      heights.push(p.y)
      advance(mode==='tap'?neutral:pad(9))
    }
    assert.ok(saw('land'))
    wait(()=>!p.landing)
    if(mode!=='tap')assert.ok(p.face===-1 && p.x>q.x)
    jumps.push(Math.max(...heights))
  }
  assert.ok(jumps[0]<jumps[1] && jumps[1]<jumps[2])
})

test('each air button has its own frame data and uses only one attack per jump',()=>{
  for(const key of ['lp','lk','hp','hk']){
    const {p,advance,wait,events}=duel(0,0,520)
    advance(pad(8),neutral,3)
    advance(pad(8,key))
    assert.equal(p.move.id,'j'+key)
    advance(pad(8),neutral,17)
    advance(pad(8,'lp'))
    wait(()=>!p.y)
    assert.equal(events.filter(e=>e.type==='start').length,1)
  }
})

test('projectiles expire, clash head-on and a super projectile pierces a single normal one',()=>{
  const tie=duel(2,2,980)
  for(const dir of [2,3,6]){
    const key=dir===6?'lp':undefined
    tie.advance(pad(dir,key),pad(dir,key,-1))
  }
  tie.wait(()=>tie.f.events.some(e=>e.type==='clash'))
  assert.equal(tie.f.shots.length,0)
  assert.equal(tie.p.hp+tie.q.hp,HP*2)

  const pierce=duel(2,2,980)
  pierce.motion('236')
  for(const dir of [2,3,6]){
    const key=dir===6?'hp':undefined
    pierce.advance(pad(dir,key),pad(dir,key,-1))
  }
  pierce.wait(()=>pierce.saw('clash'))
  assert.equal(pierce.f.shots.length,1)
  pierce.wait(()=>pierce.saw('hit'))
  assert.equal(pierce.saw('hit').move.id,'super')
  assert.equal(pierce.p.meter,0)

  const dodge=duel(2,0,440)
  dodge.motion('236','lp')
  dodge.advance(neutral,neutral,7)
  dodge.advance(neutral,pad(5,'roll',-1))
  dodge.wait(()=>dodge.saw('miss'))
  assert.equal(dodge.f.shots.length,0)
  assert.equal(dodge.q.hp,HP)
})

test('a projectile cannot grant cancellation to an unrelated later move',()=>{
  const {f,p,advance,motion,wait,saw}=duel(4,0,780)
  motion('236','hp')
  wait(()=>f.shots[0]?.x>=1000)
  advance(pad(5,'hp'))
  wait(()=>saw('hit'))
  assert.equal(p.move.id,'hp')
  assert.equal(p.contact,'')
  assert.ok(!p.cancelUntil || p.cancelUntil<0)
})

test('meter gates supers, legal normal attacks build meter and training can remove the cost',()=>{
  const {p,motion,advance,wait,saw,f}=duel()
  p.meter=0
  motion('236236','hp')
  assert.ok(saw('reject') && !p.move && !p.meter)
  advance()
  advance(pad(5,'lk'))
  wait(()=>saw('hit'))
  assert.ok(p.meter>0 && p.meter<100)

  const training=duel()
  training.f.training=training.f.infinite=true
  training.p.meter=0
  training.q.hp=1
  training.motion('236236','hp')
  training.wait(()=>training.saw('down'))
  assert.equal(training.p.meter,METER)
  assert.equal(training.q.hp,1)
  assert.equal(training.f.winner,-1)
  training.wait(()=>training.q.hp===HP)
  assert.equal(f.winner,-1)
})

test('wake-up protection expires before the next hit',()=>{
  const {p,q,advance,wait,saw}=duel()
  advance(pad(2,'hk'))
  wait(()=>saw('down'))
  assert.ok(p.combo===1 && q.down && !q.stun)
  wait(()=>q.wake)
  assert.equal(q.y,0)
  advance(pad(5,'lp'))
  advance(neutral,neutral,3)
  assert.equal(p.combo,0)
  wait(()=>!q.wake)
  wait(()=>q.stun)
  assert.equal(p.combo,1)
})

test('simultaneous lethal contacts draw, timeouts use remaining health and final states do not mutate',()=>{
  const {f,p,q,advance}=duel()
  p.hp=q.hp=20
  advance(pad(5,'lp'),pad(5,'lp',-1))
  advance(neutral,neutral,4)
  assert.equal(f.winner,2)
  assert.equal(p.hp+q.hp,0)
  const end=JSON.stringify(f)
  advance(pad(6,'roll'),pad(5,'throw',-1))
  assert.equal(JSON.stringify(f),end)
  const timed=duel()
  timed.q.hp-=10
  timed.advance(neutral,neutral,LIMIT)
  assert.equal(timed.f.winner,0)
})

test('seeded mixed inputs replay exactly and never escape stage, pose, meter or combo limits',()=>{
  function replay(seed){
    const {f,p,q}=duel(3,4)
    f.training=true
    const random=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n)
    const keys=['lp','lk','hp','hk','roll','throw']
    const input=()=>pad(1+random(9),random(5)===0?keys[random(keys.length)]:undefined)
    for(let i=0;i<5200;i++){
      step(f,input(),input())
      for(const actor of [p,q]){
        assert.ok(actor.x>=104 && actor.x<=1496 && actor.y>=0)
        assert.ok(actor.guard>=0 && actor.guard<=100 && actor.meter>=0 && actor.meter<=METER)
        assert.ok(actor.hp>0 && actor.hp<=HP && actor.progress>=0 && actor.progress<=1)
        assert.ok(actor.combo>=0 && actor.combo<=7)
      }
      if(p.y<=24 && q.y<=24 && p.roll<=1 && q.roll<=1)assert.ok(Math.abs(p.x-q.x)>=GAP-1e-5)
    }
    return f
  }
  const a=replay(871),b=replay(871)
  assert.deepEqual(a,b)
  assert.ok(a.frame>a.elapsed)
})

test('rush startup never pushes a defender ahead of the actual contact',()=>{
  const {f,p,q,advance,motion,wait,saw}=duel(3,0)
  const start=q.x
  motion('236236','hp')
  wait(()=>saw('hit'))
  assert.equal(q.x,start)
  assert.equal(q.x-p.x,GAP)
  const initial=q.progress
  advance(neutral,neutral,f.stop+1)
  assert.ok(q.x>start && q.progress>=initial)
})

test('separate jump, ground, special and super inputs form a six-hit string',()=>{
  for(const [kind,kit] of roster.entries()){
    const {p,q,advance,motion,wait,events}=duel(kind,0)
    advance(pad(8),neutral,26)
    advance(pad(8,'hk'))
    wait(()=>p.combo===1)
    assert.ok(p.y>0 && q.stun>0)
    wait(()=>!p.y && p.landing===1)
    for(const [i,button] of ['lp','lk','hp'].entries()){
      advance(pad(5,button))
      wait(()=>p.combo===i+2)
    }
    motion('236','lp')
    wait(()=>p.combo===5)
    motion('236','hp')
    wait(()=>p.combo===6)
    const hits=events.filter(e=>e.type==='hit')
    assert.deepEqual(hits.map(e=>e.move.id),['jhk','lp','lk','nearHp','wave','super'],kit.name)
    assert.equal(p.comboDamage,[395,451,374,356,433,386][kind])
    assert.ok(q.down && p.meter<100)
  }
})

test('four timed links into a non-finishing special force a seventh-hit knockdown',()=>{
  const {p,q,advance,motion,wait,events}=duel(3,0)
  for(let i=0;i<4;i++){
    if(i)wait(()=>p.age===12)
    advance(pad(5,'lp'))
    wait(()=>p.combo===i+1)
  }
  advance(pad(5,'lk'))
  wait(()=>p.combo===5)
  advance(pad(2,'hp'))
  wait(()=>p.combo===6)
  motion('236','lp')
  wait(()=>p.combo===7)
  assert.ok(q.down && !q.stun && !p.move.floor)
  assert.equal(p.comboDamage,196)
  assert.deepEqual(events.filter(e=>e.type==='hit').map(e=>e.elapsed),[3,15,27,39,44,50,57])
  motion('236','hp')
  advance(neutral,neutral,18)
  assert.ok(p.meter>=100 && !events.some(e=>e.move?.id==='super' && e.type==='start'))
})

test('direction edges between ticks preserve both dash and short hop displacement',()=>{
  const dash=duel()
  dash.advance({...pad(6),trail:[pad(6),neutral]})
  assert.ok(dash.p.run)
  const jump=duel()
  const origin=jump.p.x
  jump.advance({...neutral,trail:[pad(9)]})
  assert.ok(jump.p.y>0 && jump.p.x>origin && jump.p.vx>0)
})

test('crossovers progressively restore floor separation without teleporting the defender',()=>{
  for(const mode of ['roll','jump','high']){
    for(const gap of [152,200,256,287,292,340,410,514,532,600]){
      const {p,q,advance}=duel(0,1,gap)
      if(mode==='high')advance(pad(2))
      for(let i=0;i<60;i++){
        const before=q.x
        advance(mode==='roll'?(i===0?pad(6,'roll'):neutral):pad(9))
        assert.ok(Math.abs(q.x-before)<25,mode+' at gap '+gap)
      }
      assert.ok(!p.roll && !p.y && Math.abs(p.x-q.x)>=GAP-1e-5)
    }
  }
})
