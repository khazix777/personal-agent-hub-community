import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Controls, Reader, octant} from '../../../src/modules/prism/wind/input.ts'

function pad(n,face=1,button) {
  const i=Number(n)-1
  return {x:(i%3-1)*face,y:1-Math.floor(i/3),button}
}
function motion(reader,sequence,face=1,button='lp') {
  let result
  for(let i=0;i<sequence.length;i++){
    const attack = i===sequence.length-1 ? button : undefined
    result=reader.read(pad(sequence[i],face,attack),face)
  }
  return result.motion
}

test('all nine directions and both sides of every motion are relative to the fighter',()=>{
  for(const face of [1,-1]){
    for(let i=1;i<=9;i++)assert.equal(new Reader().read(pad(i,face),face).dir,i)
    for(const [path,want] of [
      ['236','236'],['214','214'],['623','623'],['6323','623'],['6236','236'],
      ['236236','236236'],['2363236','236236'],['2553365','236'],['66236','236'],
    ])assert.equal(motion(new Reader(),path,face),want)
  }
})

test('wrong diagonals, delayed attacks and turnarounds cannot invent a special',()=>{
  for(const path of ['26','24','62','2369','636','2126','2364','2354']){
    assert.equal(motion(new Reader(),path),undefined)
  }
  const reader=new Reader()
  for(const n of '23')reader.read(pad(n),1)
  assert.equal(reader.read(pad(4,1,'hp'),-1).motion,undefined)
  // Walking forwards through a crossover does not begin a dragon input
  // on the very next side switch without a new directional edge.
  reader.reset()
  reader.read(pad(4),1)
  reader.read(pad(4),-1)
  assert.equal(motion(reader,'23',-1),undefined)
  assert.equal(motion(new Reader(),'2'.repeat(16)+'36'),'236')
  assert.equal(motion(new Reader(),'2'.repeat(17)+'36'),undefined)
  assert.equal(motion(new Reader(),'2'.repeat(25)+'36236'),'236236')
  assert.equal(motion(new Reader(),'2'.repeat(26)+'36236'),'236')
})

test('a spent quarter circle may feed one super, never a button mash or a second special',()=>{
  for(const key of ['lp','lk','hp','hk']){
    const reader=new Reader()
    assert.equal(motion(reader,'236',1,key),'236')
    assert.equal(motion(reader,'6'),undefined)
    assert.equal(motion(reader,'56'),undefined)
    const combo=new Reader()
    assert.equal(motion(combo,'236',1,key),'236')
    assert.equal(motion(combo,'55236',1,'hp'),'236236')
    assert.equal(motion(combo,'6'),undefined)
    assert.equal(motion(combo,'236'),'236')
  }
  for (const key of ['roll','throw']) {
    const r=new Reader()
    assert.equal(motion(r,'236',1,key),undefined)
    assert.equal(motion(r,'6'),undefined)
  }
})

test('key presses are edges; quick crouch attacks keep their direction through release',()=>{
  const controls=new Controls()
  controls.press('KeyS','down')
  controls.press('KeyJ','lp')
  controls.press('KeyJ','lp')
  controls.release('KeyJ')
  controls.release('KeyS')
  assert.deepEqual(controls.read(),{x:0,y:1,button:'lp'})
  assert.deepEqual(controls.read(),{x:0,y:0})
  controls.press('KeyK','lk')
  controls.press('KeyU','hp')
  assert.equal(controls.read().button,'lk')
  assert.equal(controls.read().button,'hp')
  assert.equal(controls.read().button,undefined)
  controls.press(2,'roll')
  controls.clear()
  assert.deepEqual(controls.read(),{x:0,y:0})
  assert.equal(controls.down('lk'),false)
})

test('opposite directions neutralize while independent keyboard and touch sources survive release',()=>{
  const controls=new Controls()
  controls.press('ArrowLeft','left')
  controls.press('KeyA','left')
  controls.point(7,1,1)
  const crouch=controls.read()
  assert.equal(crouch.y,1)
  assert.equal(crouch.x,0)
  controls.release('KeyA')
  assert.equal(controls.down('left'),false)
  controls.release(7)
  assert.equal(controls.read().x,-1)
  controls.release('ArrowLeft')
  assert.equal(controls.read().x,0)
  controls.press(1,'right')
  controls.release(1)
  assert.equal(controls.read().x,1)
  assert.equal(controls.read().x,0)
})

test('subframe keyboard or joystick diagonals reach the reader before a second finger taps',()=>{
  for (const source of ['keyboard','touch']) {
    const controls=new Controls()
    const reader=new Reader()
    if(source==='keyboard'){
      controls.press('KeyS','down')
      controls.press('KeyD','right')
      controls.release('KeyS')
    } else {
      for (const [px,py] of [[0,1],[.5,.5],[1,0]]) {
        const {x,y}=octant(px,py)
        controls.point(1,x,y)
      }
    }
    controls.press(2,'hp')
    controls.release(2)
    controls.release(source==='keyboard'?'KeyD':1)
    const input=controls.read()
    assert.equal(input.button,'hp')
    assert.equal(reader.read(input,1).motion,'236')
    assert.deepEqual(reader.history.map(entry=>entry.dir),[2,3,6])
    assert.deepEqual(controls.read(),{x:0,y:0})
    for (let i=0;i<40;i++)reader.read(pad(4+i%2),1)
    assert.equal(reader.history.length,16)
    reader.reset()
    assert.deepEqual(reader.history,[])
    assert.equal(motion(reader,'6'),undefined)
  }
  assert.deepEqual(octant(.07,-.05),{x:0,y:0})
  assert.deepEqual(octant(-.9,.37),{x:-1,y:0})
  assert.deepEqual(octant(-.9,.4),{x:-1,y:1})
})

