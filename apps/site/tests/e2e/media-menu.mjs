// The header's Media menu: opens with Enter, lists the three pages, closes with Escape back on its button.
// The Docs menu: key guides and the REST API, marked current on the API pages.
// Usage: pnpm build, serve dist (e.g. wrangler pages dev dist --port 8788), then BASE_URL=… node tests/e2e/media-menu.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8788'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.addInitScript(() => localStorage.setItem('lithium-consent', 'declined'))
await page.goto(base + '/')
const button = page.getByRole('button', { name: 'Media' })

await button.focus()
await page.keyboard.press('Enter')
assert.equal(await button.getAttribute('aria-expanded'), 'true')
for (const name of ['Movies', 'TV Shows', 'Music']) await page.locator('#media-list').getByRole('link', { name: new RegExp(`^${name}`) }).waitFor()
console.log('• Enter opens the menu with Movies, TV Shows and Music')

await page.keyboard.press('Tab')
assert.match(await page.evaluate(() => document.activeElement?.textContent ?? ''), /^Movies/)
await page.keyboard.press('Escape')
assert.equal(await button.getAttribute('aria-expanded'), 'false')
assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Media')
console.log('• Tab moves into it; Escape closes it and focus returns to Media')

await page.keyboard.press('Enter')
await page.keyboard.press('Tab')
await page.keyboard.press('Tab')
await page.keyboard.press('Tab')
await page.keyboard.press('Tab')
assert.equal(await button.getAttribute('aria-expanded'), 'false')
console.log('• tabbing past the last link closes it')

await button.click()
await page.locator('#media-list').getByRole('link', { name: /^Music/ }).click()
await page.waitForURL(/\/music\/$/)
assert.equal(await button.getAttribute('aria-current'), 'page')
console.log('• a link opens its page, and Media is marked current there')

const docs = page.getByRole('button', { name: 'Docs' })
await docs.click()
for (const name of ['Install & run', 'REST API', 'All documentation']) await page.locator('#docs-list').getByRole('link', { name: new RegExp(`^${name}`) }).waitFor()
await page.locator('#docs-list').getByRole('link', { name: /^REST API/ }).click()
await page.waitForURL(/\/docs\/api\/$/)
assert.equal(await docs.getAttribute('aria-current'), 'page')
await docs.click()
assert.equal(await page.locator('#docs-list').getByRole('link', { name: /^All documentation/ }).getAttribute('aria-current'), null)
console.log('• Docs lists the key guides and the REST API, and is marked current on the API page')
await browser.close()
