// Donate page against `pnpm preview`: keyboard-only amounts and frequency, the link to GitHub Sponsors,
// and the supporters board (with /api/board mocked). GitHub itself is never loaded.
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

const board = {
  supporters: [
    { name: 'Big Fan', login: 'big', avatar: 'https://avatars.githubusercontent.com/u/1?v=4', url: 'https://github.com/big' },
    { name: 'Small Fan', login: 'small', avatar: 'https://avatars.githubusercontent.com/u/2?v=4', url: 'https://github.com/small' },
  ],
  private: 3,
}
await page.route('**/api/board', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(board) }))
await page.route('https://avatars.githubusercontent.com/**', (r) => r.fulfill({ status: 404 }))

await page.goto(base + '/donate/')
assert.equal(await page.getByRole('link', { name: 'Lithium on GitHub Sponsors' }).getAttribute('href'), sponsors)
const names = page.locator('#board-list li')
await names.first().waitFor()
assert.deepEqual(await names.allTextContents(), ['Big Fan', 'Small Fan'])
assert.equal(await names.first().locator('a').getAttribute('href'), 'https://github.com/big')
assert.match(await page.locator('#board-private').textContent(), /And 3 private supporters/)
assert.doesNotMatch(await page.locator('#board').textContent(), /\$|\d+\s*USD/)
console.log('• the board lists supporters in order, counts the private ones, shows no amount')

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

// Monthly, keyboard only: arrow from "One time" to "Monthly", then submit the preset.
await page.goto(base + '/donate/')
await page.locator('input[name="frequency"]:checked').focus()
await page.keyboard.press('ArrowRight')
assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('value')), 'recurring')
assert.equal(await page.locator('#monthly-hint').isVisible(), true)
await page.keyboard.press('Enter')
await page.waitForURL(/github\.com/)
assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), { frequency: 'recurring', amount: '25' })
console.log('• monthly reaches GitHub as frequency=recurring')

// The board's error state.
const down = await browser.newPage()
await down.route('**/api/board', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"x"}' }))
await down.goto(base + '/donate/')
await down.getByRole('status').filter({ hasText: 'isn’t available right now' }).waitFor()
console.log('• the board says so when GitHub is unreachable')

// Without JavaScript the form still lands on GitHub with the chosen preset.
const plain = await browser.newPage({ javaScriptEnabled: false })
await plain.route('https://github.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'github' }))
await plain.goto(base + '/donate/')
await plain.locator('input[name="amount"][value="10"]').check({ force: true })
await plain.locator('input[name="frequency"][value="recurring"]').check({ force: true })
await plain.getByRole('button', { name: 'Continue on GitHub Sponsors' }).click()
await plain.waitForURL(/github\.com/)
assert.deepEqual(Object.fromEntries(new URL(plain.url()).searchParams), { frequency: 'recurring', amount: '10' })
console.log('• without JavaScript, the chosen preset still reaches GitHub')

assert.deepEqual(errors, [])
await browser.close()
