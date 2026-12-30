import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Vector3 } from 'three'
import { createRunner } from '../../src/modules/tidebound/figures.ts'

// Test the actual skin, including weighted hair and sash tips. The platform is
// y = 0. An actor lifted by the jump parabola has even more room below it.
const stride = 2 / 3.65
const actions = [['jump', .9], ['turn', .6], ['stumble', .56], ['caught', .68], ['slide', .86]]

function rig(light) {
  const actor = createRunner(0, light)
  const mesh = actor.root.children[0]
  const { bones } = mesh.skeleton
  const [body, head, ribbonL, ribbonR, footL, footR, foreL, foreR] =
    ['body', 'head', 'ribbon-1', 'ribbon1', 'boot-1', 'boot1', 'fore-1', 'fore1'].map(name => {
      const bone = mesh.skeleton.getBoneByName(name)
      assert.ok(bone, name)
      return bone
    })
  const skinIndex = mesh.geometry.getAttribute('skinIndex')
  const point = new Vector3(), local = new Vector3()
  const inSpine = new Matrix4(), inHead = new Matrix4()

  function inspect(action, u, t, direction = 0) {
    actor.pose(t, action, u, direction)
    actor.root.updateMatrixWorld(true)
    const id = [action, u.toFixed(3), t.toFixed(3), direction].join(' / ')
    inSpine.copy(body.matrixWorld).invert()
    inHead.copy(head.matrixWorld).invert()
    let floor = Infinity, crown = -Infinity, left = Infinity, right = Infinity
    for (let i = 0; i < skinIndex.count; ++i) {
      mesh.getVertexPosition(i, point)
      const bone = bones[skinIndex.getX(i)]
      floor = Math.min(floor, point.y)
      crown = Math.max(crown, point.y)
      if (bone === footL) left = Math.min(left, point.y)
      if (bone === footR) right = Math.min(right, point.y)
      const cloth = bone === ribbonL || bone === ribbonR
      if (bone !== foreL && bone !== foreR && !cloth) continue
      // Inscribed solids leave space for fitted cuffs and the scarf knot.
      const { x, y, z } = local.copy(point).applyMatrix4(inSpine)
      const torso = (x / .15)**2 + ((y - .296) / .202)**4 + ((z + .01) / .112)**2
      const neck = y > .488 && y < .625 && (x / .054)**2 + (z / .052)**2 < 1
      const disc = z > .106 && z < .177 && x * x + (y - .304)**2 < .164**2
      local.copy(point).applyMatrix4(inHead)
      const skull = (local.x / .096)**2 + ((local.y - .18) / .108)**2 + ((local.z + .012) / .096)**2
      if (torso < 1 || neck || disc || skull < 1) {
        assert.fail(`${id} vertex ${i} inside ${neck ? 'neck' : disc ? 'disc' : skull < 1 ? 'head' : 'body'}`)
      }
    }
    assert.ok(floor >= -.001, `${id} floor ${floor}`)
    assert.ok(Math.max(left, right) < Infinity && crown < Infinity, id)
    for (const b of [body, head]) {
      const up = point.set(0, 1, 0).transformDirection(b.matrixWorld)
      assert.ok(up.y > 0, `${id} upside down`)
    }
    return { id, floor, crown, left, right }
  }

  function snapshot(t, action, u, dir) {
    actor.pose(t, action, u, dir)
    return bones.map(b => ({ p: b.position.clone(), q: b.quaternion.clone() }))
  }
  return { inspect, snapshot, foreL, foreR }
}

const { inspect, snapshot, foreL, foreR } = rig(false)
test('idle has two supporting feet and running alternates stance and flight', () => {
  let supportL = 0, supportR = 0, flight = 0
  for (let i = 0; i < 80; i++) {
    const idle = inspect('idle', 0, i / 8)
    assert.ok(Math.max(idle.left, idle.right) < .005, idle.id)
    const frame = inspect('run', 0, stride * i / 80)
    const { left, right } = frame
    if (left < .005 && right > .08) supportL++
    if (right < .005 && left > .08) supportR++
    if (Math.min(left, right) > .025) flight++
    assert.ok(Math.min(left, right) < .17, frame.id)
  }
  assert.ok(supportL >= 16 && supportR >= 16 && flight >= 8)
})

