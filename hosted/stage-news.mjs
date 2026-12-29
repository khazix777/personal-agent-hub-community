// Reviewed public metadata only. No live config, credentials, uploads or network reads.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync, lstatSync, readFileSync, mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function verifiedView(input, digest) {
  assert(Buffer.isBuffer(input) && input.length <= 24576 && /^[0-9a-f]{64}$/.test(digest))
  const cfg = JSON.parse(readFileSync('wrangler.json'))
  assert.equal(cfg.triggers, undefined)
  assert.equal(cfg.define.__HUB_RSS_BUILD__, 'false')
  assert.equal(cfg.vars.NEWS_RSS, 'disabled')
  assert.equal(cfg.d1_databases[0].database_id, 'local-only')
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TMPDIR: process.env.TMPDIR }
  return execFileSync(process.platform === 'win32' ? 'python' : 'python3', [
    '-I', '-B', '-S', '../tools/news_research/snapshot.py', '--public-view', digest,
  ], { input, maxBuffer: 24576, env })
}

export function stageNews(input,digest) {
  const view = verifiedView(input,digest)
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TMPDIR: process.env.TMPDIR }
  mkdirSync('.cache', { recursive: true })
  assert(lstatSync('.cache').isDirectory() && realpathSync('.cache') === resolve('.cache'))
  const outdir = mkdtempSync('.cache/news-static-')
  const definition = '__HUB_REVIEWED_NEWS__:' + JSON.stringify(view.toString('base64'))
  try {
    const empty = resolve(outdir,'empty.env')
    writeFileSync(empty, '', {flag:'wx',mode:0o600})
    execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'deploy', '--dry-run',
      '--env-file', empty, '--config', 'wrangler.json', '--outdir', outdir, '--define', definition], {
      env: {
        ...env, HOME: resolve(outdir), XDG_CONFIG_HOME: resolve(outdir),
        WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', CLOUDFLARE_CF_FETCH_ENABLED: 'false',
      },
    })
    assert(readFileSync(outdir + '/worker.js', 'utf8').includes(view.toString('base64')))
    // Export only the exact reviewed definition used by the dry-run. No account or routing fields.
    writeFileSync(resolve(outdir,'news-define.json'),
      JSON.stringify({ __HUB_REVIEWED_NEWS__: JSON.stringify(view.toString('base64')) }) + '\n',
      {flag:'wx',mode:0o600})
    return outdir
  } catch {
    rmSync(outdir, { recursive: true, force: true })
    throw Error('Static rehearsal failed')
  }
}

export function readEdition() {
  const file = '../.cache/reviewed.json'
  const stat = lstatSync(file)
  assert(!lstatSync('../.cache').isSymbolicLink() && stat.isFile() && stat.nlink === 1 && stat.size <= 24576)
  return readFileSync(file)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv.length, 3)
  console.log(stageNews(readEdition(), process.argv[2]))
}
