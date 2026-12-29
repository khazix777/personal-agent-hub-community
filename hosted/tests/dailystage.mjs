// Exercise the actual config generator without a deploy credential, live file or remote D1.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { rmSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { schedule } from '../src/daily.mjs'
import { makeDir } from './runtime.mjs'

export function stageDaily(t, plan='techxplore', fallback=false) {
  assert.equal(realpathSync('.cache'),resolve('.cache'))
  const root = makeDir()
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const cwd = resolve(root,'hosted')
  mkdirSync(cwd)
  const cfgPath = resolve(cwd,'wrangler.live.json')
  writeFileSync(resolve(root,'package.json'),JSON.stringify({name:'personal-agent-hub-community'}))
  writeFileSync(resolve(cwd,'wrangler.json'),readFileSync('wrangler.json'))
  const env = { PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TMPDIR:process.env.TMPDIR,
    XDG_CONFIG_HOME:root,HOME:root,WRANGLER_SEND_METRICS:'false',CLOUDFLARE_CF_FETCH_ENABLED:'false' }
  const args = [resolve('configure.mjs'),'0'.repeat(32),'00000000-0000-0000-0000-000000000000',
    'example','--workers-free','--daily-news='+plan]
  if (fallback) {
    // The test directory has no site files. Run the reviewed verifier from a fixed path.
    const data = execFileSync(process.platform === 'win32' ? 'python' : 'python3',
      ['-I','-B','-S','../tools/news_research/test_snapshot.py','--fixture'],{env})
    mkdirSync(resolve(root,'.cache'))
    writeFileSync(resolve(root,'.cache/reviewed.json'),data)
    const support = resolve(root,'tools/news_research')
    mkdirSync(support,{recursive:true})
    for (const file of ['snapshot.py','probe.py','edition.sha256'])
      writeFileSync(resolve(support,file),readFileSync('../tools/news_research/'+file))
    args.push('--news-fallback='+createHash('sha256').update(data).digest('hex'))
  }
  execFileSync(process.execPath,args,{env,cwd})
  const cfg = JSON.parse(readFileSync(cfgPath))
  assert.deepEqual(cfg.triggers.crons,schedule(plan))
  assert.equal(cfg.define.__HUB_DAILY_BUILD__,JSON.stringify(plan))
  assert.equal(cfg.vars.NEWS_DAILY,plan)
  assert.equal(cfg.define.__HUB_RSS_BUILD__,'false')
  assert.equal(cfg.vars.NEWS_RSS,'disabled')
  assert.equal(cfg.ai,undefined)
  assert.equal(cfg.define.__HUB_REVIEWED_NEWS__!=='null',fallback)
  delete cfg.account_id
  cfg.d1_databases[0].database_id='local-only'
  cfg.main=resolve('src/worker.mjs')
  cfg.assets.directory=resolve('dist')
  cfg.d1_databases[0].migrations_dir=resolve('migrations')
  const config = resolve(root,'dry.json')
  const empty = resolve(root,'empty.env')
  writeFileSync(empty,'')
  writeFileSync(config,JSON.stringify(cfg))
  const out = resolve(root,'out')
  execFileSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','deploy','--dry-run',
    '--config',config,'--env-file',empty,'--outdir',out],{env})
  const worker = readFileSync(out+'/worker.js','utf8')
  assert(worker.includes('NEWS_DAILY') && !worker.includes('NEWS_RSS'))
  assert(!/sourceMappingURL|\/oauth\/|ollama|127\.0\.0\.1|localhost:\d|mockTransport/i.test(
    worker.replace('origin === "http://localhost:8793"','')))
  t.diagnostic('Isolated daily Worker dry run, bytes: '+Buffer.byteLength(worker))
  return out
}
