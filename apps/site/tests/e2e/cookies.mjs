// Cookie banner: shown once, Decline persists across reloads, "Cookie settings" reopens it with focus,
// and an optional script only runs after Accept.
// Usage: pnpm build && BASE_URL=http://localhost:4399 node tests/e2e/cookies.mjs  (serve dist/ first)
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:4399'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage()
const banner = page.getByRole('region', { name: 'Cookie choice' })

await page.goto(base + '/')
await banner.waitFor()
console.log('• banner shows on a first visit')

await banner.getByRole('button', { name: 'Decline' }).click()
await page.reload()
assert.equal(await banner.isVisible(), false)
console.log('• Decline is remembered after a reload')

await page.getByRole('button', { name: 'Cookie settings' }).click()
await banner.waitFor()
assert.equal(await page.evaluate(() => document.activeElement?.id), 'cookie-banner')
console.log('• Cookie settings reopens the banner with focus on it')

// An optional script must stay inert until Accept.
const optional = () => page.evaluate(() => {
  const s = document.createElement('script')
  s.type = 'text/plain'
  s.dataset.consent = ''
  s.text = 'window.optionalRan = true'
  document.body.append(s)
})
await page.reload()
await optional()
assert.equal(await page.evaluate(() => window.optionalRan), undefined)
await page.getByRole('button', { name: 'Cookie settings' }).click()
await banner.getByRole('button', { name: 'Accept' }).click()
assert.equal(await page.evaluate(() => window.optionalRan), true)
console.log('• optional scripts run only after Accept')

await browser.close()
