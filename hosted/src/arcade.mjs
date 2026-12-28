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
const settings = { high: flag, sound: flag }
const schemas = {
  spark: {
    ...settings,
    coins: integer(9_999_999),
    cleared: integer(4),
    skin: integer(3),
    starter: integer(3),
    forge: list(5, integer(5)),
    best: list(4, integer(9_999_999)),
    mode: integer(2),
    strategy: (value) => value === undefined || strategy(value),
    auto: flag,
  },
  aero: {
    ...settings,
    credits: integer(99_999_999),
    best: list(3, integer(99_999_999)),
    frame: integer(1),
    cannon: integer(1),
    hull: part,
    gun: part,
    wing: part,
    rocket: part,
    hard: flag,
  },
}

function valid(game, profile) {
  const schema = schemas[game]
  return (
    profile &&
    typeof profile === 'object' &&
    !Array.isArray(profile) &&
    Object.keys(profile).every((key) => Object.hasOwn(schema, key)) &&
    Object.entries(schema).every(([key, validate]) => validate(profile[key]))
  )
}

const conflict = '存档已更新，请刷新后核对。'
const active =
  'EXISTS (SELECT 1 FROM sessions WHERE hash=? AND uid=? AND tag=? AND expires>unixepoch())'

export async function arcade(db, user, game, body) {
  const { uid, hash, tag } = user
  if (body) {
    fields(body, ['profile', 'revision'])
    check(integer(Number.MAX_SAFE_INTEGER - 1)(body.revision) && valid(game, body.profile))
  }

  const exists = user.version !== null
  const revision = exists ? user.version : 0
  const profile = exists ? JSON.parse(user.state) : null
  if (exists) {
    check(
      integer(Number.MAX_SAFE_INTEGER)(revision) && valid(game, profile),
      409,
      '存档格式不兼容，原数据已保留。',
    )
  }
  if (!body) return Response.json({ revision, profile })

  // Preserve the choice made in another client that supports this setting.
  if (game === 'spark' && body.profile.strategy === undefined && profile?.strategy !== undefined) {
    body.profile.strategy = profile.strategy
  }
  const state = JSON.stringify(body.profile)
  // Both paths recheck the session at commit time. A first save is insert-only
  // and an update must match the exact revision we just validated.
  const write = exists
    ? sql(
        db,
        `UPDATE saves SET state=?, version=version+1
        WHERE uid=? AND app=? AND version=? AND changes()=1 AND ${active}`,
        state,
        uid,
        game,
        revision,
        hash,
        uid,
        tag,
      )
    : sql(
        db,
        `INSERT INTO saves(uid,app,state,version)
        SELECT ?,?,?,1 WHERE changes()=1 AND ${active} ON CONFLICT(uid,app) DO NOTHING`,
        uid,
        game,
        state,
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