test('remapping swaps conflicting keys, preserves arrows and never writes malformed preferences',t=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,'localStorage',prior)
    else delete globalThis.localStorage
  })
  const saved=new Map()
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value),
  }})
  const controls=new Controls()
  assert.equal(controls.bind('left','KeyJ'),true)
  assert.equal(controls.action('KeyA'),'lp')
  assert.equal(controls.action('ArrowLeft'),'left')
  assert.equal(controls.action('KeyJ'),'left')
  assert.equal(controls.binding('left'),'J')
  for (const code of ['Escape','KeyP','ArrowUp','Enter','MetaLeft','F3','Numpad6','ControlLeft']){
    assert.equal(controls.bind('hp',code),false)
  }
  assert.equal(saved.size,1)
  assert.equal(new Controls().action('KeyJ'),'left')
  const [k,v]=[...saved][0]
  saved.set(k,JSON.stringify({...JSON.parse(v),lp:'KeyJ'}))
  assert.equal(new Controls().action('KeyJ'),'lp')
  saved.set(k,'{')
  assert.equal(new Controls().action('KeyJ'),'lp')
  controls.restore()
  assert.equal(controls.binding('left'),'A')
  assert.equal(controls.binding('lp'),'J')
  globalThis.localStorage.setItem=()=>{throw Error('blocked')}
  assert.equal(controls.bind('hp','Digit2'),true)
  assert.equal(controls.binding('hp'),'2')
  assert.equal(controls.persistent,false)
})

test('subframe release before the attack preserves taps, even across queued edges',()=>{
  for(const face of [1,-1]){
    const c=new Controls(),r=new Reader()
    c.press(1,'hp')
    c.point(2,0,1)
    c.release(2)
    c.press(3,'lk')
    assert.equal(c.read().button,'hp')
    assert.deepEqual(c.read(),{x:0,y:1,button:'lk'})
    for(const n of '236'){
      const {x,y}=pad(n,face)
      c.point(4,x,y)
    }
    c.release(4)
    c.press(5,'lp')
    assert.equal(r.read(c.read(),face).motion,'236')
    assert.deepEqual(c.read(),{x:0,y:0})
    c.press(6,'left')
    c.press(7,'right')
    c.press(8,'throw')
    assert.equal(c.read().x,0)
    assert.equal(c.action('constructor'),undefined)
    assert.equal(c.bind('unknown','KeyA'),false)
  }
})

function keys(path,{face=1,strict=false,button='lp',batch=false,touch=false}={}){
  const c=new Controls(),r=new Reader()
  c.strict=strict
  let result
  for(let i=0;i<path.length;i++){
    const {x,y}=pad(path[i],face)
    const dirs=[['KeyA','left',x<0],['KeyD','right',x>0],['KeyS','down',y>0]]
    if(touch)c.point(1,x,y)
    else {
      for(const [code,,held] of dirs)if(!held)c.release(code)
      for(const [code,action,held] of dirs)if(held)c.press(code,action)
    }
    const end=i===path.length-1
    if(end)c.press(touch===true?2:button==='lp'?'KeyJ':'KeyK',button)
    if(end||!batch)result=r.read(c.read(),face)
  }
  return result.motion
}

test('keyboard shortcuts require real keyboard directions and the matching button, with mirrored priorities',()=>{
  for(const face of [1,-1])for(const batch of [false,true]){
    for(const [path,want] of [['26','236'],['23','236'],['24','214'],['21','214'],['626','623'],
      ['2626','236236'],['26236','236236'],['23626','236236']]){
      const button=want==='214'?'lk':'lp'
      const opts={face,batch,button}
      assert.equal(keys(path,opts),want,path)
      for(const mode of [{strict:true},{touch:true},{touch:'mixed'}]){
        assert.equal(keys(path,{...opts,...mode}),motion(new Reader(),path,face,button),path)
      }
    }
    for(const path of ['236','214','623','6236','6323','236236','2363236']){
      const button=path==='214'?'lk':'lp'
      assert.equal(keys(path,{button,face,batch}),motion(new Reader(),path,face,button))
    }
    for(const path of ['6','2','4','3','62','24','21'])assert.equal(keys(path,{face,batch}),undefined)
    assert.equal(keys('26',{face,batch,button:'lk'}),undefined)
  }
})

test('keyboard grace windows expire, while walking into a quarter never forces a dragon',()=>{
  assert.equal(keys('2'.repeat(25)+'6'),'236')
  assert.equal(keys('2'.repeat(26)+'6'),undefined)
  assert.equal(keys('2'.repeat(39)+'626'),'236236')
  assert.notEqual(keys('2'.repeat(40)+'626'),'236236')
  assert.equal(keys('6'.repeat(8)+'26'),'623')
  assert.equal(keys('6'.repeat(9)+'26'),'236')
  assert.equal(keys('2'.repeat(24)+'36'),'236')
  assert.equal(keys('2'.repeat(24)+'36',{strict:true}),undefined)
  assert.equal(keys('2'.repeat(60)+'36'),undefined)
})

test('a normal, a crossover or a touch direction cannot supply a shortcut prefix',()=>{
  for(const mode of ['normal','crossing','touch']){
    const c=new Controls(),r=new Reader()
    const down=mode==='touch'?1:'ArrowDown'
    c.press(down,'down')
    if(mode==='normal')c.press('KeyJ','lp')
    r.read(c.read(),1)
    c.release(down)
    c.release('KeyJ')
    const flip=mode==='crossing'
    c.press(flip?'ArrowLeft':'ArrowRight',flip?'left':'right')
    c.press('KeyU','hp')
    assert.equal(r.read(c.read(),flip?-1:1).motion,undefined)
  }
})
