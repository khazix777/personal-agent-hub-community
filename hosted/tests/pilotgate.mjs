// Not imported by the release Worker. Only the isolated dashboard experiment
// provides this binding. A config error must never route to another database.
export function gate(worker, files, mode) {
  const denied = () => new Response(null, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  const ASSETS = {
    async fetch(request) {
      const path = new URL(request.url).pathname
      if (!Object.hasOwn(files, path)) return new Response(null, { status: 404 })
      const type = path.endsWith('.css')
        ? 'text/css'
        : path.endsWith('.js')
          ? 'text/javascript'
          : 'text/html'
      return new Response(files[path], { headers: { 'Content-Type': type + '; charset=utf-8' } })
    },
  }
  return {
    async fetch(request, env) {
      const { origin, pathname, search } = new URL(request.url)
      const { ORIGIN, PILOT_DB, PILOT_D1_ID } = env
      if (
        origin !== ORIGIN ||
        !/^https:\/\/hub-chat-pilot\.[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.workers\.dev$/.test(origin) ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(PILOT_D1_ID) ||
        !PILOT_DB ||
        env.DB ||
        env.AI ||
        env.FREE_AI ||
        search
      )
        return denied()
      const api =
        /^\/api\/(auth\/(begin|finish|session|logout)|friends(\/search)?|chat|table)$/.test(
          pathname,
        )
      if (!api && pathname !== '/' && !(mode === 'ui' && pathname.startsWith('/assets/')))
        return denied()
      if (api || pathname === '/') {
        // Check on each request, even after a binding change. This one extra
        // indexed point read is part of the pilot cost, not the release handler.
        try {
          if (
            !(await PILOT_DB.prepare(
              "SELECT 1 FROM hub_chat_pilot WHERE name='hub-chat-pilot' AND dbid=? AND origin=? AND expires>unixepoch()",
            )
              .bind(PILOT_D1_ID, origin)
              .first())
          )
            return denied()
        } catch {
          return denied()
        }
      }
      const result = await worker.fetch(request, { ORIGIN, DB: PILOT_DB, ASSETS })
      if (pathname === '/') result.headers.set('X-Hub-Pilot', mode)
      return result
    },
  }
}
