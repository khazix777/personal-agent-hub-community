import { fields, check, bytes, now, sql } from './common.mjs'
const model = '@cf/google/gemma-4-26b-a4b-it'
const unavailable = '免费 AI 暂不可用或额度已用尽，已停止调用。'
export async function ask(env, { uid, hash }, body) {
  fields(body, ['question'])
  const q = body.question
  check(
    typeof q === 'string' && q.trim() && bytes(q).length <= 900,
    422,
    '问题须为 1–900 个 UTF-8 字节。',
  )
  check(env.AI && env.FREE_AI === 'enabled', 503, unavailable)
  const db = env.DB,
    time = now(),
    day = time - (time % 86400),
    id = crypto.randomUUID()
  // Reserve before inference in one SQLite statement. Failures also consume the daily slot.
  const [, slot] = await db.batch([
    sql(db, 'DELETE FROM inference WHERE started<?', day - 86400),
    sql(
      db,
      `INSERT INTO inference SELECT ?,?,?,1
      WHERE EXISTS(SELECT 1 FROM sessions WHERE uid=? AND hash=? AND expires>unixepoch())
      AND (SELECT count(*) FROM inference WHERE started>=?)<100
      AND (SELECT count(*) FROM inference WHERE uid=? AND started>=?)<10
      AND NOT EXISTS(SELECT 1 FROM inference WHERE uid=? AND (started>? OR active=1))
      AND (SELECT count(*) FROM inference WHERE active=1)<2`,
      id,
      uid,
      time,
      uid,
      hash,
      day,
      uid,
      day,
      uid,
      time - 20,
    ),
  ])
  check(
    slot.meta.changes === 1,
    429,
    '免费额度已达上限或请求过于频繁。每次间隔 20 秒，每人每天 10 次，全站 100 次，UTC 零点重置。',
  )
  let text
  try {
    const answer = await env.AI.run(model, {
      messages: [
        {
          role: 'system',
          content: '请用简洁的中文回答用户的问题。不具备联网、访问账户或操作应用的能力。',
        },
        { role: 'user', content: q },
      ],
      max_completion_tokens: 512,
      stream: false,
    })
    text = answer?.choices?.[0]?.message?.content ?? answer?.response
  } catch {
    // Never send upstream exceptions, prompts or provider responses to logs.
  } finally {
    await sql(db, 'UPDATE inference SET active=0 WHERE id=?', id).run()
  }
  check(typeof text === 'string' && text.trim(), 503, unavailable)
  return Response.json({ answer: text.slice(0, 4000) })
}
