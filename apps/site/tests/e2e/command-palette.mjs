// The command palette: ⌘K / Ctrl+K and "/" open it, typing finds pages and API endpoints, Enter goes
// there, Escape gives focus back, the header's Search button on a phone, and an action that opens the
// feedback dialog (closed again, never sent).
// Usage: pnpm build, serve dist (e.g. wrangler pages dev dist --port 8788), or `pnpm dev`, then BASE_URL=… node tests/e2e/command-palette.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8788'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await context.addInitScript(() => localStorage.setItem('lithium-consent', 'declined'))
// The feedback form's robot check: not loaded, so nothing leaves for Cloudflare.
await context.route((url) => url.host === 'challenges.cloudflare.com', (route) => route.abort())
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

const palette = page.locator('#palette')
const input = page.getByRole('combobox', { name: /Search pages/ })
const focused = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName)
const activeOption = () => page.evaluate(() => {
  const id = document.getElementById('palette-input')?.getAttribute('aria-activedescendant')
  return id ? document.getElementById(id)?.textContent ?? '' : ''
})

await page.goto(base + '/')
await page.keyboard.press('ControlOrMeta+k')
await palette.waitFor()
assert.equal(await focused(), 'palette-input')
await page.getByRole('option', { name: /^Download Lithium/ }).waitFor()
await page.getByRole('option', { name: /^REST API/ }).waitFor()
console.log('• ⌘K opens it, the field focused, with suggestions')

await input.fill('subsonic')
await page.getByRole('option', { name: /^Music apps/ }).waitFor()
await page.keyboard.press('Enter')
await page.waitForURL(/\/docs\/music-apps\/$/)
console.log('• "subsonic" finds Music apps, and Enter goes there')

await page.locator('body').click({ position: { x: 5, y: 600 } })
await page.keyboard.press('/')
await palette.waitFor()
await input.fill('list users')
await page.getByRole('option', { name: /All accounts.*\/users/ }).waitFor()
assert.match(await activeOption(), /All accounts/)
await page.keyboard.press('ArrowDown')
await page.keyboard.press('ArrowUp')
assert.match(await activeOption(), /All accounts/)
await page.keyboard.press('Enter')
await page.waitForURL(/\/docs\/api\/users\/#list_users$/)
await page.waitForFunction(() => {
  const top = document.getElementById('list_users')?.getBoundingClientRect().top ?? -1
  return top >= 0 && top < 200
})
console.log('• "/" opens it; "list users" finds the endpoint, and Enter lands on its anchor')

const search = page.getByRole('button', { name: 'Search', exact: true }).first()
// The header slid away after the jump; focusing its button brings it back.
await search.focus()
await page.keyboard.press('Enter')
await palette.waitFor()
await page.getByRole('group', { name: 'Recent' }).getByRole('option', { name: /All accounts/ }).waitFor()
await page.keyboard.press('Tab')
await page.keyboard.press('Tab')
assert.equal(await focused(), 'palette-input', 'Tab stays in the dialog')
await page.keyboard.press('Escape')
await palette.waitFor({ state: 'hidden' })
assert.equal(await search.evaluate((b) => b === document.activeElement), true)
console.log('• recent picks come first; Tab stays inside; Escape closes it and focus returns to the Search button')

await page.keyboard.press('ControlOrMeta+k')
await input.fill('zzqqxx')
await page.getByText('No results for “zzqqxx”').waitFor()
await page.getByRole('option', { name: /^Documentation/ }).waitFor()
await page.keyboard.press('Escape')
console.log('• no match shows "No results" and a way to the documentation')

await page.setViewportSize({ width: 375, height: 800 })
await page.goto(base + '/features/')
const phoneSearch = page.locator('header').getByRole('button', { name: 'Search', exact: true }).filter({ visible: true })
await phoneSearch.click()
await palette.waitFor()
const box = await palette.evaluate((d) => [d.offsetWidth, d.offsetHeight])
assert.deepEqual(box, [375, 800], 'a full-screen sheet')
await input.fill('requ')
await page.getByRole('option', { name: /^Request a feature/ }).waitFor()
assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'no sideways scroll')
console.log('• on a phone, the header button opens a full-screen sheet, no sideways scroll')

await input.fill('request a feature')
await page.keyboard.press('Enter')
const feedback = page.locator('#feedback')
await feedback.getByRole('heading', { name: 'Request a feature' }).waitFor()
assert.equal(await palette.isVisible(), false)
await feedback.getByRole('button', { name: 'Close' }).first().click()
await feedback.waitFor({ state: 'hidden' })
console.log('• "Request a feature" opens the feedback dialog (closed without sending)')

assert.deepEqual(errors, [])
await browser.close()
