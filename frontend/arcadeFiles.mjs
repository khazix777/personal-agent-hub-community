// Explicit runtime files only. Never walk directories for tests, tools or extra assets.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import wind from './windImages.json' with { type: 'json' }

// Keep the local Vite glob as narrow as the staged builds. No additional
// scripts, images or nested directories may enter this lazy component.
assert.deepEqual(Object.keys(wind).sort(), [
  'f0.webp', 'f1.webp', 'f2.webp', 'f3.webp', 'f4.webp', 'f5.webp', 'moon.webp',
  'p0.webp', 'p1.webp', 'p2.webp', 'p3.webp', 'p4.webp', 'p5.webp',
])
const windFiles = [
  'Arena.vue', 'Crosswind.vue', 'Manual.vue', 'Notation.vue', 'Stick.vue',
  'cast.ts', 'clips.ts', 'fight.ts', 'frames.json', 'input.ts', 'media.ts', 'moves.ts',
  'play.ts', 'projection.ts', 'rival.ts', 'scene.ts', 'wind.css',
  ...Object.keys(wind),
]

export const campaigns = {
  frostline: [
    'Frostline.vue', 'Plate.vue', 'alpine.ts', 'athlete.ts', 'frostline.css',
    'inputs.ts', 'motion.ts', 'pisteBatch.ts', 'powder.ts', 'profile.ts',
    'rider.ts', 'run.ts', 'scene.ts', 'terrain.ts', 'trail.ts',
  ],
  ebbwatch: [
    'BattleView.vue', 'Cover.vue', 'Ebbwatch.vue', 'FigureStudy.vue', 'art/crest.vue',
    'art/lin.vue', 'art/su.vue', 'art/yan.vue', 'battle.ts', 'chronicle.ts',
    'combat.ts', 'company.ts', 'ebbwatch.css', 'figures.ts', 'flow.ts', 'grid.ts',
    'progress.ts', 'regalia.ts', 'render.ts', 'rig.ts', 'scenery.ts',
    'terrain.ts', 'view.ts', 'visage.ts',
  ],
  prism: [
    'Cover.vue', 'Duel.vue', 'Prism.vue', 'Relic.vue', 'Workshop.vue',
    'animation.ts', 'atlas.ts', 'battle.ts', 'commands.ts', 'crest.svg', 'faces.webp', 'figure0.webp',
    'figure1.webp', 'figure2.webp', 'figure3.webp', 'figure4.webp', 'forge.svg',
    'frames.json', 'guide.ts', 'portraits.webp', 'practice.ts', 'prism.css', 'progress.ts',
    'relics.ts', 'render.ts', ...windFiles.map(name => 'wind/' + name),
  ],
  tidebound: [
    'Tidebound.vue', 'art.ts', 'cover.svg', 'figures.ts', 'guide.ts',
    'landscape.ts', 'landscapeArt.ts', 'motion.ts', 'outfits.webp', 'portrait.ts',
    'progress.ts', 'run.ts', 'tide.css', 'view.ts',
  ],
}

// Match reviewed binary and vector resources byte for byte. SVG is inlined
// at build time. Only WebP images are exposed as additional HTTP resources.
const digests = {
  'cover.svg': 'bc3fa6027ff8101b435ca38f3a6ae0d65812f3c51996ff8c80171cb330828950',
  'crest.svg': 'b583f52606047558acb10c8210043d02882c80b2cf27be362e4e33c3b0eada70',
  'faces.webp': '088bb3d9987f37d7654272fe5cdeb3bf427c6b70975ddc06bb82cd1e32d2016e',
  'figure0.webp': 'a47533a2ffc7a47351dd4df4a71c5e5434afb151cda5531ad49798c4cce615fd',
  'figure1.webp': 'd88343c17911910b867c8fbfdd32e8c0af68b4f10bea00a5f060875291ff16f7',
  'figure2.webp': 'dbf1abc059395000464b160d382f5e1d463eee2996eb89f783eabbef4de350c4',
  'figure3.webp': '5035b19bda12faaf15a5f164e02c71c45b0a86a719bc39c3f13c010594c22a6f',
  'figure4.webp': '441f4cebb16a7819b9114122f0eb3109f4ca1dda83e108f597aff872760f14f5',
  'forge.svg': 'e51afded4c98a679d3c8f5170a80d329abd4ad366f22cec6b8ab518fe47728c4',
  'outfits.webp': 'b40a1008f968955bf417701efe84b4d6c05fbf4fc6ced2f0b24b82800ac75954',
  'portraits.webp': '9378dc1d3df50ab4dbd586212e1c5b221a806bfa13da82f38517684e03b5eacb',
}

