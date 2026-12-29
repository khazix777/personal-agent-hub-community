import assert from 'node:assert/strict'

// Run in Chromium with WebGL and a synthetic report only. The caller owns
// sign-in, the outer frame and network observation across account changes.
export async function verifyAtlas(page, frame, report) {
  const button = name => frame.getByRole('button', { name, exact: true })
  const scene = frame.locator('.atlas-scene')
  const camera = () => scene.getAttribute('data-camera')
  const waitForChange = before => frame.locator(`.atlas-scene:not([data-camera="${before}"])`).waitFor()
  await frame.locator('.atlas-scene[data-mode="3d"][data-space="true"]').waitFor()
  assert.equal((await frame.owner().getAttribute('sandbox'))?.trim(), 'allow-scripts')
  assert.equal(await frame.locator('form,iframe,script[src],a[href]').count(), 0)
  const isolation = await scene.evaluate(() => {
    function blocked(read) {
      try { read() } catch (error) { return error.name === 'SecurityError' }
      return false
    }
    const noDatabase = blocked(() => {
      const request = indexedDB.open('atlas-empty')
      request.onupgradeneeded = () => request.transaction.abort()
    })
    return [
      window.origin, blocked(() => localStorage), blocked(() => sessionStorage),
      blocked(() => document.cookie), noDatabase,
    ]
  })
  assert.deepEqual(isolation, ['null', true, true, true, true])

  // A constant inert data URI exercises connect-src without sending a
  // request to any server, even in a build with a broken policy.
  const denied = await scene.evaluate(async () => {
    const violation = new Promise(resolve => {
      document.addEventListener('securitypolicyviolation', event => {
        if (event.effectiveDirective === 'connect-src' && event.disposition === 'enforce') resolve(true)
      }, { once: true })
      setTimeout(() => resolve(false), 2500)
    })
    try { await fetch('data:text/plain,offline') } catch { return violation }
    return false
  })
  assert(denied)
  if (await button('关闭动画').isVisible()) await button('关闭动画').click()
  await frame.locator('.atlas-scene[data-motion="off"][data-camera*=","]').waitFor()
  const original = await camera()
  await scene.evaluate(el => {
    el.addEventListener('contextmenu', event => {
      queueMicrotask(() => { el.dataset.nativeMenu = String(!event.defaultPrevented) })
    }, { once: true })
  })
  const area = await scene.boundingBox()
  assert(area)
  await page.mouse.move(area.x + 18, area.y + 22)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(area.x + 92, area.y + 50, { steps: 4 })
  await page.mouse.up({ button: 'right' })
  await frame.locator('[data-native-menu="true"]').waitFor()
  assert.equal(await camera(), original)
  await button('自由飞行').click()
  await frame.locator('.atlas-scene[data-flight="true"]').waitFor()
  await waitForChange(original)
  const airborne = await camera()
  await page.keyboard.down('w')
  try { await waitForChange(airborne) } finally { await page.keyboard.up('w') }
  await button('六向视图').click()
  await button('朝向上方').click()
  await frame.locator('.atlas-scene[data-camera*=",-1.571,"]').waitFor()
  await page.keyboard.press('Escape')
  await frame.locator('.atlas-scene[data-flight="false"]').waitFor()
  await button('只看任务路径').click()
  for (let step = 1; step < 6; step++) await button('下一步').click()
  await frame.getByText('test_after_success · L33–34').waitFor()
  await button('2D').click()
  await frame.locator('.atlas-scene[data-mode="2d"]').waitFor()
  await button('3D').click()
  await frame.locator('.atlas-scene[data-mode="3d"]').waitFor()

  const picker = frame.locator('input[type=file]')
  async function openImport() {
    await button('导入扫描').click()
    assert(await picker.isDisabled())
    await frame.getByRole('checkbox').check()
  }
  async function choose(buffer, name = 'example.json') {
    await picker.setInputFiles({ name, mimeType: 'application/json', buffer })
    await picker.waitFor({ state: 'attached' })
    assert.equal(await picker.inputValue(), '')
  }
  await openImport()
  const invalid = JSON.parse(report)
  invalid.nodes[0].path = '../outside'
  for (const [data, name, message] of [
    [Buffer.from(JSON.stringify(invalid)), 'invalid.json', '无法读取'],
    [Buffer.from('{"version":"atlas/1",' + report.toString().trim().slice(1)), 'duplicate.json', '无法读取'],
    [Buffer.from('['.repeat(50000)), 'depth.json', '无法读取'],
    [Buffer.alloc(8 * 1024 * 1024 + 1), 'large.json', '8 MiB'],
    [report, 'wrong.txt', '.json'],
  ]) {
    await choose(data, name)
    await frame.getByRole('alert').filter({ hasText: message }).waitFor()
    assert(await picker.isEnabled())
  }

  const untrusted = JSON.parse(report)
  const marker = '<img data-atlas-probe src="data:,blocked">'
  untrusted.task += ' ' + marker
  const node = untrusted.nodes.find(item => item.name === 'list_cards')
  node.after.code += ' # ' + marker
  await choose(Buffer.from(JSON.stringify(untrusted)))
  await button('清除并返回示例').waitFor()
  await button('工程问答').click()
  await frame.locator('.dialogue .question').filter({ hasText: marker }).waitFor()
  await frame.locator('.dialogue article').filter({ hasText: 'list_cards' }).first().locator('.ref').first().click()
  await button('对比').click()
  await frame.locator('.snippet.after:visible code').filter({ hasText: marker }).first().waitFor()
  assert.equal(await frame.locator('[data-atlas-probe]').count(), 0)
  await button('清除并返回示例').click()
  assert.equal(await frame.locator('body').evaluate((el, text) => el.innerHTML.includes(text), 'data-atlas-probe'), false)

  await openImport()
  await choose(report)
  await button('清除并返回示例').waitFor()
  const task = JSON.parse(report).task
  assert.equal(await frame.locator('#task').inputValue(), task)
  await button('定位任务').click()
  await button('工程问答').click()
  await frame.locator('.dialogue article .ref').first().waitFor()
  const follow = frame.getByLabel('继续追问')
  const question = frame.locator('.dialogue .question')
  const earlier = await camera()
  const before = await frame.locator('.dialogue .journal').innerText()
  await follow.focus()
  await follow.press('w')
  // Synthetic event routing only. Native OS input method behaviour may differ.
  await follow.evaluate(el => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    el.value = '只看尚未验证'
    el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  })
  assert.equal(await frame.locator('.dialogue .journal').innerText(), before)
  assert.equal(await camera(), earlier)
  await follow.press('Enter')
  await frame.locator('.dialogue .meta b').filter({ hasText: '待验证' }).waitFor()
  assert.equal(await question.innerText(), '只看尚未验证')
  assert.equal(await frame.locator('.dialogue .thread li').count(), 1)
  await button('回退').click()
  await question.filter({ hasText: task }).waitFor()
  await frame.locator('.dialogue .plan summary').click()
  const list = frame.getByLabel('本机工作记录')
  await list.focus()
  assert(await list.evaluate(el => el.readOnly && el.selectionStart === 0 &&
    el.selectionEnd === el.value.length && el.value.includes('service/cards.py')))
  await frame.locator('.dialogue article .ref').first().click()
  await frame.locator('.cited').first().waitFor()
  await button('对比').click()
  await frame.locator('.snippet.before:visible .changed').first().waitFor()
  await frame.locator('.snippet.after:visible .changed').first().waitFor()
  await button('工程问答').click()
  await question.filter({ hasText: task }).waitFor()
}
