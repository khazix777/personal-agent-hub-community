import { windChunk, campaignFiles, inlineSvg, assetFileNames, imagePath, checkImage } from '../frontend/arcadeFiles.mjs'
// Build only the public, single-player apps. Nothing in the source tree,
// dependency directories or this temporary staging directory is served.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync,
  rmSync, writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const lan = import.meta.dirname
const frontend = resolve(lan, '../frontend')
const read = (path) => readFileSync(path, 'utf8')
assert.equal(JSON.parse(read(resolve(lan, '../package.json'))).name, 'personal-agent-hub-community')
process.env.NODE_ENV = 'production'
const req = createRequire(resolve(frontend, 'package.json'))
const { build } = await import(pathToFileURL(req.resolve('vite')).href)
const { default: vue } = await import(pathToFileURL(req.resolve('@vitejs/plugin-vue')).href)

const modules = {
  poker: [
    'Poker.vue', 'Rooms.vue', 'CardFace.vue', 'SeatAvatar.vue', 'WalletSummary.vue',
    'poker.css', 'cards.ts', 'table.ts', 'tableMotion.ts',
  ],
  bridge: ['Bridge.vue', 'bridge.css'],
  japanese: ['Japanese.vue', 'Fuji.vue', 'deck.ts'],
  learning: ['DailyGoal.vue', 'studio.css', 'useCourse.ts'],
  arcade: ['CampaignCover.vue', 'Cover.vue', 'SaveNotice.vue', 'clock.ts', 'runtime.ts', 'sound.ts'],
  spark: [
    'Spark.vue', 'CampSky.vue', 'StrategyPicker.vue', 'spark.css',
    'art.ts', 'camp.ts', 'encounters.ts', 'paint.ts', 'riftFloor.ts', 'world.ts',
  ],
  aero: ['Aero.vue', 'aero.css', 'flight.ts', 'hangar.ts', 'illustration.ts', 'renderer.ts'],
  dew: [
    'Cover.vue', 'Dew.vue', 'Garden.vue', 'Icon.vue', 'Panel.vue', 'Portrait.vue',
    'battle.ts', 'catalog.ts', 'dew.css', 'landscape.ts', 'progress.ts', 'render.ts', 'sprites.ts',
  ],
}
const files = [
  'App.vue', 'Login.vue', 'HubIcon.vue', 'HubCover.vue', 'HubSignal.vue', 'AccessPanel.vue',
  'Home.vue', 'main.ts', 'Catalog.vue', 'registry.ts', 'session.ts', 'style.css',
  ...Object.entries(modules).flatMap(([area, names]) => names.map((name) => 'modules/' + area + '/' + name)),
]

