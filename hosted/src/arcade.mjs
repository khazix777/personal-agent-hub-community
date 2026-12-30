import { limitStatement } from './auth.mjs'
import { check, fields, sql } from './common.mjs'

// Accept only durable, single-player progress. Unknown fields may belong to a
// newer save format and must not be discarded on write.
const flag = (value) => typeof value === 'boolean'
const integer =
  (max, min = 0) =>
  (value) =>
    Number.isSafeInteger(value) && value >= min && value <= max
const list = (length, validate) => (value) =>
  Array.isArray(value) && value.length === length && value.every(validate)
const part = integer(5, 1)
const strategy = integer(3)
const sparkScore = integer(9_999_999)
const aeroScore = integer(99_999_999)
const settings = { high: flag, sound: flag }
const option = integer(2)
const counter = integer(9_999_999_999)
const victories = integer(999_999)
// Each block covers three mountains on standard, then challenge difficulty.
// The six classic scores stay unexpanded until a challenge is completed.
function frostlineScores(scores) {
  if (!Array.isArray(scores) || (scores.length !== 6 && scores.length !== 42)) return false
  return scores.every((n, i) => {
    if (!sparkScore(n)) return false
    if (i < 12) return true
    if (i < 18) return n <= 999
    if (i < 24 || i >= 36) return n <= 3
    if (i < 30) return n <= (i % 3 === 0 ? 12 : 15)
    return n === 0 || (n >= 1000 && n <= 999_999)
  })
}

const schemas = {
  frostline: {
    ...settings, hard: flag, calm: flag, xp: sparkScore,
    gear: list(3, integer(3)), medals: list(3, integer(7)), scores: frostlineScores,
    times: list(6, (board) => Array.isArray(board) && board.length <= 5 &&
      board.every((ms, i) => integer(999_999, 1000)(ms) && (!i || ms >= board[i - 1]))),
  },
  ebbwatch: {
    version: (v) => v === 1, reduced: flag, medals: list(6, option),
    gear: list(3, option), talents: list(3, integer(15)), chapter: integer(5, -1),
    orders: (orders) => Array.isArray(orders) && orders.length <= 144 && orders.every((order) => {
      if (!integer(29_999)(order)) return false
      const kind = Math.floor(order % 10_000 / 1000), target = order % 1000
      return (kind === 1 && target < 72) || ((kind === 2 || kind === 3) && target < 10) ||
        (kind === 4 && target === 0)
    }),
  },
  prism: {
    kind: option, partner: option, squad: flag, core: option, gear: integer(5, -1),
    ranks: list(6, integer(3)), shards: list(3, integer(999)), dust: integer(9_999),
    cleared: list(2, integer(999)), wins: victories, losses: victories, streak: victories,
    best: victories, sound: flag, reduced: flag,
  },
  tidebound: {
    coins: counter, best: counter, distance: counter, runs: counter, total: counter,
    turns: counter, collected: counter, skin: option, owned: (n) => [1, 3, 5, 7].includes(n),
    levels: list(3, integer(3)), sound: flag, reduced: flag, quality: option,
    target: (n) => n === 60 || n === 120,
  },
  spark: {
    ...settings,
    coins: sparkScore,
    cleared: integer(4),
    skin: integer(3),
    starter: integer(3),
    forge: list(5, integer(5)),
    best: list(4, sparkScore),
    mode: integer(2),
    strategy: (value) => value === undefined || strategy(value),
    auto: flag,
  },
  aero: {
    ...settings,
    credits: aeroScore,
    best: list(3, aeroScore),
    frame: integer(1),
    cannon: integer(1),
    hull: part,
    gun: part,
    wing: part,
    rocket: part,
    hard: flag,
  },
  dew: {
    amber: integer(999_999),
    rank: integer(5),
    cleared: integer(25),
    stars: list(26, integer(3)),
    deck: (value) => Array.isArray(value) && value.length <= 6 && value.every(integer(15)),
    sound: flag,
  },
}
const campaigns = {
  spark: { ...schemas.spark, cleared: integer(8), best: list(8, sparkScore) },
  aero: { ...schemas.aero, best: list(7, aeroScore) },
}
const extensions = {
  spark: {
    game: (value) => value === 'spark',
    version: (value) => value === 1,
    best: list(4, sparkScore),
    cleared: integer(4),
  },
  aero: {
    game: (value) => value === 'aero',
    version: (value) => value === 1,
    best: list(4, aeroScore),
  },
}

// Apply the same cross-field constraints on load and write. Ebbwatch's
// bounded order log is replayed by the client before resuming a battle.
function consistent(schema, p) {
  if (schema === schemas.tidebound) return p.distance <= p.total && !!(p.owned & (1 << p.skin))
  if (schema === schemas.prism) return p.kind !== p.partner && (p.gear === -1 || p.ranks[p.gear] > 0)
  if (schema !== schemas.ebbwatch) return true
  const cleared = p.medals.filter(Boolean).length
  const points = Math.min(3, Math.floor((p.medals.reduce((a, b) => a + b) + 1) / 2))
  return p.chapter <= cleared && !p.medals.slice(cleared).some(Boolean) &&
    (p.chapter !== -1 || !p.orders.length) && p.talents.every((mask) =>
      !((mask >> 2) & ~mask) && [1, 2, 4, 8].filter((bit) => mask & bit).length <= points)
}

