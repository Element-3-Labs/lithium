// "Request a feature" and "Declare an issue": keyboard opening, validation, sending, focus returning.
// Valid sends are answered by the script (the local mailer would send real email); validation hits the endpoint.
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
assert.equal(await dialog.getByRole('checkbox', { name: 'Post it on GitHub' }).isChecked(), true)
await dialog.getByRole('checkbox', { name: 'Post it on GitHub' }).focus()
await page.keyboard.press('Space')
assert.equal(await dialog.getByRole('checkbox', { name: 'Post it on GitHub' }).isChecked(), false)
assert.equal(await dialog.locator('#fb-github-note').textContent(), 'Only the team will see it.')
// Valid messages are answered here as lithium.stream would: the local mailer would send real email.
let posted
let answer = { ok: true }
await page.route('**/api/feedback', (route) => {
  posted = JSON.parse(route.request().postData())
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) })
})
await dialog.getByRole('button', { name: 'Send' }).click()
await dialog.getByText('Thanks, it reached the team').waitFor()
assert.equal(posted.github, false)
assert.equal(await dialog.getByRole('link', { name: /Follow it on GitHub/ }).isVisible(), false)
await page.keyboard.press('Enter') // focus is on Close
assert.equal(await dialog.isVisible(), false)
await page.waitForFunction(() => document.activeElement?.getAttribute('aria-controls') === 'feedback-list', null, { timeout: 2000 })
console.log('• a feature request is sent, kept off GitHub with Space; closing returns focus to the Feedback menu')

await page.locator('footer').getByRole('button', { name: 'Declare an issue' }).click()
await page.getByRole('dialog', { name: 'Declare an issue' }).waitFor()
assert.equal(await dialog.getByLabel('Title').isVisible(), false)
assert.equal(await dialog.getByText('No private data is published online.').isVisible(), true)
await page.keyboard.press('Escape')
assert.equal(await dialog.isVisible(), false)
console.log('• “Declare an issue” shows its own fields; Escape closes it')

// The footer's button scrolled the page down; the header's menu is at the top.
await page.evaluate(() => window.scrollTo(0, 0))
await menu.click()
await page.locator('#feedback-list').getByRole('button', { name: /^Declare an issue/ }).click()
await page.unroute('**/api/feedback')
await token()
await dialog.getByLabel('What happened?').fill('The player stops after 10 minutes.')
await dialog.getByRole('button', { name: 'Send' }).click()
await dialog.getByRole('alert').filter({ hasText: 'where it happened' }).waitFor()
await dialog.getByLabel('Where?').selectOption('LG TV')
assert.equal(await dialog.getByRole('checkbox', { name: 'Post it on GitHub' }).isChecked(), true, 'the box is ticked again on reopening')
assert.match(await dialog.locator('#fb-github-note').textContent(), /where and which version become a public GitHub issue/)
// This time lithium.stream opens issue #42.
const issueUrl = 'https://github.com/Element-3-Labs/lithium/issues/42'
answer = { ok: true, issue: { number: 42, url: issueUrl } }
await page.route('**/api/feedback', (route) => {
  posted = JSON.parse(route.request().postData())
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) })
})
await dialog.getByRole('button', { name: 'Send' }).click()
await dialog.getByText('Thanks, it reached the team').waitFor()
assert.equal(posted.github, true)
assert.equal(await dialog.getByRole('link', { name: 'Follow it on GitHub: #42' }).getAttribute('href'), issueUrl)
console.log('• an issue needs a platform, then is sent to GitHub and links to the issue')

assert.deepEqual(errors, [])
await browser.close()
