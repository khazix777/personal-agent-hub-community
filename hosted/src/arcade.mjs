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
const schemas = {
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

function matches(schema, profile) {
  return (
    profile &&
    typeof profile === 'object' &&
    !Array.isArray(profile) &&
    Object.keys(profile).every((key) => Object.hasOwn(schema, key)) &&
    Object.entries(schema).every(([key, validate]) => validate(profile[key]))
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
  if (game === 'spark' && base.strategy === undefined && previous?.strategy !== undefined) {
    base.strategy = previous.strategy
  }
  if (game !== 'dew') {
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
