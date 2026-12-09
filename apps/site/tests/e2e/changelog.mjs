// The Changelog page: reached from the footer and from the header's version, newest release first,
// one section per release with its own address, links reachable with the keyboard.
// Usage: pnpm build, then wrangler pages dev dist --port 8788, then BASE_URL=http://127.0.0.1:8788 node tests/e2e/changelog.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8788'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
await page.addInitScript(() => localStorage.setItem('lithium-consent', 'declined'))
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.goto(base + '/')
const pill = page.getByRole('link', { name: /^Version .*, beta: what's new$/ })
const version = (await pill.textContent()).trim().replace(/-beta$/, '')
await page.getByRole('contentinfo').getByRole('link', { name: 'Changelog' }).click()
await page.waitForURL(`${base}/changelog/`)
assert.equal(await page.getByRole('heading', { level: 1 }).textContent(), 'Changelog')
const releases = page.getByRole('heading', { level: 2 })
assert.match(await releases.first().textContent(), new RegExp(`^${version.replace(/\./g, '\\.')}`))
assert.ok((await releases.count()) > 1, 'older releases are listed too')
console.log(`• the footer opens the Changelog; ${version}, the announced version, comes first`)

await page.goto(base + '/')
await pill.click()
await page.waitForURL(`${base}/changelog/#v${version}`)
const top = await page.locator(`[id="v${version}"]`).evaluate((el) => el.getBoundingClientRect().top)
assert.ok(top >= 0 && top < 300, `the ${version} section is in view (top ${top})`)
console.log('• the header’s version opens its section')

const second = await page.locator('section h2').nth(1).getAttribute('id')
await page.goto(`${base}/changelog/#${second}`)
const secondTop = await page.locator(`[id="${second}"]`).evaluate((el) => el.getBoundingClientRect().top)
assert.ok(secondTop >= 0 && secondTop < 300, `${second} is in view`)
await page.locator(`[id="${second}"] a`).focus()
assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('href')), `#${second}`)
console.log(`• /changelog/#${second} lands on that release, whose link takes keyboard focus`)

assert.deepEqual(errors, [])
await browser.close()
