import test from 'node:test'
import assert from 'node:assert/strict'
import { deal, act, actWithoutGift, observe } from '../src/poker.mjs'
import { decide } from '../src/opponents.mjs'
import { select, proposal } from '../src/policy.mjs'
import * as bridge from '../src/bridge.mjs'
import { adjustBridge } from '../src/contract.mjs'
import { rng, mixer } from './training.mjs'

test('only the sole offsuit 27 main winner gets transfers, capped after settlement', () => {
  function finish(action, second = '7♦') {
    const h = deal([500, 500, 60, 0, 500], undefined, [], (deck) => {
      for (const [slot, card] of [
        [49, '2♣'],
        [45, second],
      ]) {
        const j = deck.indexOf(card)
        ;[deck[j], deck[slot]] = [deck[slot], deck[j]]
      }
      return deck
    })
    assert.deepEqual(h.seats[4].cards, ['2♣', second])
    action(h, 4, 'raise', 30)
    while (!h.done) action(h, h.actor, 'fold')
    return h
  }
  const live = finish(act),
    off = finish(actWithoutGift)
  assert.deepEqual(live.pots, off.pots)
  assert.equal(off.seats[4].stack, 515)
  assert.equal(live.seats[4].stack, 741)
  assert.deepEqual(live.gift, {
    winner: 4,
    rate: 88,
    total: 226,
    payments: [
      { seat: 0, amount: 88 },
      { seat: 1, amount: 88 },
      { seat: 2, amount: 50 },
    ],
  })
  assert(!off.gift && !finish(act, '7♣').gift && !finish(act, '8♦').gift)
})

function timings(t, samples) {
  samples.sort((a, b) => a - b)
  t.diagnostic(
    'decision CPU in Node (µs) n=' +
      samples.length +
      ' p95=' +
      samples[Math.floor(samples.length * 0.95)] +
      ' p99=' +
      samples[Math.floor(samples.length * 0.99)] +
      ' max=' +
      samples.at(-1),
  )
}

test('P1.1 uses only its observation, respects legal moves, and safely falls back', (t) => {
  const shuffle = mixer(rng(128581)),
    changed = new Set(),
    samples = []
  for (let n = 0; n < 160; n++) {
    const h = deal(
      Array(5 + (n % 4)).fill(500),
      { button: n % 5, number: n, seats: [] },
      [],
      shuffle,
    )
    while (!h.done) {
      const i = h.actor,
        v = observe(h, i)
      if (!i) {
        act(h, i, v.actions.check ? 'check' : 'call')
        continue
      }
      const base = decide(v, i)
      const now = process.cpuUsage()
      const d = select(v, i)
      const elapsed = process.cpuUsage(now)
      samples.push(elapsed.user + elapsed.system)
      const copy = structuredClone(h)
      for (const [j, s] of copy.seats.entries())
        if (i !== j) {
          s.mood = 3 - s.mood
          s.privateNote = 'changed'
          ;[s.cards[0], copy.deck[0]] = [copy.deck[0], s.cards[0]]
        }
      copy.deck.reverse()
      const other = observe(copy, i)
      assert.deepEqual(v, other)
      assert.deepEqual(select(other, i), d)
      assert.deepEqual(select(v, i, 0, null), base)
      assert.deepEqual(select(v, i, 0, { version: 'P1.1', enabled: true }), base)
      assert.deepEqual(select({ ...v, events: [] }, i), decide({ ...v, events: [] }, i))
      if (d[0] !== base[0]) {
        const [key, choice] = proposal(v, i, base)
        changed.add(key.split('-')[0])
        assert.deepEqual(d, choice)
        assert(v.board.length)
      }
      act(h, i, ...d)
    }
    assert.equal(
      h.seats.reduce((s, p) => s + p.stack, 0),
      h.seats.length * 500,
    )
  }
  assert.deepEqual(changed, new Set(['release', 'probe']))
  timings(t, samples)
})

test('B1 cannot see hidden hands or unrevealed dummy; only club defenders change legal plays', (t) => {
  const shuffle = mixer(rng(18273)),
    samples = [],
    changed = new Set()
  for (let n = 0; n < 60; n++) {
    const g = bridge.deal(n + 1, 'club', n % 4, shuffle)
    while (g.phase !== 'done') {
      const seat = bridge.controller(g),
        v = bridge.observe(g, seat)
      const auction = g.phase === 'auction'
      const legal = auction ? bridge.calls(g) : bridge.cards(g)
      const fn = auction ? bridge.chooseBid : bridge.chooseCard
      const base = fn(v, legal)
      const start = process.cpuUsage()
      const d = adjustBridge(v, legal, base)
      const elapsed = process.cpuUsage(start)
      samples.push(elapsed.user + elapsed.system)
      const copy = structuredClone(g)
      copy.hands.forEach((hand, i) => {
        if (i !== seat && i !== v.dummy) copy.hands[i] = hand.map(() => '?')
      })
      if (!g.tricks.length && !g.current.length) assert.equal(v.dummy, null)
      const other = bridge.observe(copy, seat)
      assert.deepEqual(v, other)
      assert.deepEqual(auction ? bridge.calls(copy) : bridge.cards(copy), legal)
      assert.equal(adjustBridge(other, legal, fn(other, legal)), d)
      assert.equal(adjustBridge(v, legal, base, null), base)
      assert.equal(adjustBridge(v, legal, base, { version: 'B1', enabled: { defend: true } }), base)
      assert.equal(adjustBridge({ ...v, level: 'casual' }, legal, base), base)
      assert(legal.includes(d))
      if (d !== base) {
        assert(!auction && g.turn % 2 !== g.contract.declarer % 2)
        changed.add(seat)
      }
      if (auction) bridge.call(g, d)
      else bridge.play(g, d)
    }
  }
  assert.equal(changed.size, 4)
  timings(t, samples)
})
