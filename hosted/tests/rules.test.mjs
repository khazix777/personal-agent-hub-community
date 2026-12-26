import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { best } from '../src/showdown.mjs'
import { act, observe, practice } from '../src/poker.mjs'
import { decide as baseline } from '../src/opponents.mjs'
import { adjustBridge, alternative } from '../src/contract.mjs'
import { select as decide, proposal } from '../src/policy.mjs'
import {
  bridge,
  bridgeView,
  score,
  controller,
  observe as visible,
  calls,
  cards,
  chooseBid,
  chooseCard,
} from '../src/bridge.mjs'
import { openRooms, command, roomView } from '../src/rooms.mjs'

test('public Python rules and bot decisions agree with Worker', () => {
  const python =
    process.env.HUB_PYTHON ||
    resolve('../.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
  const output = execFileSync(python, ['-m', 'hosted.tests.reference'], {
    cwd: '..',
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  const counts = { rank: 0, score: 0, poker: 0, bridge: 0 }
  for (const line of output.trim().split('\n')) {
    const [kind, g, moves, expected] = JSON.parse(line)
    counts[kind]++
    if (kind === 'rank') assert.deepEqual(best(g), moves)
    if (kind === 'score') assert.equal(score(...g), moves)
    if (kind === 'poker') {
      for (const [seat, action, amount, alt] of moves) {
        const v = observe(g, seat)
        assert(v.seats.every((s, i) => i === seat || !s.cards.length))
        if (seat) {
          const offer = proposal(v, seat, baseline(v, seat))
          assert.deepEqual(offer ? [offer[0], [offer[1][0], offer[1][1] ?? null]] : null, alt)
          const [method, target] = decide(v, seat)
          assert.deepEqual([method, target ?? null], [action, amount])
        }
        act(g, seat, action, amount ?? undefined)
      }
      assert.deepEqual(observe(g, 0), expected)
    }
    if (kind === 'bridge') {
      const state = { game: g }
      for (const [op, value, reference] of moves) {
        const view = bridgeView(state, 0)
        assert(!view.review && !view.hands)
        if (reference) {
          const v = visible(g, controller(g))
          const auction = g.phase === 'auction'
          const legal = auction ? calls(g) : cards(g)
          const base = auction ? chooseBid(v, legal) : chooseCard(v, legal)
          assert.deepEqual(
            [base, alternative(v, legal, base) ?? null, adjustBridge(v, legal, base)],
            reference,
          )
        }
        bridge(state, op, { rev: 0, value })
      }
      assert.deepEqual(bridgeView({ game: g }, 0), expected)
    }
  }
  assert.deepEqual(counts, { rank: 2500, score: 2940, poker: 160, bridge: 64 })
})
test('three room seats, buy-in, bots, reserved leave, wallet settlement', () => {
  for (const key of ['pine', 'lake', 'hill']) {
    const state = openRooms()
    command(state, key, { action: 'buy_in' })
    for (let n = 0; n < 250 && state[key].member === 'waiting'; n++) {
      state[key].due = 0
      command(state, key, { action: 'tick' })
    }
    assert.equal(state[key].member, 'active')
    assert.deepEqual(roomView(state, key, 1, true).hand.seats[0].cards, [])
    command(state, key, { action: 'leave' })
    for (let n = 0; n < 250 && state[key].member === 'leaving'; n++) {
      state[key].due = 0
      command(state, key, { action: state[key].hand.actor === 0 ? 'fold' : 'tick' })
    }
    assert.equal(state[key].member, 'away')
    assert.equal(state.chips, 4500 + state[key].hand.seats[0].stack)
  }
})
test('CPU sample, isolated five-seat decisions in Node, excludes DB and network', (t) => {
  const samples = []
  for (let i = 0; i < 500; i++) {
    const state = {}
    let action = 'create'
    while (!state.hand?.done) {
      const start = process.cpuUsage()
      practice(state, { action })
      JSON.stringify(state)
      const cpu = process.cpuUsage(start)
      samples.push(cpu.user + cpu.system)
      if (!state.hand.done) action = observe(state.hand, 0).actions.check ? 'check' : 'call'
    }
    assert.equal(
      state.hand.seats.reduce((n, s) => n + s.stack, 0),
      2500,
    )
  }
  samples.sort((a, b) => a - b)
  t.diagnostic(
    'microseconds n=' +
      samples.length +
      ' p95=' +
      samples[Math.floor(samples.length * 0.95)] +
      ' p99=' +
      samples[Math.floor(samples.length * 0.99)] +
      ' max=' +
      samples.at(-1),
  )
})