test('all successful slide phases clear the 1.22 m gate with the boots on the bridge', () => {
  for (const d of [-1, 0, 1]) for (let i = 5; i <= 96; ++i) {
    for (const phase of [0, .25, .5, .75]) {
      const frame = inspect('slide', i / 100, phase * stride + (i / 100) * .86, d)
      assert.ok(frame.crown < 1.22, `${frame.id} height ${frame.crown}`)
      assert.ok(Math.min(frame.left, frame.right) < .007, frame.id)
    }
  }
})

test('jump, bank, stumble, slide transitions and capture respect floor and body clearance', () => {
  for (const [action, length] of actions) {
    for (const d of [-1, 1]) for (let i = 0; i <= 32; ++i) {
      const u = i / 32
      for (const phase of [0, .25, .5, .75]) {
        const frame = inspect(action, u, phase * stride + u * length, d)
        if (action === 'caught' && u === 1) {
          assert.ok(frame.crown < 1.55 && Math.min(frame.left, frame.right) < .007, frame.id)
        }
      }
    }
  }
})

test('motion events meet the run cycle and no joint flips in one simulation step', () => {
  for (const [action, seconds] of actions) {
    const ticks = Math.ceil(120 * seconds)
    for (let phase = 0; phase < 8; ++phase) {
      const start = stride * phase / 8
      const dir = action === 'turn' ? (phase % 2 ? -1 : 1) : 0
      let last = snapshot(start, 'run', 0, 0)
      for (let i = 0; i <= ticks; i++) {
        // Animate over the gameplay clock range, including a boosted 20.7 m/s run.
        const speed = phase % 2 ? 8 : 20.7
        const rate = action === 'caught' ? .72 : .72 + .035 * speed
        const t = start + rate * seconds * i / ticks
        const current = snapshot(t, action, i / ticks, dir)
        const seam = i === 0 || (i === ticks && action !== 'caught')
        const base = seam ? snapshot(t, 'run', 0, 0) : last
        for (let j = 0; j < current.length; j++) {
          const angle = current[j].q.angleTo(base[j].q)
          const distance = current[j].p.distanceTo(base[j].p)
          assert.ok(angle < (seam ? 1e-5 : .8) && distance < (seam ? 1e-5 : .25),
            `${action} step ${i} joint ${j} moved ${distance} m / ${angle} rad`)
        }
        last = current
      }
    }
  }
})

test('arms counter the leg drive and reach up at takeoff before opening for landing', () => {
  const wrist = elbow => new Vector3(0, -.30, 0).applyMatrix4(elbow.matrixWorld)
  inspect('run', 0, 0)
  assert.ok(wrist(foreR).z < -.35 && wrist(foreL).z > .2)
  inspect('run', 0, stride / 2)
  assert.ok(wrist(foreL).z < -.35 && wrist(foreR).z > .2)
  inspect('jump', .22, .22 * .9)
  const push = wrist(foreR)
  inspect('jump', .78, .78 * .9)
  const land = wrist(foreR)
  assert.ok(push.y > 1.4 && push.y > land.y + .3 && push.x < land.x)
})

test('the low detail model keeps the same contacts and slide envelope', () => {
  const low = rig(true)
  for (let i = 0; i < 24; ++i) {
    const t = stride * i / 24
    const rest = low.inspect('idle', 0, t)
    assert.ok(Math.max(rest.left, rest.right) < .005)
    low.inspect('run', 0, t)
    for (const [action] of actions) {
      for (const u of [.05, .25, .5, .8, .96]) {
        const frame = low.inspect(action, u, t, i % 2 ? -1 : 1)
        if (action === 'slide') {
          assert.ok(frame.crown < 1.22 && Math.min(frame.left, frame.right) < .007, frame.id)
        }
      }
    }
  }
})

// The judge accepts an arc height of .56 m. A low rail's upper trim reaches
// .35 + .282 + .083/2, so testing the arc alone misses late toe clipping.
test('the skinned runner clears the upper trim at both limiting vault instants', () => {
  const edge = (1 - Math.sqrt(1 - 4 * .56 / 6)) / 2
  for (const light of [false, true]) {
    const model = rig(light)
    for (const dir of [-1, 0, 1]) for (let i = 0; i < 16; i++) {
      for (const u of [edge, edge + .012, .5, 1 - edge - .012, 1 - edge]) {
        const { floor, id } = model.inspect('jump', u, stride * i / 16, dir)
        const clearance = 6 * u * (1 - u) + floor - (.35 + .282 + .083 / 2)
        assert.ok(clearance > 0, id + ' vault clearance ' + clearance)
      }
    }
  }
})
