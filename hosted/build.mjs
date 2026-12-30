// Stage only the public UI dependencies. No development server, local settings or update client.
import { readFileSync, mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { windChunk, campaignFiles, inlineSvg, assetFileNames, imagePath, checkImage } from '../frontend/arcadeFiles.mjs'
import { catalog } from './src/models.mjs'
const read = (path) => readFileSync(path, 'utf8')
assert.equal(
  JSON.parse(read('../package.json')).name,
  'personal-agent-hub-community',
  '仅可从干净的社区版构建',
)
const req = createRequire(resolve('../frontend/package.json'))
const { build } = await import(pathToFileURL(req.resolve('vite')).href)
const { default: vue } = await import(pathToFileURL(req.resolve('@vitejs/plugin-vue')).href)
const root = resolve('.cache/web')
rmSync(root, { recursive: true, force: true })
function put(file, data) {
  const dest = resolve(root, file)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, data)
}
const original = (name) => read('../frontend/src/' + name)
for (const file of ['Chat.vue','Friends.vue', 'Launch.vue', 'Table.vue', 'social.ts', 'cadence.ts']) {
  put('src/' + file, read('ui/' + file))
}
put('src/Login.vue', read('ui/Login.vue'))
put('src/session.ts', read('ui/session.ts'))
put('src/modules/ai/Settings.vue', read('ui/Settings.vue'))
put('src/modules/ai/Personal.vue', read('ui/Personal.vue'))
put('src/modules/ai/models.ts', 'export default ' + JSON.stringify(catalog))
put('index.html', read('../frontend/index.html'))
// Keep the local processing and news privacy copy unchanged.
for (const file of ['AtlasFrame.vue', 'modules/bulletin/News.vue']) put('src/' + file, original(file))
const files = [
  'App.vue',
  'HubIcon.vue',
  'HubCover.vue',
  'HubSignal.vue',
  'AccessPanel.vue',
  'modules/ai/ModelPanel.vue',
  'Home.vue',
  'main.ts',
  'Catalog.vue',
  'registry.ts',
  'style.css',
  'modules/arcade/CampaignCover.vue',
  ...['Cover.vue', 'SaveNotice.vue', 'clock.ts', 'runtime.ts', 'sound.ts'].map((f) => 'modules/arcade/' + f),
  ...[
    'Spark.vue', 'CampSky.vue', 'StrategyPicker.vue', 'spark.css',
    'art.ts', 'camp.ts', 'encounters.ts', 'paint.ts', 'riftFloor.ts', 'world.ts',
  ].map((f) => 'modules/spark/' + f),
  ...['Aero.vue', 'aero.css', 'flight.ts', 'hangar.ts', 'illustration.ts', 'renderer.ts']
    .map((f) => 'modules/aero/' + f),
  ...[
    'Cover.vue', 'Dew.vue', 'Garden.vue', 'Icon.vue', 'Panel.vue', 'Portrait.vue',
    'battle.ts', 'catalog.ts', 'dew.css', 'landscape.ts', 'progress.ts', 'render.ts', 'sprites.ts',
  ].map((f) => 'modules/dew/' + f),
  'modules/japanese/Fuji.vue',
  'modules/japanese/deck.ts',
  'modules/learning/DailyGoal.vue',
  'modules/learning/studio.css',
  'modules/bridge/Bridge.vue',
  'modules/bridge/bridge.css',
  'modules/japanese/Japanese.vue',
  'modules/learning/useCourse.ts',
  ...[
    'Poker.vue',
    'Rooms.vue',
    'CardFace.vue',
    'SeatAvatar.vue',
    'WalletSummary.vue',
    'poker.css',
    'cards.ts',
    'table.ts',
    'tableMotion.ts',
  ].map((f) => 'modules/poker/' + f),
]
for (const file of files) {
  let code = original(file)
    .replaceAll('本机', '云端')
    .replaceAll('本地', '单机')
    .replaceAll('离线单机', '单机')
  if (file === 'main.ts') {
    assert(code.includes('routes: ['))
    code = code.replace('routes: [', "routes: [{ path:'/apps/poker/friends', component:()=>import('./Table.vue'), meta:{permission:'poker'} },")
  }
  if (file === 'modules/poker/Rooms.vue') {
    assert(code.includes('<section class="room-list">'))
    code = code.replace('<script setup lang="ts">', '<script setup lang="ts">\nimport Launch from "../../Launch.vue"')
      .replace('<section class="room-list">', '<section class="room-list">\n    <Launch />')
  }
  if (file === 'App.vue') {
    code = code
      .replace(', defineAsyncComponent', '')
      .replace(/^const LocalUpdate.*$/m, '')
      .replace(/^ +<LocalUpdate.*$/m, '')
      .replace(/<span>\{\{ session.role .*?<\/span>/, '<span>云端账号</span>')
      .replace('import Login from', "import Friends from './Friends.vue'\nimport Login from")
      .replace('<div class="destinations">','<div class="destinations"><Friends :key="session.sessionTag" />')
      .replace('.destinations a { padding:.45rem 1rem;', '.destinations a { padding:.45rem .65rem;')
      .replace('@media (max-width:780px)', '@media (max-width:960px)')
      .replace('@media (max-width:370px)', '@media (max-width:435px)')
    assert(!code.includes('LocalUpdate') && code.includes('<Friends '))
  }
  if (file === 'modules/poker/Poker.vue') {
    const target = 'const r = await requestApi(readUrl, {cache:'
    assert(code.includes(target))
    code = code.replace('pollRoom, 250', 'pollRoom, 1500').replace(
      target,
      `const tick = table.value && hand.value?.actor !== 0 && !(hand.value?.done && room.value?.member==='active')
      const r = await requestApi(tick ? api+'/tick'+(props.watchOnly?'?watch=true':'') : readUrl, {
      ...(tick ? {
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:crypto.randomUUID(),version:table.value!.version,action:'tick'})
      }:{}),cache:`,
    )
  }
  if (file === 'modules/poker/Rooms.vue') code = code.replace('refresh, 1500', 'refresh, 30000')
  put('src/' + file, code)
}
for (const [file, data] of campaignFiles()) {
  put('src/' + file, file.endsWith('/Tidebound.vue')
    ? data.toString().replace('本机当前账号', '当前云端账号') : data)
}
const cfg = JSON.parse(read('../frontend/tsconfig.json'))
cfg.compilerOptions.paths = {
  'three': [resolve('../frontend/node_modules/@types/three/index.d.ts')],
  'three/*': [resolve('../frontend/node_modules/@types/three/*')],
  vue: [req.resolve('vue/package.json').replace('package.json', '')],
  'vue-router': [req.resolve('vue-router/package.json').replace('package.json', '')],
}
cfg.compilerOptions.typeRoots = [resolve('../frontend/node_modules/@types')]
cfg.compilerOptions.types = ['node']
cfg.compilerOptions.types.push(resolve("../frontend/node_modules/vite/client.d.ts"))
put('tsconfig.json', JSON.stringify(cfg))
execFileSync(process.execPath, [req.resolve('vue-tsc/bin/vue-tsc.js'), '--noEmit', '-p', root], {
  stdio: 'inherit',
})
await build({
  root,
  plugins: [vue(), windChunk],
  configFile: false,
  envFile: false,
  publicDir: false,
  resolve: {
    alias: {
      three: resolve('../frontend/node_modules/three'),
      vue: req.resolve('vue/dist/vue.runtime.esm-bundler.js'),
      'vue-router': req.resolve('vue-router/dist/vue-router.mjs'),
    },
  },
  build: { assetsInlineLimit: inlineSvg, outDir: resolve('dist'), emptyOutDir: true, sourcemap: false, rollupOptions: { output: { assetFileNames } } },
})
const { buildAtlas } = await import('../frontend/atlasBuild.ts')
const atlas = await buildAtlas(resolve('../frontend'))
assert(atlas.includes("connect-src 'none'") && atlas.includes("script-src 'sha256-"))
writeFileSync('dist/atlas-workspace.html', atlas)
for (const file of readdirSync('dist', { recursive: true })) {
  if (file === 'assets') continue
  const normalized = file.replaceAll('\\', '/')
  const image = imagePath.exec(normalized)
  if (image) {
    checkImage(image[1] + '.webp', readFileSync('dist/' + file), normalized)
    continue
  }
  assert(/^(index\.html|atlas-workspace\.html|assets\/[\w.-]+\.(js|css))$/.test(normalized))
  assert(
    !/sourceMappingURL|\/api\/(updates|admin)|127\.0\.0\.1|localhost:\d|ollama|oauth|LocalUpdate/i.test(
      read('dist/' + file),
    ),
    file,
  )
}
