// Donate page against `pnpm preview`: keyboard-only amounts, the link to GitHub Sponsors with the amount,
// and the supporters link. GitHub itself is never loaded.
// Usage: pnpm build && pnpm preview, then BASE_URL=http://127.0.0.1:8788 node tests/e2e/donate.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8788'
const sponsors = 'https://github.com/sponsors/Element-3-Labs'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage()
await page.addInitScript(() => localStorage.setItem('lithium-consent', 'declined'))
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.route('https://github.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'github' }))

await page.goto(base + '/donate/')
assert.equal(await page.getByRole('link', { name: 'See the supporters on GitHub' }).getAttribute('href'), sponsors)

// Keyboard only: focus the checked preset (25), move to "Other" with arrows, type, submit with Enter.
await page.locator('input[name="amount"]:checked').focus()
for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight')
assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('value')), 'other')
await page.keyboard.press('Tab')
assert.equal(await page.evaluate(() => document.activeElement?.id), 'custom')
await page.keyboard.type('0')
await page.keyboard.press('Enter')
await page.getByRole('alert').filter({ hasText: 'minimum donation is 1 dollar' }).waitFor()
console.log('• keyboard-only: an amount under 1 is refused inline')

await page.locator('#custom').fill('12.50')
await page.getByRole('button', { name: 'Continue on GitHub Sponsors' }).click()
await page.getByRole('alert').filter({ hasText: 'whole amount' }).waitFor()
assert.equal(await page.locator('#custom').getAttribute('aria-invalid'), 'true')
console.log('• cents and malformed amounts are caught')

await page.locator('#custom').fill('12')
await page.keyboard.press('Enter')
await page.waitForURL(/github\.com/)
const gh = new URL(page.url())
assert.equal(gh.origin + gh.pathname, sponsors + '/sponsorships')
assert.equal(gh.searchParams.get('amount'), '12')
assert.equal(gh.searchParams.get('frequency'), 'one-time')
console.log(`• opens GitHub Sponsors with the amount: ${gh.href}`)

// Without JavaScript the form still lands on GitHub with the chosen preset.
const plain = await browser.newPage({ javaScriptEnabled: false })
await plain.route('https://github.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'github' }))
await plain.goto(base + '/donate/')
await plain.locator('input[name="amount"][value="10"]').check({ force: true })
await plain.getByRole('button', { name: 'Continue on GitHub Sponsors' }).click()
await plain.waitForURL(/github\.com/)
assert.deepEqual(Object.fromEntries(new URL(plain.url()).searchParams), { frequency: 'one-time', amount: '10' })
console.log('• without JavaScript, the chosen preset still reaches GitHub')

assert.deepEqual(errors, [])
await browser.close()