// Keep local and hosted builds untouched. If the shared shell changes, fail
// closed rather than silently leaving a setting, route or health call in place.
const edits = {
  'main.ts': [[/^ +\{ path: '\/apps\/(?:news|atlas)'.*$/gm, ''], [/^ +\{ path: '\/settings\/ai'.*$/m, '']],
  'App.vue': [
    ['computed, defineAsyncComponent, onMounted', 'computed, onMounted'],
    [/^const LocalUpdate = .*$/m, ''],
    [/^ +<LocalUpdate .*$/m, ''],
    [/^ +<RouterLink to="\/settings\/ai".*$/m, ''],
    [" || route.path === '/settings/ai'", ''],
    ["{{ session.role === 'admin' ? '管理员' : '普通用户' }}", '普通用户'],
    ['lang="en" aria-label="Personal Agent Hub"', 'aria-label="内网好友版"'],
    ['<span>Agent Hub</span>', '<span>内网好友版</span>'],
    ['justify-content:space-between; gap:.15rem', 'justify-content:space-evenly; gap:.15rem'],
  ],
  'HubIcon.vue': [[/^ +<path v-else-if="name==='ai'".*$/m, '']],
  'AccessPanel.vue': [
    ['个人应用与 AI 工作空间', '十款单人应用，进度随账号保存'],
    ['本机账号', '内网好友版 · 独立账号'],
  ],
  'Login.vue': [
    ['请确认本机后端已启动。', '请确认已连接获准的内网，稍后再试。'],
    ['创建个人账号，应用数据按账号独立保存在本机。', '请新建本站专用账号和密码。账号与存档只保存在这台内网主机上。'],
    ['使用本机账号进入你的工作空间。', '使用本站独立账号登录。首次访问请先注册。'],
    ['12–128 位，建议使用独立的长密码。', '16–128 位，至少 8 种字符，含文字、数字与符号，不能包含用户名。请勿复用工作密码。'],
  ],
  'Home.vue': [
    ["import { applications } from './session'", "import { applications, useApi } from './session'\nconst api = useApi()"],
    ["fetch('/api/health'", "api('/api/health'"],
    [' lang="en">WORKSPACE', '>内网好友版'],
    ['从应用中心开始学习或对局，进度会保存在你的账号中。', '十款应用均为单人模式。用同一账号登录本站，即可继续学习、对局或闯关。'],
  ],
  'session.ts': [
    ["role: 'admin' | 'user'", "role: 'user'"],
    ["fetch('/api/auth/session', {", "fetch('/api/auth/session', { mode: 'same-origin', redirect: 'error',"],
    ["method: 'POST', headers,", "method: 'POST', mode: 'same-origin', headers,"],
    ['{ ...options, headers,', "{ ...options, mode: 'same-origin', redirect: 'error', headers,"],
  ],
  'modules/bridge/Bridge.vue': [
    ['AI 节奏', '电脑出牌节奏'],
    ['防守出牌模型', '防守出牌策略'],
    ['休闲档使用原规则，叫牌和出牌均不启用学习模型。', '休闲档下，电脑搭档和对手使用基本叫牌与出牌规则。'],
    ['离线单机 · 自动保存 · 返回应用中心暂停 AI，回来继续', '单人桥牌 · 自动保存 · 返回应用中心时暂停，回来继续'],
  ],
  'modules/poker/Rooms.vue': [
    ['本地牌室', '单人牌室'],
    ['翻牌后行动价值模型', '翻牌后行动策略'],
    ['setTimeout(refresh, 1500)', 'setTimeout(refresh, 5000)'],
  ],
  'modules/poker/Poker.vue': [
    ['四位本地对手', '四位电脑对手'],
    ['setInterval(pollRoom, 250)', 'setInterval(pollRoom, 1000)'],
  ],
}

function adapt(file) {
  let source = read(resolve(frontend, 'src', file))
  for (const [pattern, replacement] of edits[file] || []) {
    const next = source.replace(pattern, replacement)
    assert(next !== source, file + ' 需要重新检查内网页面适配')
    source = next
  }
  assert(!/import\.meta\.env|process\.env|https?:\/\/|\/\/[^\s/]+\.[a-z]+\//i.test(source), file)
  return source.replaceAll('本机', '内网')
}

// A previous output may be replaced only if it contains generated files alone.
function assets(dir) {
  assert(lstatSync(dir).isDirectory())
  const entries = readdirSync(dir)
  for (const name of entries) {
    const path = resolve(dir, name)
    if (name === 'index.html') {
      assert(lstatSync(path).isFile())
    } else {
      assert(name === 'assets' && lstatSync(path).isDirectory(), '内网构建目录有未知文件')
      for (const asset of readdirSync(path)) {
        assert((/^[\w-]+-[\w-]{8}\.(?:js|css)$/.test(asset) || imagePath.test('assets/' + asset)) && lstatSync(resolve(path, asset)).isFile(),
          '内网资源目录有未知文件')
      }
    }
  }
  return entries
}

function inspect(dir) {
  const entries = assets(dir)
  assert(entries.includes('index.html') && entries.includes('assets'))
  const files = readdirSync(resolve(dir, 'assets'))
  for (const file of ['index.html', ...files.map((name) => 'assets/' + name)]) {
    const image = imagePath.exec(file)
    if (image) {
      checkImage(image[1] + '.webp', readFileSync(resolve(dir, file)), file)
      continue
    }
    const text = read(resolve(dir, file))
    assert(!/sourceMappingURL|__vite_dev|\/api\/(?:ai|admin|updates)|\/settings\/|LocalUpdate|localhost|127\.0\.0\.1|管理员|模型|oauth|ollama/i.test(text), file)
    // Vue's SVG namespace identifiers and error catalog are not resource loads.
    const scanned = text.replaceAll('createElementNS("http://www.w3.org/1999/xhtml",', "createElementNS(").replaceAll(/http:\/\/www\.w3\.org\/(?:1999\/xlink|2000\/svg|1998\/Math\/MathML)|https:\/\/vuejs\.org\/error-reference\//g, '')
    assert(!/(?:https?|wss?):\/\/|(?:src|href)=["']\/\//i.test(scanned), file)
  }
  for (const page of ['Poker', 'Rooms', 'Bridge', 'Japanese', 'Spark', 'Aero', 'Dew', 'Frostline', 'Ebbwatch', 'Prism', 'Tidebound']) {
    assert(files.some((f) => f.startsWith(page + '-') && f.endsWith('.js')), page)
  }
}

const cache = resolve(frontend, '.cache')
mkdirSync(cache, { recursive: true })
const root = mkdtempSync(resolve(cache, 'lan-'))
const put = (file, data) => {
  const path = resolve(root, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, data)
}
try {
  put('index.html', read(resolve(frontend, 'index.html')).replace('Personal Agent Hub', '内网好友版 · Agent Hub'))
  for (const file of files) put('src/' + file, adapt(file))
  for (const [file, data] of campaignFiles()) {
    put('src/' + file, file.endsWith('/Tidebound.vue')
      ? data.toString().replace('本机当前账号', '本站当前账号') : data)
  }
  put('tsconfig.json', read(resolve(frontend, 'tsconfig.json')))
  execFileSync(process.execPath, [req.resolve('vue-tsc/bin/vue-tsc.js'), '--noEmit', '-p', root], {
    stdio: 'inherit',
  })
  await build({
    root,
    configFile: false,
    envFile: false,
    envPrefix: [],
    publicDir: false,
    plugins: [vue(), windChunk],
    build: { assetsInlineLimit: inlineSvg, sourcemap: false, rollupOptions: { output: { assetFileNames, chunkFileNames: chunk => chunk.name === 'three.module' ? 'assets/engine-[hash].js' : 'assets/[name]-[hash].js' } } },
  })
  const output = resolve(root, 'dist')
  inspect(output)
  const dest = resolve(lan, 'dist')
  if (existsSync(dest)) {
    assets(dest)
    renameSync(dest, resolve(root, 'previous'))
  }
  renameSync(output, dest)
  console.log('内网好友版生产构建已通过检查。')
} finally {
  rmSync(root, { recursive: true, force: true })
}
