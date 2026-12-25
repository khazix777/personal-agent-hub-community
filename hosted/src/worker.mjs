import { members } from './members.mjs'
import { check, Fault, limit } from './common.mjs'
import { identify, auth } from './auth.mjs'
import { games } from './games.mjs'
import { ask } from './ai.mjs'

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
  check(
    origin === env.ORIGIN && (protocol === 'https:' || origin === 'http://localhost:8793'),
    403,
    '仅允许指定站点',
  )
  check(post || request.method === 'GET', 405, '请求方法无效')
  if (!pathname.startsWith('/api/')) {
    const page =
      /^\/(apps(\/(japanese|bridge|poker(\/rooms(\/(pine|lake|hill))?)?))?|settings\/(ai|community))?$/.test(
        pathname,
      )
    check(!post && (page || /^\/assets\/[\w.-]+\.(css|js)$/.test(pathname)), 404, '无此页面')
    const asset = await env.ASSETS.fetch(new Request(origin + (page ? '/index.html' : pathname)))
    check(asset.ok, 404, '无此文件')
    return new Response(asset.body, { headers: asset.headers })
  }
  const site = request.headers.get('Sec-Fetch-Site')
  check(!site || site === 'same-origin' || (!post && site === 'none'), 403, '仅允许同源访问')
  if (post || request.headers.has('Origin'))
    check(request.headers.get('Origin') === origin, 403, '仅允许同源访问')
  const path = pathname.slice(5)
  if (path === 'health' && !post && !search) {
    await identify(request, env.DB, false)
    return Response.json({ status: 'ok' })
  }
  const body = post
    ? await read(request, path === 'auth/finish' ? 16384 : path === 'auth/begin' ? 3072 : 2048)
    : null
  if (path.startsWith('auth/') && !search) return auth(request, env, path.slice(5), body)
  const user = await identify(request, env.DB)
  if (post) await limit(env.DB, 'write', user.uid, 120, 60)
  if (post && !search && path.startsWith('community/')) return members(env.DB, user, path, body)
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
    if (env.TURNSTILE_SECRET && response.headers.get('Content-Type')?.includes('text/html')) {
      const host = 'https://challenges.cloudflare.com'
      response.headers.set(
        'Content-Security-Policy',
        security['Content-Security-Policy'].replace(
          "script-src 'self'",
          "script-src 'self' " + host,
        ) +
          '; frame-src ' +
          host,
      )
    }
    return response
  },
}
