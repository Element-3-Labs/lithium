// Requests: someone asks for a show with a message; the admin sees it waiting, accepts it, and it's wanted.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/requests.mjs
// The server has an `alex` owner account and a TV Shows library; searches reach TVmaze.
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

async function signIn(page, username, password) {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
}

/** A person who may ask (created once, through the owner's session). */
async function requester(page) {
  const exists = sql(`SELECT count(*) FROM users WHERE username = 'rita'`) === '1'
  if (!exists) {
    const created = await page.request.post(`${base}/api/v1/users`, { data: { username: 'rita', display_name: 'Rita', password: 'a long password', role: 'user' } })
    if (!created.ok()) throw new Error(`user not created: ${created.status()}`)
  }
  sql(`UPDATE users SET requests = 'allowed' WHERE username = 'rita'`)
}

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  sql(`DELETE FROM requests`)
  sql(`DELETE FROM wanted WHERE provider = 'tvmaze' AND title = 'Slow Horses'`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const admin = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  admin.on('pageerror', (e) => errors.push(e.message))
  await signIn(admin, 'alex', 'a long password')
  await requester(admin)

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
  const rita = await context.newPage()
  rita.on('pageerror', (e) => errors.push(e.message))
  step('Rita searches for a show from the sidebar')
  await signIn(rita, 'rita', 'a long password')
  await rita.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Requests' }).click()
  await rita.getByRole('button', { name: 'Shows' }).click()
  await rita.getByLabel('show title').fill('Slow Horses')
  await rita.getByRole('button', { name: 'Search', exact: true }).click()
  const result = rita.getByRole('button', { name: /^Slow Horses/ }).first()
  await result.waitFor({ timeout: 20000 })
  await rita.screenshot({ path: `${out}/requests-${name}-search.png` })

  step('she chooses it and sends a message')
  await result.click()
  await rita.getByLabel(/Message/).fill('The spy one, please')
  await rita.screenshot({ path: `${out}/requests-${name}-dialog.png` })
  await rita.getByRole('button', { name: 'Send my request' }).click()
  await rita.getByText('Waiting for an answer').waitFor()
  // When she asked: today's date and the time, in her language.
  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
  const asked = async (page, where) => {
    const when = page.locator('main time').first()
    await when.waitFor()
    const [text, at] = [await when.innerText(), await when.getAttribute('datetime')]
    if (!text.startsWith(today) || !/\d{2}:\d{2}/.test(text) || Math.abs(Date.now() - Date.parse(at ?? '')) > 10 * 60_000) throw new Error(`${where}: the request's time reads "${text}" (${at})`)
  }
  await rita.getByText(/^Requested /).waitFor()
  await asked(rita, 'Rita’s requests')

  step('the admin sees it waiting, with the count in the list')
  // Servers you manage are in the profile menu.
  await admin.getByRole('button', { name: /profile, settings and servers/ }).click()
  await admin.getByRole('menuitem').and(admin.locator('[href^="/server/"]')).first().click()
  const sections = admin.getByRole('navigation', { name: 'Server sections' })
  await sections.getByRole('link', { name: /Requests\s*1 waiting/ }).waitFor()
  // At the first level, right under Wanted.
  const rows = await sections.getByRole('link').allInnerTexts()
  if (!rows[rows.indexOf('Wanted') + 1]?.startsWith('Requests')) throw new Error(`Requests isn't under Wanted: ${rows.join(', ')}`)
  await sections.getByRole('link', { name: /Requests/ }).click()
  await admin.getByText('“The spy one, please”').waitFor()
  await asked(admin, 'the admin’s pending requests')
  await admin.screenshot({ path: `${out}/requests-${name}-admin.png` })

  step('accepting with options puts it on the wanted list')
  await admin.getByRole('button', { name: 'Accept…' }).click()
  await admin.getByLabel('Episodes to get').click()
  await admin.getByRole('option', { name: 'Only new episodes, from now on' }).click()
  await admin.getByRole('dialog').getByRole('button', { name: 'Accept' }).click()
  await admin.getByRole('heading', { name: 'Answered' }).waitFor()
  await asked(admin, 'the admin’s answered requests')
  const wanted = sql(`SELECT monitor FROM wanted WHERE provider = 'tvmaze' AND title = 'Slow Horses'`)
  if (wanted !== 'future') throw new Error(`wanted entry: ${wanted || 'missing'}`)

  step('Rita sees it accepted (live)')
  await rita.getByText(/Accepted, looking for it|Downloading/).waitFor()
  await rita.screenshot({ path: `${out}/requests-${name}-mine.png` })

  if (errors.length) throw new Error(errors.join('\n'))
  await browser.close()
  console.log(`✓ [${name}] requests`)
}

for (const name of browsers) await run(name)
