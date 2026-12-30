// Regenerate the three local menu portraits from the same meshes used in play.
// From frontend/: HUB_CHROMIUM=/usr/bin/chromium node tests/tidebound/outfits.mjs
import { writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { build } from 'esbuild'
import { chromium } from '@playwright/test'

const src = resolve(import.meta.dirname, '../../src/modules/tidebound')
const bundle = await build({
  write: false, bundle: true, format: 'iife', globalName: 'studio',
  stdin: { resolveDir: src, contents: "export * as T from 'three'; export { createRunner } from './figures'" }
})

function paint() {
  const { T, createRunner } = window.studio
  const tile = 320, ssaa = 2
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
  renderer.setSize(tile * ssaa, tile * ssaa, false)
  const scene = new T.Scene()
  const lens = new T.OrthographicCamera(-.29, .29, .29, -.29, .01, 20)
  lens.position.set(0, 1.61, 8)
  scene.add(new T.HemisphereLight(0xe2f9ff, 0xffdcbb, 1.56))
  for (const [colour, intensity, x, y, z] of [
    [0xffefd9, 2, -4, 5, 5], [0xffdb93, 2.66, 3, 3, -4], [0xc1eafa, .53, 4, 1, 5],
  ]) {
    const lamp = new T.DirectionalLight(colour, intensity)
    lamp.position.set(x, y, z)
    scene.add(lamp)
  }

  const sheet = document.createElement('canvas')
  sheet.width = 3 * tile
  sheet.height = tile
  const ctx = sheet.getContext('2d', { alpha: false })
  ctx.imageSmoothingQuality = 'high'
  const card = document.createElement('canvas')
  card.width = card.height = tile * ssaa
  const art = card.getContext('2d', { alpha: false })
  art.scale(ssaa, ssaa)

  const tones = [
    [-.35, '#f7e6bc', '#80b7ad'],
    [ .05, '#daf3d7', '#6db2b6'],
    [ .45, '#fbe6d6', '#afaaca'],
  ]
  for (const [index, [angle, centre, edge]] of tones.entries()) {
    const actor = createRunner(index)
    actor.pose(0, 'idle', 0, 0)
    actor.root.rotation.y = Math.PI + angle
    scene.add(actor.root)
    renderer.render(scene, lens)
    const glow = art.createRadialGradient(147, 113, 48, 160, 150, 235)
    glow.addColorStop(0, '#fff3d7')
    glow.addColorStop(.48, centre)
    glow.addColorStop(1, edge)
    art.fillStyle = glow
    art.fillRect(0, 0, tile, tile)
    art.strokeStyle = '#fff7dbcf'
    art.lineWidth = 1.4
    art.beginPath()
    art.arc(160, 155, 127, 0, Math.PI * 2)
    art.stroke()
    art.drawImage(renderer.domElement, 0, 0, tile, tile)
    ctx.drawImage(card, tile * index, 0, tile, tile)
    scene.remove(actor.root)
    actor.root.traverse(node => {
      if (!node.isMesh) return
      node.geometry.dispose()
      node.material.dispose()
    })
  }
  renderer.dispose()
  return sheet.toDataURL('image/webp', .95)
}

const browser = await chromium.launch({
  executablePath: process.env.HUB_CHROMIUM,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('console', event => { if (event.type() === 'error') errors.push(event.text()) })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const data = await page.evaluate(paint)
  if (errors.length) throw new Error(errors.join('\n'))
  if (!data.startsWith('data:image/webp;base64,')) throw new Error('WebP encoder unavailable')
  const output = join(src, 'outfits.webp')
  const bytes = Buffer.from(data.split(',')[1], 'base64')
  await writeFile(output, bytes)
  console.log(output, bytes.length, 'bytes')
} finally {
  await browser.close()
}
