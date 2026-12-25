export class Fault extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
export function check(ok, status = 422, message = '操作或输入无效') {
  if (!ok) throw new Fault(status, message)
}
export function fields(obj, keys) {
  check(
    obj &&
      typeof obj === 'object' &&
      !Array.isArray(obj) &&
      Object.keys(obj).every((key) => keys.includes(key)),
  )
}
export const sql = (db, query, ...args) => db.prepare(query).bind(...args)
export const now = () => Math.floor(Date.now() / 1000)
export const bytes = (value) => new TextEncoder().encode(value)
export const encode = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
export const random = () => encode(crypto.getRandomValues(new Uint8Array(32)))
export const digest = async (value) =>
  encode(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(value))))
export const uuid = (value) =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
export function shuffle(deck) {
  const pool = crypto.getRandomValues(new Uint32Array(deck.length))
  for (let i = deck.length - 1; i > 0; i--) {
    const limit = 2 ** 32 - (2 ** 32 % (i + 1))
    let n = pool[i]
    while (n >= limit) n = crypto.getRandomValues(new Uint32Array(1))[0]
    const j = n % (i + 1)
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return deck
}

export async function limit(db, scope, id, max, window) {
  const end = (Math.floor(now() / window) + 1) * window
  const bucket = await digest([scope, id, end].join('|'))
  const hit = await sql(
    db,
    `INSERT INTO attempts VALUES(?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET n=n+1 WHERE n<? RETURNING n`,
    bucket,
    end,
    max,
  ).first()
  check(hit, 429, '请求频繁，请稍后再试。')
}
