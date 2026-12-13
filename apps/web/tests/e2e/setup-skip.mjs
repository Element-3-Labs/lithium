// The setup wizard with every optional step skipped, the libraries included: the server is ready, and
// Home's checklist then offers to add a library.
// Usage: LITHIUM_URL=http://localhost:18814 OUT_DIR=… node tests/e2e/setup-skip.mjs (a blank server)
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.LITHIUM_URL ?? 'http://localhost:18814'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [chrome] ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })

step('you')
await page.goto(base)
await page.waitForURL('**/setup')
await shown(page)
await page.getByLabel('Your name').fill('Alex')
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Continue' }).click()

step('your media, skipped')
await page.getByRole('heading', { name: 'Add your first library' }).waitFor()
await page.getByRole('button', { name: 'Skip for now' }).click()

step('posters, the family and other apps, skipped')
await page.getByRole('heading', { name: 'Posters, info and subtitles' }).waitFor()
await page.getByRole('button', { name: 'Skip for now' }).click()
await page.getByRole('heading', { name: 'Who watches here?' }).waitFor()
await page.getByRole('button', { name: 'Skip for now' }).click()
await page.getByRole('heading', { name: 'Bring what your other apps know' }).waitFor()
await page.getByRole('button', { name: 'Skip for now' }).click()
await page.getByRole('heading', { name: 'You’re all set' }).waitFor()
await page.getByRole('link', { name: 'Start watching' }).click()

step('Home: the checklist offers a library')
const checklist = page.getByRole('region', { name: 'Setup' })
await checklist.waitFor()
await checklist.getByText(/librar/i).first().waitFor()
await page.screenshot({ path: `${out}/setup-skip-home.png` })

console.log('✓ setup works without a library')
await browser.close()
