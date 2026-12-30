import test from 'node:test'
import assert from 'node:assert/strict'
import {Run} from '../../src/modules/frostline/run.ts'
import {routes, Trail} from '../../src/modules/frostline/trail.ts'

import {createPilot} from './pilot.mjs'

function descend(trail, hard, aggressive) {
  const run = new Run(trail, hard, [0,0,0])
  const pilot = createPilot(trail, aggressive)
  let input
  for (let tick=0; tick<160*120 && run.status==='race'; tick++) {
    // Ten decisions per second. Consume taps once and hold the other inputs.
    if (tick%12===0) input = pilot(run)
    run.step(1/120, input)
    input.action = false
    input.spin = undefined
  }
  return run
}

for (const [id, route] of routes.entries()) for (const mode of ['style','hunt']) {
  for (const hard of [false,true]) for (const aggressive of [false,true]) {
    const name = [route.code, mode, hard?'hard':'standard', aggressive?'pro line':'safer line'].join(' ')
    test(name+' completes a stock descent without collisions', () => {
      const trail = new Trail(id,mode)
      const run = descend(trail,hard,aggressive)
      const {points, best, pro, gems, sets} = run.tricks
      assert.equal(run.status, 'finish', 'stopped at '+run.s.toFixed(1)+' m')
      assert.equal(run.s, route.length)
      assert.equal(run.hits, 0)
      assert.ok(run.gates >= .8*trail.gates)
      if (aggressive) {
        assert.ok(pro >= 1 && run.flips >= 1)
        assert.equal(run.stars, 3)
      } else {
        assert.equal(pro, 0)
        assert.equal(run.flips, 0)
      }
      if (mode==='hunt') {
        assert.ok(run.remaining > 0)
        assert.equal(gems, trail.features.filter(f=>f.kind==='thread').length)
        assert.equal(sets*3, gems)
        assert.ok(gems >= 9 && sets >= 1)
        assert.equal(run.stars, 3)
      } else {
        assert.ok(run.gap > 0)
        assert.ok(points >= 1200)
        if (aggressive) assert.ok(points >= 4800 && best >= 4)
        else assert.ok(run.stars >= 1 && run.stars <= 2)
      }
    })
  }
}