export const images = [...Object.keys(digests).filter(name => name.endsWith('.webp')), ...Object.keys(wind)]
// Apply the same lazy-entry and script limits to all four production builds.
export const windChunk = {
  name: 'check-wind-chunk',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    const chunks = Object.values(bundle).filter(item => item.type === 'chunk' &&
      Object.keys(item.modules).some(id => id.replaceAll('\\', '/').includes('/prism/wind/')))
    assert.equal(chunks.length, 1, '长风擂台必须独立打包')
    const [entry] = chunks
    assert(entry.name === 'Crosswind' && entry.isDynamicEntry && !entry.isEntry)
    assert(Buffer.byteLength(entry.code) <= 128 * 1024, '长风擂台脚本超出预算')
  },
}

export function assetFileNames({ names }) {
  const name = names[0]
  if (!Object.hasOwn(wind, name)) return 'assets/[name]-[hash][extname]'
  return 'assets/' + name.slice(0, -5) + '-' + wind[name].sha256.slice(0, 8) + '.webp'
}
export const imagePath = /^assets\/(figure[0-4]|portraits|faces|outfits|[fp][0-5]|moon)-[\w-]{8}\.webp$/
export const inlineSvg = file => file.endsWith('.svg') ? true : undefined

export function checkImage(name, data, output) {
  if (Object.hasOwn(wind, name)) {
    const { bytes, sha256 } = wind[name]
    if (output) assert.equal(output, assetFileNames({ names: [name] }), '未审核资源路径')
    assert.equal(data.length, bytes, name)
    assert.equal(createHash('sha256').update(data).digest('hex'), sha256, name)
    return
  }
  assert(Object.hasOwn(digests, name) && data.length <= 1_500_000, name)
  assert.equal(createHash('sha256').update(data).digest('hex'), digests[name], name)
}

export function campaignFiles() {
  const root = resolve(import.meta.dirname, 'src/modules')
  const files = new Map()
  let classicBytes = 0, windBytes = 0
  const dir = resolve(root, 'prism/wind')
  assert(lstatSync(dir).isDirectory())
  assert.deepEqual(readdirSync(dir).sort(), windFiles.slice().sort(), '长风擂台目录含未审核文件')
  for (const [area, names] of Object.entries(campaigns)) {
    for (const name of names) {
      const arena = area === 'prism' && name.startsWith('wind/')
      assert(arena ? windFiles.includes(name.slice(5)) : /^(art\/)?[a-zA-Z0-9]+\.(vue|ts|css|webp|svg|json)$/.test(name))
      const file = resolve(root, area, name)
      for (let dir = dirname(file); dir !== dirname(root); dir = dirname(dir)) assert(lstatSync(dir).isDirectory())
      assert(lstatSync(file).isFile())
      const bytes = readFileSync(file)
      if (/\.(webp|svg)$/.test(name)) checkImage(arena ? name.slice(5) : name, bytes)
      if (arena) windBytes += bytes.length
      else if (area === 'prism') classicBytes += bytes.length
      files.set('modules/' + area + '/' + name, bytes)
    }
  }
  assert(classicBytes <= 7 * 1024 * 1024 && windBytes <= 16_100_000, '星炉资源超出预算')
  return files
}
