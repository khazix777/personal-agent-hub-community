// Generates a local deployment file. No logins, network requests or uploads.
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
assert(flags.every(f => f === '--free-ai' || f === '--enable-news-rss') && new Set(flags).size === flags.length)
const ai = flags.includes('--free-ai')
assert.equal(JSON.parse(readFileSync('../package.json')).name, 'personal-agent-hub-community')
const cfg = JSON.parse(readFileSync('wrangler.json'))
// Automatic builds never opt in. Refuse a changed or pre-enabled template.
assert.equal(cfg.triggers, undefined)
assert.equal(cfg.define.__HUB_RSS_BUILD__, 'false')
assert.equal(cfg.vars.NEWS_RSS, 'disabled')
if (flags.includes('--enable-news-rss')) {
  cfg.define.__HUB_RSS_BUILD__ = 'true'
  cfg.vars.NEWS_RSS = 'enabled'
  cfg.triggers = { crons: ['0 23 * * *'] }
}
cfg.account_id = account
cfg.d1_databases[0].database_id = database
cfg.vars.ORIGIN = 'https://' + cfg.name + '.' + subdomain + '.workers.dev'
if (ai) {
  cfg.ai = { binding: 'AI' }
  cfg.vars.FREE_AI = 'enabled'
}
writeFileSync('wrangler.live.json', JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 })
