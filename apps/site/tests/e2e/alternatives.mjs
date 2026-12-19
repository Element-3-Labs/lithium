// Alternatives pages against `pnpm preview`: reached from Compare with the keyboard, the tool named,
// Download opens the Download page, no sideways scroll at phone width.
// Usage: pnpm build && pnpm preview, then BASE_URL=http://127.0.0.1:8788 node tests/e2e/alternatives.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8788'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []

for (const [width, height] of [[1440, 900], [375, 800]]) {
  const page = await browser.newPage({ viewport: { width, height } })
  await page.addInitScript(() => localStorage.setItem('lithium-consent', 'declined'))
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base + '/compare/')

  // Keyboard only: Tab until the Plex alternative link has focus, then Enter.
  const target = page.getByRole('link', { name: 'A free, open-source Plex alternative' })
  for (let i = 0; i < 200 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
  assert.ok(await target.evaluate((el) => el === document.activeElement), 'the Plex link is reachable with Tab')
  await page.keyboard.press('Enter')
  await page.waitForURL('**/alternatives/plex/')
  assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), 'A free, open-source Plex alternative')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `no sideways scroll at ${width}px`)
  console.log(`• ${width}px: Compare → Plex alternative with the keyboard, no sideways scroll`)

  // Every other comparison is one link away.
  for (const name of ['A Jellyfin alternative with monitoring and downloads built in', 'A media server for your NAS']) {
    assert.ok(await page.getByRole('link', { name }).isVisible(), name)
  }

  await page.locator('main').getByRole('link', { name: 'Download Lithium' }).click()
  await page.waitForURL('**/download/')
  console.log(`• ${width}px: Download Lithium opens the Download page`)
  await page.close()
}

await browser.close()
assert.deepEqual(errors, [])
console.log('✓ alternatives')
