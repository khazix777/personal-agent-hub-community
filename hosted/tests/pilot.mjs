// Dashboard-only test bundles. No deployment code, account access, token or live config.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'

const read = (path) => readFileSync(path, 'utf8')
assert.equal(JSON.parse(read('../package.json')).name, 'personal-agent-hub-community')
const dir = '.cache/pilot'
mkdirSync(dir, { recursive: true })
const write = (name, data) => writeFileSync(dir + '/' + name, data)
const paths = [
  'index.html',
  ...readdirSync('dist/assets')
    .sort()
    .map((x) => 'assets/' + x),
]
const assets = {}
for (const path of paths) {
  assert(/^(index\.html|assets\/[\w.-]+\.(js|css))$/.test(path))
  assets['/' + path] = read('dist/' + path)
}
assert(paths.length > 3)
assets['/index.html'] = assets['/index.html'].replace(
  '<body>',
  '<body><div role="status" style="text-align:center;background:#fce7bf;color:#4b2c10">仅用于短时合成验收，请勿输入个人资料、真实邀请码或密钥</div>',
)
const migrations = ['0001_online', '0002_shared_invites', '0003_friends', '0004_chat']
const schema = migrations.map((x) => read('migrations/' + x + '.sql')).join('\n')
// A separate, manually armed marker is required on a new empty database.
// The pilot can only enroll three synthetic identities. Never seed sessions.
write(
  'empty-pilot.sql',
  schema +
    `
CREATE TABLE hub_chat_pilot(
 name TEXT PRIMARY KEY CHECK(name='hub-chat-pilot'), dbid TEXT NOT NULL,
 origin TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TRIGGER synthetic_names BEFORE INSERT ON users
 WHEN NEW.name NOT IN ('验收甲','验收乙','验收丙')
 BEGIN SELECT RAISE(ABORT,'synthetic only'); END;
`,
)
const base = JSON.parse(read('wrangler.json'))
const config = {
  name: 'hub-chat-pilot',
  main: 'entry.mjs',
  compatibility_date: base.compatibility_date,
  compatibility_flags: base.compatibility_flags,
  workers_dev: false,
  preview_urls: false,
  observability: { enabled: false },
  upload_source_maps: false,
}
// Local dry-run configuration deliberately has no variables or database bindings.
write('dry.json', JSON.stringify(config, null, 2))
for (const [mode, files] of [
  [
    'api',
    {
      '/index.html':
        '<!doctype html><html lang="zh"><title>Hub Chat Pilot</title><p>仅限合成验收</p></html>',
    },
  ],
  ['ui', assets],
]) {
  write(
    'entry.mjs',
    `import worker from '../../src/worker.mjs'
import { gate } from '../../tests/pilotgate.mjs'
export default gate(worker,${JSON.stringify(files)},'${mode}')`,
  )
  execFileSync(
    process.execPath,
    [
      'node_modules/wrangler/bin/wrangler.js',
      'deploy',
      '--dry-run',
      '--config',
      dir + '/dry.json',
      '--minify',
      '--outdir',
      resolve(dir, 'out-' + mode),
    ],
    {
      env: {
        PATH: process.env.PATH,
        HOME: resolve(dir),
        XDG_CONFIG_HOME: resolve(dir),
        WRANGLER_SEND_METRICS: 'false',
        WRANGLER_HIDE_BANNER: 'true',
      },
      stdio: ['ignore', 'ignore', 'inherit'],
    },
  )
  const bundle = read(dir + '/out-' + mode + '/entry.js')
  assert(!/sourceMappingURL|hub-friends|\bimport\s+[^()]+?\s+from\s*["']/.test(bundle))
  write(mode + '.mjs', bundle)
  console.log(
    mode,
    'bytes',
    Buffer.byteLength(bundle),
    'gzip',
    gzipSync(bundle).length,
    'sha256',
    createHash('sha256').update(bundle).digest('hex'),
  )
}
