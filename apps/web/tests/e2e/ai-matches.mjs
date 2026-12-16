// AI matches: titles an AI model matched, surest first; the sure ones validated at once, the
// others one by one.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/ai-matches.mjs
// The server has the shows "Severance", "Breaking Bad" and "The Bear" (matched), and an `alex` owner.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const db = process.env.DB
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', db, statement]).toString().trim()

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  // Three shows as an AI model would leave them: 95, 80 and 40% sure.
  sql(`UPDATE items SET match_checked = 0, ai_confidence = CASE title WHEN 'Severance' THEN 95 WHEN 'Breaking Bad' THEN 80 ELSE 40 END
       WHERE kind = 'show' AND title IN ('Severance', 'Breaking Bad', 'The Bear')`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  // WebKit reports requests cut off by this test's page loads as errors: network, not this page.
  page.on('pageerror', (e) => !/access control checks|Load failed|could not be reached/.test(e.message) && errors.push(e.message))

  step('sign in; open the server’s AI matches, from Settings')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  await page.goto(`${base}/server/${encodeURIComponent(key)}/settings/server`)
  // Settings are grouped by subject: AI matches is under Library settings.
  await page.getByRole('navigation', { name: 'Server sections' }).getByRole('button', { name: 'Library settings' }).click()
  await page.getByRole('navigation', { name: 'Server sections' }).getByRole('group', { name: 'Library settings' }).getByRole('link', { name: 'AI matches' }).click()
  await page.getByRole('heading', { name: 'AI matches' }).waitFor()

  step('surest first, each with its confidence')
  const titles = page.locator('main li a[href^="/title/"]')
  await titles.first().waitFor()
  const order = (await titles.allTextContents()).map((t) => t.replace(/\s*\d{4}$/, '').trim())
  if (order.join('|') !== 'Severance|Breaking Bad|The Bear') throw new Error(`order: ${order}`)
  await page.waitForTimeout(800) // past the page's cross-fade
  await page.screenshot({ path: `${out}/ai-matches-${name}.png`, fullPage: true })

  step('validate from 90% up: only Severance')
  await page.getByRole('button', { name: 'Validate 1 match' }).click()
  await page.locator('main li', { hasText: 'Severance' }).waitFor({ state: 'detached' })
  if (sql(`SELECT match_checked FROM items WHERE title = 'Severance' AND kind = 'show'`) !== '1') throw new Error('Severance not validated')

  step('one by hand: Looks right')
  await page.locator('main li', { hasText: 'Breaking Bad' }).getByRole('button', { name: 'Looks right' }).click()
  await page.locator('main li', { hasText: 'Breaking Bad' }).waitFor({ state: 'detached' })
  await page.locator('main li', { hasText: 'The Bear' }).waitFor()
  if (sql(`SELECT match_checked FROM items WHERE title = 'The Bear' AND kind = 'show'`) !== '0') throw new Error('The Bear validated too')

  if (errors.length) throw new Error(errors.join('\n'))
  await browser.close()
  console.log(`✓ [${name}] ai-matches`)
}

for (const name of browsers) await run(name)
