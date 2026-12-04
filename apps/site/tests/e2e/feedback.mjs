// "Request a feature" and "Declare an issue": keyboard opening, validation, sending, focus returning.
// Usage: pnpm build, then wrangler pages dev dist --port 8788 with TURNSTILE_SECRET set to Cloudflare's
// always-pass test secret in .dev.vars, then BASE_URL=http://127.0.0.1:8788 node tests/e2e/feedback.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8788'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
await page.addInitScript(() => localStorage.setItem('lithium-consent', 'declined'))
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const dialog = page.locator('dialog#feedback')
const token = () => page.waitForFunction(() => document.querySelector('[name="cf-turnstile-response"]')?.value, null, { timeout: 20000 })

await page.goto(base + '/')
// From the header's Feedback menu, with the keyboard.
const menu = page.getByRole('button', { name: 'Feedback' })
await menu.focus()
await page.keyboard.press('Enter')
await page.locator('#feedback-list').getByRole('button', { name: /^Request a feature/ }).focus()
await page.keyboard.press('Enter')
await dialog.waitFor()
assert.equal(await page.locator('#feedback-list').isVisible(), false)
assert.equal(await page.getByRole('dialog', { name: 'Request a feature' }).count(), 1)
console.log('• Feedback › Request a feature opens the dialog (named after it) and closes the menu')

await token()
await dialog.getByRole('button', { name: 'Send' }).click()
await dialog.getByRole('alert').filter({ hasText: 'short title' }).waitFor()
console.log('• sending it empty asks for a title')

await dialog.getByLabel('Title').fill('Lyrics while a song plays')
await dialog.getByLabel('What would it do for you?').fill('Show the lyrics\nof the current song.')
await dialog.getByLabel(/Your email/).fill('mia@example.org')
await dialog.getByRole('button', { name: 'Send' }).click()
await dialog.getByText('Thanks, it reached the team').waitFor()
await page.keyboard.press('Enter') // focus is on Close
assert.equal(await dialog.isVisible(), false)
await page.waitForFunction(() => document.activeElement?.getAttribute('aria-controls') === 'feedback-list', null, { timeout: 2000 })
console.log('• a feature request is sent; closing returns focus to the Feedback menu')

await page.locator('footer').getByRole('button', { name: 'Declare an issue' }).click()
await page.getByRole('dialog', { name: 'Declare an issue' }).waitFor()
assert.equal(await dialog.getByLabel('Title').isVisible(), false)
await page.keyboard.press('Escape')
assert.equal(await dialog.isVisible(), false)
console.log('• “Declare an issue” shows its own fields; Escape closes it')

await menu.click()
await page.locator('#feedback-list').getByRole('button', { name: /^Declare an issue/ }).click()
await token()
await dialog.getByLabel('What happened?').fill('The player stops after 10 minutes.')
await dialog.getByRole('button', { name: 'Send' }).click()
await dialog.getByRole('alert').filter({ hasText: 'where it happened' }).waitFor()
await dialog.getByLabel('Where?').selectOption('LG TV')
await dialog.getByRole('button', { name: 'Send' }).click()
await dialog.getByText('Thanks, it reached the team').waitFor()
console.log('• an issue needs a platform, then is sent')

assert.deepEqual(errors, [])
await browser.close()
