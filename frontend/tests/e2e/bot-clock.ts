import { expect, type Page } from '@playwright/test'

// Gameplay integration tests can advance each real presentation timer without sleeping.
export async function finishBotTurns(page: Page) {
  await expect(page.locator('.poker .loading')).toHaveCount(0)
  const thinker = page.locator('.turn-notice strong')
  for (let step = 0; step < 100 && await thinker.count(); step++) {
    await page.clock.fastForward(1500)
  }
  await expect(thinker).toHaveCount(0)
}