function matches(schema, profile) {
  return (
    profile &&
    typeof profile === 'object' &&
    !Array.isArray(profile) &&
    Object.keys(profile).every((key) => Object.hasOwn(schema, key)) &&
    Object.entries(schema).every(([key, validate]) => validate(profile[key])) &&
    consistent(schema, profile)
  )
}

// Keep the original state readable by earlier Workers. Arcade rows never use
// request receipts. Their result column holds only the four extra scores and
// (for Spark) the number of extra clears. Old updates leave it intact.
const incompatible = '存档格式不兼容，原数据已保留。'
function stored(raw, schema) {
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    // Treat invalid JSON just like an unrecognised version.
  }
  check(typeof raw === 'string' && schema && matches(schema, value), 409, incompatible)
  return value
}

function load(game, row) {
  check(
    integer(Number.MAX_SAFE_INTEGER)(row.version) && row.request === null && row.digest === null,
    409,
    incompatible,
  )
  const profile = stored(row.state, schemas[game])
  if (row.result !== null) {
    const extra = stored(row.result, extensions[game])
    profile.best.push(...extra.best)
    if (game === 'spark' && extra.cleared) profile.cleared = 4 + extra.cleared
  }
  return profile
}

function split(game, incoming, previous, result) {
  const base = { ...incoming }
  if (game === 'frostline' && base.scores.length === 6 && previous?.scores.length === 42) {
    base.scores = base.scores.concat(previous.scores.slice(6))
  }
  if (game === 'spark' && base.strategy === undefined && previous?.strategy !== undefined) {
    base.strategy = previous.strategy
  }
  if (Object.hasOwn(extensions, game)) {
    const count = game === 'spark' ? 4 : 3
    if (base.best.length > count) {
      const extra = { game, version: 1, best: base.best.slice(count) }
      base.best = base.best.slice(0, count)
      if (game === 'spark') {
        extra.cleared = Math.max(0, base.cleared - count)
        base.cleared = Math.min(count, base.cleared)
      }
      result = JSON.stringify(extra)
    } else if (result !== null) {
      // A short client may have truncated the previous campaign on load.
      base.best = base.best.map((score, i) => Math.max(score, previous.best[i]))
      if (game === 'spark') {
        // Above four clears the old parser resets the count to zero, which
        // also drops the selected unlockable skin on an unrelated save.
        if (
          previous.cleared > count &&
          previous.skin > 1 &&
          base.cleared < count &&
          base.skin === 0
        ) {
          base.skin = previous.skin
        }
        base.cleared = Math.max(base.cleared, Math.min(count, previous.cleared))
      }
    }
  }
  return [JSON.stringify(base), result]
}

const conflict = '存档已更新，请刷新后核对。'
const active =
  'EXISTS (SELECT 1 FROM sessions WHERE hash=? AND uid=? AND tag=? AND expires>unixepoch())'

export async function arcade(db, user, game, body) {
  const { uid, hash, tag } = user
  if (body) {
    fields(body, ['profile', 'revision'])
    check(integer(Number.MAX_SAFE_INTEGER - 1)(body.revision))
    check(
      matches(schemas[game], body.profile) ||
        (campaigns[game] && matches(campaigns[game], body.profile)),
    )
  }

  const exists = user.version !== null
  const revision = exists ? user.version : 0
  const profile = exists ? load(game, user) : null
  if (!body) return Response.json({ revision, profile })

  const [state, extra] = split(game, body.profile, profile, user.result)
  // Both paths recheck the session at commit time. A first save is insert-only
  // and an update must match the exact revision we just validated.
  const write = exists
    ? sql(
        db,
        `UPDATE saves SET state=?, result=?, version=version+1
        WHERE uid=? AND app=? AND version=? AND state=? AND result IS ?
          AND request IS NULL AND digest IS NULL AND changes()=1 AND ${active}`,
        state,
        extra,
        uid,
        game,
        revision,
        user.state,
        user.result,
        hash,
        uid,
        tag,
      )
    : sql(
        db,
        `INSERT INTO saves(uid,app,state,result,version)
        SELECT ?,?,?,?,1 WHERE changes()=1 AND ${active} ON CONFLICT(uid,app) DO NOTHING`,
        uid,
        game,
        state,
        extra,
        hash,
        uid,
        tag,
      )
  // Like chat sends, only commit if the immediately preceding statement
  // consumed one write. A stale version still consumes its share of the limit.
  const budget = await limitStatement(db, 'write', uid, 120, 60)
  const current = body.revision === revision
  const [quota, result] = await db.batch(current ? [budget, write] : [budget])
  check(quota.results.length, 429, '请求频繁，请稍后再试。')
  check(current && result.meta.changes === 1, 409, conflict)
  return Response.json({ revision: revision + 1 })
}
