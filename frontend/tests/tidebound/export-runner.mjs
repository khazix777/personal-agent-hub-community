// From frontend/: node --experimental-strip-types tests/tidebound/export-runner.mjs
// Authoring only. No generated file or Blender installation is needed at runtime.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AnimationMixer, LoopOnce, Matrix4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createRunner } from '../../src/modules/tidebound/figures.ts'

const cache = fileURLToPath(new URL('../../../.cache/tide/', import.meta.url))
const bake = fileURLToPath(new URL('./bake_runner.py', import.meta.url))
const output = join(cache, 'Tidebound-Lanxiao.glb')
mkdirSync(cache, { recursive: true })

const actor = createRunner(0)
const skin = actor.root.children[0]
assert.ok(skin.isSkinnedMesh)
const { geometry, skeleton } = skin
const names = [
  'Hips', 'Spine', 'Head', 'Ponytail', 'PonytailTip',
  'Ribbon_L', 'RibbonTip_L', 'Ribbon_R', 'RibbonTip_R',
  ...['L','R'].flatMap(side => ['Thigh','Shin','Foot','UpperArm','Forearm'].map(x => x + '_' + side))
]
const bones = skeleton.bones.map((bone, i) => ({
  name: bone.name || (names.length === skeleton.bones.length ? names[i] : 'Joint_' + i),
  parent: skeleton.bones.indexOf(bone.parent),
  inverse: skeleton.boneInverses[i].toArray()
}))
const fps = 60
function sample(name, action, count, direction = 0) {
  const frames = []
  for (let i = 0; i <= count; i++) {
    // Exactly one stride for the loop. The other actions run in place,
    // except the same vertical arc applied by the game during a jump.
    const u = i / count
    const t = action === 'run' ? (u % 1) * 2 / 3.65 : i / fps
    actor.pose(t, action, u, direction)
    actor.root.position.y = action === 'jump' ? 6 * u * (1 - u) : 0
    actor.root.updateMatrixWorld(true)
    frames.push(skeleton.bones.map(b => b.matrixWorld.toArray()))
  }
  return { name, frames }
}
// Blender orders actions alphabetically. Make Run the default preview.
const clips = [
  sample('01_Run', 'run', 33), sample('02_Jump', 'jump', 54), sample('03_Slide', 'slide', 52),
  sample('04_TurnLeft', 'turn', 36, -1), sample('05_TurnRight', 'turn', 36, 1),
  sample('06_Stumble', 'stumble', 34), sample('07_Caught', 'caught', 41)
]
const attributes = Object.fromEntries(['position', 'color', 'skinWeight', 'skinIndex'].map(key =>
  [key, Array.from(geometry.getAttribute(key).array)]))
writeFileSync(join(cache, 'runner-source.json'), JSON.stringify({
  ...attributes, indices: Array.from(geometry.index.array), fps, bones, clips
}))
const result = spawnSync(process.env.BLENDER || 'blender', [
  '--background', '--factory-startup', '--disable-autoexec', '--threads', '2',
  '--python-exit-code', '1', '--python', bake
], {
  cwd: cache, stdio: 'inherit',
  env: { ...process.env, HOME: cache, TMPDIR: cache, TMP: cache, TEMP: cache,
    XDG_CONFIG_HOME: cache, XDG_DATA_HOME: cache, XDG_CACHE_HOME: cache, PYTHONDONTWRITEBYTECODE: '1' }
})
if (result.error) throw result.error
assert.equal(result.status, 0, 'Blender bake failed')

// Load the delivered GLB with a separate reader. Blender can reorder vertices
// and joints; compare skin matrices by name, not order or bone orientation.
const bytes = readFileSync(output)
const { scene, animations } = await new GLTFLoader().parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')
let model
scene.traverse(obj => { if (obj.isSkinnedMesh) model = obj })
assert.equal(model?.skeleton.bones.length, bones.length)
assert.equal(model.geometry.index.count, geometry.index.count)
assert.ok(model.geometry.hasAttribute('color') && model.material.vertexColors)
const weights = model.geometry.attributes.skinWeight
for (let i = 0; i < weights.count; i++) {
  assert.ok(Math.abs(weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i) - 1) < .001)
}
// Compare attributes independently of any exporter vertex/joint reordering.
function vertices(g, labels) {
  const { position, color, skinWeight, skinIndex } = g.attributes
  return Array.from({ length: position.count }, (_, i) => {
    const channels = []
    for (const attr of [position, color]) {
      for (let k = 0; k < 3; k++) channels.push(Math.round(attr.getComponent(i, k) * 100000))
    }
    const influences = []
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k)
      if (w) influences.push(labels[skinIndex.getComponent(i, k)].name + '=' + Math.round(w * 100000))
    }
    return channels.join('/') + ':' + influences.sort().join('/')
  }).sort()
}
const before = vertices(geometry, bones), after = vertices(model.geometry, model.skeleton.bones)
assert.equal(after.length, before.length)
assert.ok(before.every((signature, i) => signature === after[i]), 'Position, color or weights changed')
assert.equal(animations.length, clips.length)
assert.equal(animations[0].name, clips[0].name)
let maxError = 0
const expected = new Matrix4(), actual = new Matrix4(), inverse = new Matrix4()
for (const clip of clips) {
  const anim = animations.find(a => a.name === clip.name)
  assert.ok(anim, 'Missing ' + clip.name + ' in ' + animations.map(a => a.name))
  assert.ok(Math.abs(anim.duration - (clip.frames.length - 1) / fps) < .001)
  const mixer = new AnimationMixer(scene)
  const action = mixer.clipAction(anim).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  for (const [k, frame] of clip.frames.entries()) {
    mixer.setTime(k / fps)
    scene.updateMatrixWorld(true)
    for (const [j, bone] of model.skeleton.bones.entries()) {
      const i = bones.findIndex(b => b.name === bone.name)
      assert.ok(i >= 0, 'Unexpected joint ' + bone.name)
      expected.fromArray(frame[i]).multiply(inverse.fromArray(bones[i].inverse))
      actual.multiplyMatrices(bone.matrixWorld, model.skeleton.boneInverses[j])
      for (let n = 0; n < 16; n++) maxError = Math.max(maxError, Math.abs(actual.elements[n] - expected.elements[n]))
    }
  }
  mixer.stopAllAction()
  assert.ok(maxError < .0005, clip.name + ' skin matrix error ' + maxError)
}
console.log(JSON.stringify({ output, bytes: bytes.length, vertices: weights.count,
  triangles: geometry.index.count / 3, bones: bones.length, clips: animations.map(a => a.name),
  sampledFrames: clips.reduce((n, clip) => n + clip.frames.length, 0), maxError }))
