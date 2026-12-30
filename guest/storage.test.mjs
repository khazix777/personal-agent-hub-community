import skiCases from '../frontend/tests/frostline/score-cases.json' with { type: 'json' }
import * as frostline from '../frontend/src/modules/frostline/profile.ts'
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as spark from '../frontend/src/modules/spark/camp.ts'
import * as aero from '../frontend/src/modules/aero/hangar.ts'
import * as dew from '../frontend/src/modules/dew/progress.ts'

// Resolve Vue against the existing frontend install, just like the guest build.
const dir = mkdtempSync(fileURLToPath(new URL('../frontend/.guest-test-', import.meta.url)))
let openSave
try {
  const file = join(dir, 'storage.mts')
  copyFileSync(new URL('./ui/storage.ts', import.meta.url), file)
  ;({ openSave } = await import(pathToFileURL(file).href))
} finally {
  rmSync(dir, { recursive: true })
}

const games = {
  spark: [spark.freshProfile, spark.parseProfile],
  aero: [aero.freshProfile, aero.parseProfile],
  dew: [dew.fresh, dew.parse],
}
function memory() {
  const entries = new Map()
  return {
    entries,
    getItem(key) { return entries.get(key) ?? null },
    setItem(key, value) { entries.set(key, value) }
  }
}
const open = (storage, game) => openSave(storage, game, ...games[game])

for (const game of Object.keys(games)) {
  test(game + ': durable progress and settings are local and only written on change', () => {
    const storage = memory()
    const { initial, save } = open(storage, game)
    assert.equal(storage.entries.size, 0)
    if (game === 'spark') spark.settle(initial, 0, true, 30, 260)
    if (game === 'aero') aero.settle(initial, 0, 25, 900)
    if (game === 'dew') dew.reward(initial, 0, 3)
    save(initial)
    initial.sound = false
    save(initial)
    assert.deepEqual([...storage.entries.keys()], ['hub-guest:' + game])
    assert.equal(JSON.parse(storage.getItem('hub-guest:' + game)).revision, 2)
    assert.deepEqual(open(storage, game).initial, initial)
    assert.deepEqual(open(memory(), game).initial, games[game][0]())
  })

  test(game + ': corrupt, malformed or future saves cannot be silently rewritten', () => {
    const storage = memory()
    const key = 'hub-guest:' + game
    const profile = games[game][0]()
    const valid = { game, profile, revision: 1, version: 1 }
    for (const bad of ['{', 'null', '[]', 'x'.repeat(9000), ...[
      { game: 'other' }, { revision: -1 }, { revision: 1.5 }, { version: 2 }, { unknown: 1 },
      { profile: null }, { profile: [] }, { profile: { ...profile, sound: 0 } },
      { profile: { ...profile, sound: undefined } }, { profile: { ...profile, future: 1 } }
    ].map(value => JSON.stringify({ ...valid, ...value }))]) {
      storage.setItem(key, bad)
      assert.throws(() => open(storage, game), { name: 'Error' })
      assert.equal(storage.getItem(key), bad)
    }
  })
}

test('campaign and seed constraints are checked both before and after serialization', () => {
  for (const [game, changes] of Object.entries({
    spark: [{ coins: -1 }, { cleared: 9 }, { forge: [1] }, { skin: 3 }],
    aero: [{ gun: 0 }, { best: [0, 5, 0, 0, 0, 0, 0] }, { frame: 1 }],
    dew: [{ stars: [1] }, { stars: Array(26).fill(4) }, { rank: 6 }, { amber: -1 },
      { cleared: 26 }, { deck: [1, 1] }, { deck: [15] }, { deck: ['1'] }]
  })) {
    for (const change of changes) {
      const storage = memory()
      const { initial, save } = open(storage, game)
      const profile = { ...initial, ...change }
      assert.throws(() => save(profile))
      assert.equal(storage.entries.size, 0)
      storage.setItem('hub-guest:' + game, JSON.stringify({ game, profile, revision: 1, version: 1 }))
      assert.throws(() => open(storage, game))
    }
  }
})

test('stale tab cannot replace a newer, changed or removed snapshot', () => {
  const storage = memory()
  const a = open(storage, 'dew'), b = open(storage, 'dew')
  a.initial.sound = false
  a.save(a.initial)
  assert.throws(() => b.save(b.initial))
  assert.equal(open(storage, 'dew').initial.sound, false)
  const c = open(storage, 'dew')
  storage.entries.clear()
  assert.throws(() => c.save(c.initial))
  assert.equal(storage.entries.size, 0)
})

test('denied reads and quota errors do not pretend to persist a save', () => {
  const storage = memory()
  const denied = () => { throw new Error('disabled') }
  assert.throws(() => open({ ...storage, getItem: denied }, 'spark'), /disabled/)
  const player = open(storage, 'spark')
  const write = storage.setItem
  storage.setItem = denied
  assert.throws(() => player.save(player.initial), /disabled/)
  storage.setItem = write
  player.save(player.initial)
  assert.equal(JSON.parse(storage.getItem('hub-guest:spark')).revision, 1)
})

test('frostline keeps guest challenge scores local, exact and revision-safe', () => {
  const storage = memory()
  const read = () => openSave(storage, 'frostline', frostline.fresh, frostline.parse)
  const legacy = { ...frostline.fresh(), scores: skiCases.valid.slice(0, 6) }
  read().save(legacy)
  const tab = read()
  assert.deepEqual(tab.initial, legacy)
  const extended = { ...legacy, scores: skiCases.valid }
  read().save(extended)
  assert.throws(() => tab.save(legacy))
  for (const scores of [
    ...Array.from({ length: 35 }, (_, i) => Array(i + 7).fill(0)), Array(43).fill(0),
    ...skiCases.invalidCells.map(([i, n]) => skiCases.valid.with(i, n)),
  ]) assert.throws(() => read().save({ ...legacy, scores }))
  assert.deepEqual(read().initial, extended)
  assert.deepEqual(JSON.parse(storage.getItem('hub-guest:frostline')), {
    version: 1, game: 'frostline', revision: 2, profile: extended,
  })
})
