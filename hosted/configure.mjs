// Local configuration only. No logins, network requests or uploads.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { schedule } from './src/daily.mjs'
import { readEdition, verifiedView } from './stage-news.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const [account, database, subdomain, plan, ...flags] = process.argv.slice(2)
assert(/^[a-f0-9]{32}$/.test(account), '请核对个人账号 ID')
assert(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(database), '请核对 D1 数据库 ID')
assert(
  typeof subdomain === 'string' && /^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(subdomain),
  '请核对个人 workers.dev 子域名',
)
assert.equal(plan, '--workers-free', '只允许明确确认的个人 Workers Free 账户')
const daily = flags.filter(f => f.startsWith('--daily-news='))
const backup = flags.filter(f => f.startsWith('--news-fallback='))
assert(daily.length <= 1 && backup.length <= daily.length)
assert(flags.every(f => f === '--free-ai' || daily.includes(f) || backup.includes(f)) && new Set(flags).size === flags.length)
const ai = flags.includes('--free-ai')
assert.equal(JSON.parse(readFileSync('../package.json')).name, 'personal-agent-hub-community')
const cfg = JSON.parse(readFileSync('wrangler.json'))
// Automatic builds never opt in. Refuse a changed or pre-enabled template.
assert.equal(cfg.triggers, undefined)
assert.equal(cfg.define.__HUB_RSS_BUILD__, 'false')
assert.equal(cfg.vars.NEWS_RSS, 'disabled')
assert.equal(cfg.define.__HUB_DAILY_BUILD__, 'false')
assert.equal(cfg.define.__HUB_REVIEWED_NEWS__, 'null')
assert.equal(cfg.vars.NEWS_DAILY, 'disabled')
if (daily.length) {
  const plan = daily[0].slice('--daily-news='.length)
  const crons = schedule(plan)
  assert(crons.length, 'Unknown news plan')
  cfg.define.__HUB_DAILY_BUILD__ = JSON.stringify(plan)
  cfg.vars.NEWS_DAILY = plan
  cfg.triggers = { crons }
  if (backup.length) {
    const digest = backup[0].slice('--news-fallback='.length)
    cfg.define.__HUB_REVIEWED_NEWS__ = JSON.stringify(verifiedView(readEdition(), digest).toString('base64'))
  }
} else {
  // Existing release job only. Embed the pinned public titles, never credentials or live RSS.
  const verifier = fileURLToPath(new URL('../tools/news_research/snapshot.py', import.meta.url))
  const view = execFileSync(process.platform === 'win32' ? 'python' : 'python3',
    ['-I', '-B', '-S', verifier, '--release-view'], {
      maxBuffer:24576, timeout:10000, env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot},
    })
  cfg.define.__HUB_REVIEWED_NEWS__ = JSON.stringify(view.toString('base64'))
}
cfg.account_id = account
cfg.d1_databases[0].database_id = database
cfg.vars.ORIGIN = 'https://' + cfg.name + '.' + subdomain + '.workers.dev'
if (ai) {
  cfg.ai = { binding: 'AI' }
  cfg.vars.FREE_AI = 'enabled'
}
writeFileSync('wrangler.live.json', JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 })
