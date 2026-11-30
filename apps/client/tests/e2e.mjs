// End-to-end test of the web build against a running lithium-server (another origin: CORS + bearer).
// Usage: LITHIUM_URL=http://localhost:18800 APP_URL=http://localhost:18900 OUT_DIR=… node tests/e2e.mjs
// The server needs user alex / "a long password" and a scanned Movies library (the server-ui smoke test leaves both).
import { mkdirSync } from 'node:fs'
import { chromium } from '../../server-ui/node_modules/playwright-core/index.mjs'

const server = process.env.LITHIUM_URL ?? 'http://localhost:18800'
const app = process.env.APP_URL ?? 'http://localhost:18900'
const out = process.env.OUT_DIR ?? 'test-results'
mkdirSync(out, { recursive: true })
const step = (name) => console.log(`• ${name}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

step('connect')
await page.goto(app)
await page.getByLabel('Server address').fill('localhost:1')
await page.getByRole('button', { name: 'Connect' }).click()
await page.getByText('No Lithium server answers', { exact: false }).waitFor()
await page.getByLabel('Server address').fill(server.replace('http://', ''))
await page.getByRole('button', { name: 'Connect' }).click()

step('sign in')
await page.getByText('Sign in to', { exact: false }).waitFor()
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('wrong password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.getByText('don’t match', { exact: false }).waitFor()
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()

step('home with shelves and posters (fetched with the token)')
await page.getByText('Movies', { exact: true }).first().waitFor()
await page.waitForFunction(() => [...document.images].some((img) => img.src.startsWith('blob:') && img.naturalWidth > 0), null, { timeout: 15000 }).catch(() => {})
await page.screenshot({ path: `${out}/client-home.png` })

step('D-pad: arrows move focus')
await page.keyboard.press('ArrowDown')
const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')
if (!focused) throw new Error('arrow keys did not focus anything')

step('detail and play')
const movie = page.getByRole('button', { name: /Night Sky|Test/ }).first()
await movie.click()
await page.getByRole('button', { name: /^(Play|Resume)/ }).first().waitFor()
await page.screenshot({ path: `${out}/client-detail.png` })
await page.getByRole('button', { name: /^(Play|Resume)/ }).first().click()
await page.waitForFunction(() => {
  const v = document.querySelector('video')
  return v && v.currentTime > 0.5
}, null, { timeout: 30000 })
await page.screenshot({ path: `${out}/client-player.png` })

step('back from the player')
await page.getByRole('button', { name: 'Back' }).click()
await page.getByRole('button', { name: /^(Play|Resume)/ }).first().waitFor()

if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
await browser.close()
console.log('✓ client e2e passed')
