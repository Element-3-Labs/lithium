// Captures the docs with the "Your server" panel filled in, from the site itself:
// pnpm build && pnpm preview (dev adds its toolbar), then SITE_URL=http://localhost:4321 node scripts/screenshots-docs.mjs
// Writes src/assets/screenshots/docs.jpg.
import { chromium } from 'playwright-core'

const site = process.env.SITE_URL ?? 'http://localhost:4321'
const out = new URL('../src/assets/screenshots/docs.jpg', import.meta.url).pathname

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark' })).newPage()
await page.goto(`${site}/docs/mcp/`)
await page.getByRole('button', { name: 'Decline' }).click()
await page.locator('[data-docs-settings] summary').click()
await page.getByLabel('Server address').fill('https://media.example.com')
await page.getByLabel('Server address').blur()
await page.waitForTimeout(600)
await page.screenshot({ path: out, type: 'jpeg', quality: 88 })
await browser.close()
console.log(`• wrote ${out}`)
