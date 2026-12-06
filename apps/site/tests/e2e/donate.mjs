// Donate page against `wrangler pages dev` (the board reads Open Collective's public API):
// keyboard-only amounts, the link to Open Collective, and the "board couldn't load" state.
// Usage: pnpm build && pnpm preview, then BASE_URL=http://127.0.0.1:8788 node tests/e2e/donate.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8788'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage()
await page.addInitScript(() => localStorage.setItem('lithium-consent', 'declined'))
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.goto(base + '/donate/')
await page.waitForFunction(() => !document.getElementById('board-status')?.textContent?.startsWith('Loading'))
console.log(`• board lists ${await page.locator('#board-list li').count()} supporters; ${await page.locator('#board-anonymous').textContent() || 'no anonymous line'}`)

// Keyboard only: focus the checked preset (25), move to "Other" with arrows, type, submit with Enter.
await page.locator('input[name="preset"]:checked').focus()
for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight')
assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('value')), 'other')
await page.keyboard.press('Tab')
assert.equal(await page.evaluate(() => document.activeElement?.id), 'custom')
await page.keyboard.type('0.50')
await page.keyboard.press('Enter')
await page.getByRole('alert').filter({ hasText: 'minimum donation is 1.00' }).waitFor()
console.log('• keyboard-only: an amount under 1.00 is refused inline')

await page.locator('#custom').fill('abc')
await page.getByRole('button', { name: 'Continue on Open Collective' }).click()
await page.getByRole('alert').filter({ hasText: 'Enter an amount' }).waitFor()
assert.equal(await page.locator('#custom').getAttribute('aria-invalid'), 'true')
console.log('• a malformed amount is caught')

// Open Collective itself is never loaded: the request is answered here.
await page.route('https://opencollective.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'oc' }))
await page.locator('#custom').fill('12,50')
await page.keyboard.press('Enter')
await page.waitForURL(/opencollective\.com/)
const oc = new URL(page.url())
assert.equal(oc.pathname, '/lithium-stream/donate')
assert.equal(oc.searchParams.get('amount'), '12.5')
assert.equal(oc.searchParams.get('interval'), 'oneTime')
assert.equal(oc.searchParams.get('redirect'), base + '/donate/thanks/')
console.log(`• opens Open Collective with the amount: ${oc.href}`)
await page.goto(base + '/donate/')

await page.route('**/api/board', (r) => r.fulfill({ status: 500, body: 'down' }))
await page.reload()
await page.getByRole('status').filter({ hasText: 'couldn’t load' }).waitFor()
assert.equal(await page.getByRole('button', { name: 'Continue on Open Collective' }).isEnabled(), true)
console.log('• board failure is reported and the form still works')

assert.deepEqual(errors, [])
await browser.close()
