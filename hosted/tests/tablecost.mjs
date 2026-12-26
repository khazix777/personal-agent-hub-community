// Standalone Linux benchmark. Run after the hosted build, never against a live endpoint.
// Measures scheduled CPU on the local workerd main thread including Miniflare's
// D1 emulator and HTTP plumbing. This is NOT the production CPU billing metric.
import assert from 'node:assert/strict'
import { readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { makeDir, origin, start, stage } from './runtime.mjs'
import { digest, random } from '../src/common.mjs'
import { deal, observe, chooseOpponent } from '../src/poker.mjs'
import { nextPoll } from '../ui/cadence.ts'
import { decide } from '../src/opponents.mjs'

// HTTP budget model. Fixed seating, every human has a visible tab, cyclic turns,
// no network time, no folds and no manual sync, duplicates or separate deal requests.
function model(people, think, current) {
  const seats = Array.from({ length: Math.max(4, people) }, (_, i) => ({
    state: 'player',
    dealt: true,
    folded: false,
    stack: 500,
    ai: +(people === 2 && [1, 2].includes(i)),
  }))
  const clients = seats.flatMap((s, me) => (s.ai ? [] : [{ me, host: !me }]))
  let now = 0,
    version = 1,
    turn = 0,
    since = 0,
    GET = 0,
    POST = 0,
    stale = 0,
    lag = [],
    deadline = 45000
  function apply(c) {
    if (c.version !== version) {
      c.repeats = 0
      c.version = version
      c.actor = turn
      c.due = deadline
      c.playAt = now + think
      if (c.me === turn) lag.push(now - since)
    } else c.repeats++
    const old = seats[turn].ai
      ? Math.max(150, deadline - now + 30 + (c.host ? 0 : 450 + c.me * 90))
      : Math.min(c.me === turn ? 7000 : 2800, Math.max(100, deadline - now + 40))
    c.next =
      now +
      (current ? nextPoll({ ...c, seats, hand: { actor: turn } }, now, c.repeats, false) : old)
    if (c.actor === c.me) c.next = Math.min(c.next, c.playAt)
  }
  clients.forEach(apply)
  while (true) {
    clients.sort((a, b) => a.next - b.next)
    const c = clients[0]
    if ((now = c.next) >= 3600000) break
    const act = c.me === c.actor && now === c.playAt
    const tick = now >= c.due && (!current || c.host)
    if (act || tick) {
      POST++
      if (c.version === version) {
        version++
        turn = (turn + 1) % seats.length
        since = now
        deadline = now + (seats[turn].ai ? 1500 : 45000)
      } else stale++
    } else GET++
    apply(c)
  }
  lag.sort((a, b) => a - b)
  console.log({
    people,
    think,
    current,
    GET,
    POST,
    stale,
    total: GET + POST,
    moves: version - 1,
    arrivalP95: lag[Math.floor(lag.length * 0.95)],
  })
}
for (const people of [2, 4, 8])
  for (const think of [3000, 8000, 15000])
    for (const current of [false, true]) model(people, think, current)
if (process.argv.includes('--estimate')) process.exit(0)

assert.equal(origin, 'http://localhost:8793')
stage()
const dir = makeDir()
const { db, stop } = await start(dir)
const run = (query, ...args) =>
  db
    .prepare(query)
    .bind(...args)
    .run()
const counts = { check: 0, call: 0, raise: 0, fold: 0, learnedChanges: 0 }
const samples = {}
let seed = 90903
function mix(deck) {
  for (let i = deck.length - 1; i; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const j = seed % (i + 1)
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return deck
}
function verifyAI(game, style) {
  const h = game.hand,
    i = h.actor
  const decideAs = (hand, policy = chooseOpponent) => {
    const v = observe(hand, i)
    Object.assign(v.seats[i], { profile: style, mood: hand.seats[i].mood })
    return policy(v, i, game.memory[i])
  }
  const expected = decideAs(h)
  const changed = structuredClone(h)
  changed.deck.reverse()
  changed.seats.forEach((s, j) => {
    if (j !== i) s.cards = s.cards.map(() => changed.deck.pop())
  })
  assert.deepEqual(decideAs(changed), expected)
  if (expected.join() !== decideAs(h, decide).join()) counts.learnedChanges++
  counts[expected[0]]++
  return { check: '过牌', call: '跟注', fold: '弃牌', raise: '加至 ' + expected[1] }[
    expected[0]
  ]
}
try {
  const pid = execFileSync('pgrep', ['-P', String(process.pid), '-x', 'workerd'])
    .toString()
    .trim()
  assert.match(pid, /^\d+$/)
  const cpu = () => Number(readFileSync('/proc/' + pid + '/schedstat', 'utf8').split(' ')[0])
  const pool = []
  for (let i = 0; i < 64; i++) {
    const id = crypto.randomUUID(),
      raw = random(),
      tag = random(),
      invite = random(),
      name = '测试员' + i
    await run('INSERT INTO invitations VALUES(?,unixepoch()+600)', invite)
    await run('INSERT INTO users VALUES(?,?,?, ?,0,?)', id, name, random(), random(), invite)
    await run('INSERT INTO sessions VALUES(?,?,?,unixepoch()+3600)', await digest(raw), id, tag)
    pool.push({
      id,
      name,
      headers: { 'X-Hub-Session': tag, Origin: origin, Cookie: '__Host-hub=' + raw },
    })
  }
  let group
  async function request(who, kind, action, known) {
    const headers = { ...who.headers }
    if (known) headers['X-Hub-Table'] = known
    if (action)
      Object.assign(headers, {
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      })
    const init = {
      headers,
      method: action ? 'POST' : 'GET',
      body: action ? JSON.stringify({ ...action, time: Date.now() }) : undefined,
    }
    const begin = cpu()
    const res = await fetch(origin + '/api/table', init)
    const bytes = await res.arrayBuffer()
    const ms = (cpu() - begin) / 1e6
    const data = JSON.parse(new TextDecoder().decode(bytes))
    assert.equal(res.status, 200, data.detail)
    if (kind) {
      for (const key of [group, kind]) (samples[key] ??= []).push({ ms, len: bytes.byteLength })
    }
    return data
  }
  for (const [n, humans] of [
    [4, 2],
    [5, 2],
    [6, 2],
    [7, 2],
    [8, 2],
    [6, 4],
    [8, 6],
    [8, 8],
  ]) {
    const accounts = pool.splice(0, 8)
    group = n + ' seats ' + humans + ' people'
    const room = crypto.randomUUID()
    const bank = Array(n).fill(500)
    const seats = bank.map((_, i) =>
      i < humans ? { uid: accounts[i].id, name: accounts[i].name } : { ai: 1 + (i % 4) },
    )
    await run(
      'INSERT INTO friend_tables VALUES(?,1,?,unixepoch(),unixepoch()+3600,?,?,?,?,?)',
      room,
      accounts[0].id,
      JSON.stringify(seats),
      '{}',
      accounts[0].id,
      crypto.randomUUID(),
      random(),
    )
    for (let i = 1; i < humans; i++)
      await run('INSERT INTO table_members VALUES(?,?,?)', accounts[i].id, room, i)
    let j = 0,
      version = 1
    while (j < 160) {
      const game = {
        bank,
        memory: bank.map(() => 0),
        last: [],
        hand: deal(bank, undefined, [], mix),
        due: Date.now() + 45000,
        dealt: seats.map((s) => s.uid ?? null),
      }
      await run('UPDATE friend_tables SET game=? WHERE id=?', JSON.stringify(game), room)
      while (j < 160) {
        // Only synthetic setup is accelerated. Measure a single actual public HTTP operation.
        if (j % 50 === 0) await run('DELETE FROM attempts')
        const g = JSON.parse(
          (await db.prepare('SELECT game FROM friend_tables WHERE id=?').bind(room).first())
            .game,
        )
        const h = g.hand
        if (h.done) break
        const i = h.actor,
          ai = seats[i].ai
        const player = accounts[ai ? 0 : i]
        const expected = ai ? verifyAI(g, ai) : null
        if (ai)
          await run("UPDATE friend_tables SET game=json_set(game,'$.due',1) WHERE id=?", room)
        const action = ai ? 'tick' : observe(h, i).actions.check ? 'check' : 'call'
        const v = await request(player, ai ? 'ai' : 'human', { action, room, version })
        assert.equal(v.version, ++version)
        if (ai) assert.equal(v.seats[i].last, expected)
        if (v.phase === 'play')
          for (const s of v.seats) if (s.seat !== v.me) assert.deepEqual(s.cards, [])
        assert.equal(v.hand.pot + v.seats.reduce((a, s) => a + s.stack, 0), 500 * n)
        if (j % 4 === 0) {
          const other = accounts[(v.me + 1) % humans]
          const full = await request(other, 'read')
          assert.equal(full.version, version)
          const check = await request(other, 'poll', null, room + '.' + version)
          assert.equal(check.version, version)
        }
        j++
      }
    }
    console.log(group, j)
    await run('DELETE FROM friend_tables WHERE id=?', room)
  }
  for (const [k, xs] of Object.entries(samples)) {
    xs.sort((a, b) => a.ms - b.ms)
    console.log(
      k,
      xs.length,
      'CPU ms p50/p95/p99/max',
      ...[0.5, 0.95, 0.99, 1].map((q) => xs[Math.ceil(q * xs.length) - 1].ms.toFixed(3)),
      'mean bytes',
      Math.round(xs.reduce((a, v) => a + v.len, 0) / xs.length),
    )
  }
  console.log('AI verified', counts)
} finally {
  await stop()
  rmSync(dir, { recursive: true, force: true })
}
