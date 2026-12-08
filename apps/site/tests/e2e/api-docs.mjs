// The API reference: the overview's feature cards, the sidebar's endpoints, an endpoint's curl copied
// with "Your server" filled in, the old reference's links, and the sidebar on a phone.
// Usage: pnpm build, serve dist (e.g. wrangler pages dev dist --port 8788), then BASE_URL=… node tests/e2e/api-docs.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8788'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })
await context.addInitScript(() => localStorage.setItem('lithium-consent', 'declined'))
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.goto(base + '/docs/api/#server=192.168.1.10')
await page.getByRole('heading', { name: 'Endpoints by feature' }).waitFor()
const cards = page.locator('[data-feature-card]')
assert.ok((await cards.count()) >= 15, 'a card per feature')
await page.getByRole('link', { name: /^Libraries \d+ endpoints/ }).click()
await page.waitForURL(/\/docs\/api\/libraries\/$/)
await page.getByRole('heading', { level: 1, name: 'Libraries' }).waitFor()
console.log('• the overview lists the features as cards, and a card opens its page')

const nav = page.getByRole('navigation', { name: 'API reference' })
assert.equal(await nav.getByRole('link', { name: /^All \d+ endpoints$/ }).getAttribute('aria-current'), 'page')
const items = nav.locator('details', { hasText: 'Browsing & search' })
assert.equal(await items.evaluate((d) => d.open), false)
await items.locator('summary').focus()
await page.keyboard.press('Enter')
assert.equal(await items.evaluate((d) => d.open), true)
await items.getByRole('link', { name: /GET\s*\/items\/\{id\}$/ }).click()
await page.waitForURL(/\/docs\/api\/items\/#get_item$/)
const section = page.locator('section#get_item')
const top = await section.evaluate((el) => el.getBoundingClientRect().top)
assert.ok(top >= 0 && top < 200, `the endpoint lands near the top (${top}px)`)
assert.equal(await nav.locator('a[href="/docs/api/items/#get_item"]').getAttribute('aria-current'), 'location')
console.log('• the sidebar opens a feature with the keyboard, jumps to an endpoint, and marks it')

assert.match(await section.textContent(), /Scope: Read/)
await section.getByRole('button', { name: /Copy the curl command/ }).click()
await section.getByRole('button', { name: /Copy the curl command/ }).filter({ hasText: 'Copied' }).waitFor()
const copied = await page.evaluate(() => navigator.clipboard.readText())
assert.match(copied, /^curl "http:\/\/192\.168\.1\.10:8730\/api\/v1\/items\/1"/)
assert.match(copied, /Authorization: Bearer lit_…/)
console.log('• the curl command copies with the server filled in')

await page.goto(base + '/docs/api/reference/#list_users')
await page.waitForURL(/\/docs\/api\/users\/#list_users$/)
console.log('• an old reference link goes to its endpoint')

await page.setViewportSize({ width: 375, height: 800 })
await page.goto(base + '/docs/api/playback/')
const menu = page.locator('details.docs-nav')
assert.equal(await menu.evaluate((d) => d.open), false)
await menu.locator('summary').first().click()
await menu.getByRole('navigation', { name: 'API reference' }).locator('summary', { hasText: 'Playlists' }).click()
await menu.getByRole('link', { name: /POST\s*\/playlists$/ }).click()
await page.waitForURL(/\/docs\/api\/playlists\/#create_playlist$/)
assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'no sideways scroll')
console.log('• on a phone, the sidebar folds into a menu that still reaches every endpoint')

assert.deepEqual(errors, [])
await browser.close()
