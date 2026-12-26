import { bytes, check, fields, now, sql, uuid } from './common.mjs'
import { limit } from './auth.mjs'
import { catalog } from './models.mjs'

const unavailable =
  '无法取得回答。请在供应商处核对密钥、模型权限与额度。请求可能已计费，未自动重试。'
const limited = '个人 API 请求重复、过于频繁或已达到上限。请稍后再试。'

// The existing attempts table also holds short-lived reservations. Other buckets are
// base64url digests and never contain a colon. n is the signed UTC start time:
// positive while in flight, negative when done. No key, key hash, question or reply.
async function reserve(db, { uid, hash }, id) {
  await limit(db, 'write', uid, 120, 60)
  await limit(db, 'personal-attempt', uid, 6, 60)
  await limit(db, 'personal-attempt-site', 'all', 600, 86400)
  const prefix = 'p:' + uid + ':'
  const bucket = prefix + id
  const [, claim] = await db.batch([
    db.prepare("DELETE FROM attempts WHERE expires<=unixepoch() AND bucket GLOB 'p:*'"),
    sql(
      db,
      `INSERT OR IGNORE INTO attempts(bucket,n,expires)
       SELECT ?,unixepoch(),(unixepoch()/86400+1)*86400+600
       WHERE EXISTS (SELECT 1 FROM sessions WHERE uid=? AND hash=? AND expires>unixepoch())
       AND EXISTS (
         SELECT count(*) FROM attempts WHERE bucket GLOB 'p:*'
         HAVING count(*) FILTER (WHERE abs(n)>=unixepoch()/86400*86400)<200
         AND count(*) FILTER (WHERE n>unixepoch()-60)<2
         AND count(*) FILTER (WHERE abs(n)>unixepoch()-10)<5
         AND count(*) FILTER (WHERE bucket GLOB ? AND abs(n)>=unixepoch()/86400*86400)<20
         AND count(*) FILTER (WHERE bucket GLOB ? AND (abs(n)>unixepoch()-10 OR n>unixepoch()-60))=0
       )`,
      bucket,
      uid,
      hash,
      prefix + '*',
      prefix + '*',
    ),
  ])
  check(claim.meta.changes === 1, 429, limited)
  return bucket
}

function destination(provider, model, key, text, maximum) {
  if (provider === 'google') {
    return {
      url: 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent',
      headers: { 'x-goog-api-key': key },
      body: {
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: {
          maxOutputTokens: maximum,
          thinkingConfig: { thinkingLevel: 'MINIMAL' },
        },
      },
    }
  }
  const gpt = provider === 'gpt'
  return {
    url: gpt
      ? 'https://api.openai.com/v1/chat/completions'
      : 'https://api.deepseek.com/chat/completions',
    headers: { Authorization: 'Bearer ' + key },
    body: {
      model,
      messages: [{ role: 'user', content: text }],
      stream: false,
      ...(gpt
        ? { store: false, reasoning_effort: 'none', max_completion_tokens: maximum }
        : { thinking: { type: 'disabled' }, max_tokens: maximum }),
    },
  }
}

async function readReply(response, provider) {
  const max = 65536
  if (
    response.status !== 200 ||
    response.redirected ||
    response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
      'application/json' ||
    Number(response.headers.get('content-length')) > max
  ) {
    await response.body?.cancel()
    return
  }
  const reader = response.body.getReader()
  const buffer = new Uint8Array(max)
  let length = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (length + value.length > max) {
      await reader.cancel()
      return
    }
    buffer.set(value, length)
    length += value.length
  }
  const data = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)),
  )
  if (data.error) return
  if (provider === 'google') {
    const parts = data.candidates?.[0]?.content?.parts
    if (!Array.isArray(parts)) return
    return parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('')
  }
  return data.choices?.[0]?.message?.content
}

const resemblesKey = /(?:sk-[\w-]{16,}|AIza[\w-]{20,}|AQ\.[\w.-]{20,})/i
export async function personal(request, db, user, body) {
  fields(body, ['provider', 'model', 'key', 'question', 'mode', 'consent', 'qualified', 'sentAt'])
  const { provider, model, key, question, mode, consent, sentAt } = body
  const id = request.headers.get('Idempotency-Key')
  check(
    uuid(id) && Number.isSafeInteger(sentAt) && Math.abs(sentAt - now()) <= 300,
    422,
    '请求已过期或无效，请核对设备时间。',
  )
  check(body.qualified === true, 422, '请确认所在地和账号符合供应商条款。')
  check(consent === true && catalog.find((p) => p.id === provider)?.models.includes(model))
  check(
    typeof key === 'string' &&
      /^[A-Za-z0-9._~-]{20,512}$/.test(key) &&
      (provider === 'google' ? !key.startsWith('sk-') : key.startsWith('sk-')) &&
      !key.startsWith('sk-admin-') &&
      !(provider === 'ds' && /^sk-(proj|svcacct)-/.test(key)),
    422,
    '请核对供应商及密钥格式。',
  )
  check(
    typeof question === 'string' &&
      (mode === 'test'
        ? question === ''
        : mode === 'ask' &&
          question.trim() &&
          bytes(question).length <= 900 &&
          !question.includes(key) &&
          !resemblesKey.test(question)),
    422,
    '请填写有效问题，勿在问题中包含密钥。',
  )

  const testing = mode === 'test'
  const target = destination(
    provider,
    model,
    key,
    testing ? 'Reply only OK.' : question,
    testing ? 64 : 512,
  )
  const bucket = await reserve(db, user, id)
  let answer
  try {
    const response = await fetch(target.url, {
      method: 'POST',
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
      headers: { 'Content-Type': 'application/json', ...target.headers },
      body: JSON.stringify(target.body),
    })
    answer = await readReply(response, provider)
  } catch {
    // Never serialize an exception or the upstream body, even for a failing provider.
  } finally {
    await sql(db, 'UPDATE attempts SET n=-abs(n) WHERE bucket=?', bucket).run()
  }
  check(
    typeof answer === 'string' &&
      answer.trim() &&
      answer.length <= 4000 &&
      !answer.replace(/[\s\u200b-\u200d\ufeff]/g, '').includes(key) &&
      !resemblesKey.test(answer),
    502,
    unavailable,
  )
  check(
    await sql(
      db,
      'SELECT 1 FROM sessions WHERE uid=? AND hash=? AND expires>unixepoch()',
      user.uid,
      user.hash,
    ).first(),
    401,
    '登录已过期。',
  )
  return Response.json({ answer: testing ? '测试成功，供应商已返回文本。' : answer })
}
