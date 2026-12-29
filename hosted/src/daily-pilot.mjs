// Isolated rehearsal entry. Neither the site's daily-news flags nor a cron alone can enable it.
import { onCron } from './daily.mjs'

export default {
  async scheduled(event, env) {
    event.noRetry()
    if (typeof __HUB_DAILY_PILOT__ !== 'string' || __HUB_DAILY_PILOT__ !== 'techxplore' ||
        env.NEWS_DAILY_PILOT !== 'techxplore' || !env.DB) return
    await onCron(event, env, 'techxplore')
  },
}
