import test from 'node:test'
import assert from 'node:assert/strict'
import {controls} from '../../src/modules/frostline/inputs.ts'
import {neutral, Run} from '../../src/modules/frostline/run.ts'
import {Trail} from '../../src/modules/frostline/trail.ts'

function key(input, code, type, options = {}) {
  input.key({type, code, preventDefault() {}, ...options})
}

function pointer(pointerId, clientX = 0, type = 'pointerdown') {
  return {pointerId, clientX, type, button: 0, currentTarget: {setPointerCapture() {}}}
}

function pressSpace(input) {
  key(input, 'Space', 'keydown')
  key(input, 'Space', 'keyup')
}

function tap(input, id) {
  input.down(pointer(id), 'action')
  input.up(pointer(id, 0, 'pointerup'))
}

test('a modifier pressed after a movement key cannot strand the held command', () => {
  const input = controls()
  for (const modifier of ['ctrlKey', 'altKey', 'metaKey']) {
    for (const code of ['KeyD', 'ArrowLeft', 'KeyW', 'ArrowDown']) {
      key(input, code, 'keydown')
      assert.notDeepEqual(input.value, neutral())
      key(input, code, 'keyup', {[modifier]: true})
      assert.deepEqual(input.value, neutral(), code + ' released with ' + modifier)
      key(input, code, 'keydown', {[modifier]: true})
      assert.deepEqual(input.value, neutral(), 'modified shortcut must not start a move')
    }
  }
})

test('only the first canvas pointer owns drag origin, movement and release', () => {
  const input = controls()
  input.down(pointer(1, 100))
  input.move(pointer(1, 136, 'pointermove'))
  const turn = input.value.steer
  assert.ok(turn > 0 && turn < 1)
  input.down(pointer(2, 500))
  assert.equal(input.value.steer, turn)
  input.move(pointer(2, 410, 'pointermove'))
  assert.equal(input.value.steer, turn)
  input.move(pointer(1, 136, 'pointermove'))
  assert.equal(input.value.steer, turn)
  input.up(pointer(2, 410, 'pointercancel'))
  assert.equal(input.value.steer, turn)
  input.up(pointer(1, 136, 'lostpointercapture'))
  assert.deepEqual(input.value, neutral())
  input.down(pointer(3, 100))
  input.move(pointer(3, 64, 'pointermove'))
  assert.equal(input.value.steer, -turn)
})

test('cancelling one touch leaves the other buttons and keyboard intact', () => {
  const input = controls()
  input.down(pointer(1), 'left')
  input.down(pointer(2), 'tuck')
  input.down(pointer(3), 'brake')
  key(input, 'ArrowUp', 'keydown')
  assert.deepEqual(input.value, {steer: -1, tuck: true, brake: true, action: false})
  input.up(pointer(1, 0, 'pointercancel'))
  input.up(pointer(1, 0, 'lostpointercapture'))
  assert.equal(input.value.steer, 0)
  assert.equal(input.value.brake, true)
  input.up(pointer(2, 0, 'pointerup'))
  assert.equal(input.value.tuck, true)
  input.up(pointer(3, 0, 'lostpointercapture'))
  key(input, 'ArrowUp', 'keyup')
  assert.deepEqual(input.value, neutral())
})

test('pause reset clears a live drag, held keys, buttons and all pending actions', () => {
  const input = controls()
  input.down(pointer(1, 100))
  input.move(pointer(1, 80, 'pointermove'))
  input.down(pointer(2), 'tuck')
  key(input, 'KeyS', 'keydown')
  pressSpace(input)
  tap(input, 3)
  input.reset()
  assert.deepEqual(input.value, neutral())
  input.consume()
  input.move(pointer(1, 10, 'pointermove'))
  assert.deepEqual(input.value, neutral())
  input.down(pointer(4, 400))
  input.move(pointer(4, 430, 'pointermove'))
  assert.ok(input.value.steer > 0)
})

test('holding Space through keyboard repeat creates only one jump', () => {
  const input = controls()
  key(input, 'Space', 'keydown')
  key(input, 'Space', 'keydown', {repeat: true})
  key(input, 'Space', 'keyup')
  assert.equal(input.value.action, true)
  input.consume()
  assert.equal(input.value.action, false)
})

for (const [label, press] of [['Space presses', pressSpace], ['touch taps', tap]]) {
  test('two ' + label + ' before a physics tick jump and land one flip', () => {
    const input = controls()
    const run = new Run(new Trail(0), false, [0, 0, 0])
    press(input, 1)
    assert.equal(input.value.action, true)
    press(input, 2)
    for (let tick = 0; tick < 180; tick++) {
      run.step(1 / 120, input.value)
      input.consume()
      if (tick === 0) {
        assert.equal(run.air, true)
        assert.equal(input.value.action, true, 'second input must survive takeoff')
      } else {
        assert.equal(input.value.action, false)
        if (tick === 1) assert.equal(run.rotating, true)
      }
    }
    assert.equal(run.air, false)
    assert.equal(run.hits, 0)
    assert.equal(run.flips, 1)
    assert.ok(run.score > 0)
  })
}

test('unweighting precedes the turn, high-speed ice slides longer and braking recovers grip', () => {
  function reverse(id,speed,brake=false) {
    const r=new Run(new Trail(id), true, [0,0,0])
    r.yaw=0
    r.speed=speed
    const tick=(steer,brake)=>r.step(1/120,{...neutral(),steer,brake})
    for(let i=0;i<34;i++) tick(1,false)
    const entry=r.yaw
    let centre=0, heading=0
    for(let i=1;i<=50;i++) {
      tick(-1,brake)
      if(!centre && r.lean<=0) centre=i
      if(!heading && r.yaw<=0) heading=i
    }
    assert.equal(r.hits,0)
    assert.ok(centre>1 && centre<=6 && heading>centre && heading<=30)
    return {entry,heading,speed:r.speed}
  }
  const snow=reverse(0,20), slow=reverse(1,12), fast=reverse(1,29), brake=reverse(1,29,true)
  assert.ok(fast.entry<slow.entry && slow.entry<snow.entry)
  assert.ok(fast.heading>slow.heading && slow.heading>snow.heading)
  assert.ok(brake.heading<fast.heading && brake.speed<fast.speed)
})
