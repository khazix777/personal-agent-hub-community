import { check, Fault } from './common.mjs'
import { identify, auth, limit } from './auth.mjs'
import { social } from './social.mjs'
import { games } from './games.mjs'
import { arcade } from './arcade.mjs'
import { ask } from './ai.mjs'
import { personal } from './personal.mjs'
import { eligibility } from './eligibility.mjs'

const security = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)',
  'Cache-Control': 'no-store',
}
async function read(request, max) {
  check(
    request.headers.get('Content-Type')?.split(';')[0] === 'application/json',
    415,
    '仅接受 JSON',
  )
  check(
    !request.headers.has('Content-Encoding') &&
      Number(request.headers.get('Content-Length')) <= max,
    413,
    '请求过大',
  )
  const reader = request.body?.getReader()
  if (!reader) return {}
  const data = new Uint8Array(max)
  let used = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    check(used + value.length <= max, 413, '请求过大')
    data.set(value, used)
    used += value.length
  }
  if (!used) return {}
  let body
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, used)))
  } catch {}
  check(body && typeof body === 'object' && !Array.isArray(body), 400, '无效请求')
  return body
}

async function handle(request, env) {
  const { pathname, origin, search, protocol } = new URL(request.url)
  const post = request.method === 'POST'
  const put = request.method === 'PUT'
  const writing = post || put
  const game = /^\/api\/arcade\/(spark|aero|dew)$/.exec(pathname)?.[1]
  check(
    origin === env.ORIGIN && (protocol === 'https:' || origin === 'http://localhost:8793'),
    403,
    '仅允许指定站点',
  )
  check(request.method === 'GET' || (game ? put : post), 405, '请求方法无效')
  if (!pathname.startsWith('/api/')) {
    const page =
      /^\/(apps(\/(japanese|bridge|spark|aero|dew|poker(\/friends|\/rooms(\/(pine|lake|hill))?)?))?|settings\/ai)?$/.test(
        pathname,
      )
    check(!post && (page || /^\/assets\/[\w.-]+\.(css|js)$/.test(pathname)), 404, '无此页面')
    const asset = await env.ASSETS.fetch(new Request(origin + (page ? '/index.html' : pathname)))
    check(asset.ok, 404, '无此文件')
    return new Response(asset.body, { headers: asset.headers })
  }
  const site = request.headers.get('Sec-Fetch-Site')
  check(!site || site === 'same-origin' || (!writing && site === 'none'), 403, '仅允许同源访问')
  if (writing || request.headers.has('Origin'))
    check(request.headers.get('Origin') === origin, 403, '仅允许同源访问')
  const path = pathname.slice(5)
  if (path === 'health' && !post && !search) {
    await identify(request, env.DB, false)
    return Response.json({ status: 'ok' })
  }
  if (path === 'ai/eligibility' || path === 'ai/personal') {
    check(!search && post === (path === 'ai/personal'), 404, '无此接口')
    // Same-origin GET fetches normally omit Origin. Require browser provenance in that case.
    check(site === 'same-origin' || request.headers.get('Origin') === origin, 403, '仅允许同源访问')
    const user = await identify(request, env.DB)
    check(protocol === 'https:', 503, '个人 API 仅限 HTTPS 站点使用。')
    const policy = eligibility(request)
    if (!post) return Response.json(policy)

    // This header selects a service, never a location. Check before reading any key
    // or charging a quota. A forged selector must also match the strict JSON body.
    const provider = request.headers.get('X-Hub-Provider')
    check(
      (provider === 'ds' && policy.ds) || (provider === 'gpt' && policy.gpt),
      403,
      '当前无法使用该供应商，请重新核对使用资格。',
    )
    const input = await read(request, 4096)
    check(input.provider === provider, 422, '供应商与请求不符。')
    return personal(request, env.DB, user, input)
  }
  const body = writing ? await read(request, path === 'auth/finish' ? 16384 : 2048) : null
  if (path.startsWith('auth/') && !search) return auth(request, env, path.slice(5), body)
  if (game) {
    check(!search, 404, '无此接口')
    check(site === 'same-origin' || request.headers.get('Origin') === origin, 403, '仅允许同源访问')
    const user = await identify(request, env.DB, true, game)
    return arcade(env.DB, user, game, body)
  }
  const user = await identify(request, env.DB)
  // Chat sends consume this same write budget inside their atomic D1 batch.
  const sending = !search && path === 'chat' && body?.action === 'send'
  if (post && !sending) await limit(env.DB, 'write', user.uid, 120, 60)
  if (!search && ['friends','friends/search','table','chat'].includes(path)) {
    check(site === 'same-origin' || request.headers.get('Origin') === origin,403,'仅允许同源访问')
    return social(request, env.DB, user, path, body)
  }
  if (path === 'ai/ask' && post && !search) return ask(env, user, body)
  return games(request, env.DB, user, path, body, search)
}

export default {
  async fetch(request, env) {
    let response
    try {
      response = await handle(request, env)
    } catch (err) {
      const fault =
        err instanceof Fault
          ? err
          : new Fault(
              503,
              '云端查询或保存失败。若为每日免费额度耗尽，请在 UTC 00:00（日本 09:00）重置后刷新核对。',
            )
      response = Response.json({ detail: fault.message }, { status: fault.status })
    }
    for (const [name, value] of Object.entries(security)) response.headers.set(name, value)
    return response
  },
}
