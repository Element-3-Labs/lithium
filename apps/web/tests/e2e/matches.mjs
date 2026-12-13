// Matches: doubtful and unmatched titles listed with reasons; Looks right (saved in an NFO); the Fix dialog searches.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/matches.mjs
// The server has the show "Severance" and the film "Night Sky", and an `alex` owner account.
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
  // Severance's match made doubtful, with a better candidate, as matching would leave it.
  sql(`UPDATE items SET match_confidence = 41, match_checked = 0,
         match_notes = '["year differs: file 2021, match 2022"]',
         match_alternative = '{"provider_id":"9999","title":"Severance Pilot","year":2021,"poster_url":null}'
       WHERE title = 'Severance' AND kind = 'show'`)
  // And a film nothing was found for.
  sql(`UPDATE items SET metadata_status = 'unmatched', match_checked = 0 WHERE title = 'Night Sky'`)
  // Only those two to check: the fixture's other doubtful matches (from the real providers) are checked.
  sql(`UPDATE items SET match_checked = 1 WHERE title NOT IN ('Severance', 'Night Sky')`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))

  step('sign in; open the server’s Matches')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  await page.goto(`${base}/server/${encodeURIComponent(key)}/matches`)
  const row = (title) => page.getByRole('listitem').filter({ has: page.getByRole('link', { name: new RegExp(`^${title}`) }) })

  step('the doubtful show and the unmatched film are listed, with why')
  await row('Severance').getByText('year differs: file 2021, match 2022').waitFor()
  await row('Severance').getByRole('button', { name: /Use Severance Pilot \(2021\)/ }).waitFor()
  await row('Night Sky').getByText(/Not matched/).waitFor()
  await page.screenshot({ path: `${out}/matches-${name}.png` })

  step('Fix match searches the provider and lists the results with the current one marked')
  await page.route(/\/api\/v1\/items\/\d+\/metadata\/candidates/, (route) =>
    route.fulfill({ json: [
      { provider_id: '1', title: 'Severance', year: 2022, poster_url: null, overview: 'Work and life, split.', current: true },
      { provider_id: '2', title: 'Severance', year: 2006, poster_url: null, overview: 'A team-building weekend.', current: false },
    ] }),
  )
  await row('Severance').getByRole('button', { name: 'Fix match' }).click()
  const dialog = page.getByRole('dialog', { name: 'Fix match' })
  await dialog.getByText('A team-building weekend.').waitFor()
  await dialog.getByText('Current').waitFor()
  if ((await dialog.getByLabel('Title').inputValue()) !== 'Severance') throw new Error('search not prefilled with the title')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })

  step('Fix one by one, from the keyboard: skip the first, match the second, then the walk ends')
  const chosen = []
  await page.route(/\/api\/v1\/items\/\d+\/metadata\/match/, async (route) => {
    chosen.push(route.request().postDataJSON().provider_id)
    await route.fulfill({ json: {} })
  })
  await page.getByRole('button', { name: 'Fix one by one' }).click()
  await dialog.getByText('1 of 2').waitFor()
  const fieldFocused = () => page.evaluate(() => document.activeElement?.id === 'match-query')
  await dialog.getByText('A team-building weekend.').waitFor()
  if (!(await fieldFocused())) throw new Error('the title field doesn’t have focus')
  await page.keyboard.press('Shift+Enter')
  await dialog.getByText('2 of 2').waitFor()
  await dialog.locator('[aria-busy="false"]').getByRole('option').first().waitFor()
  if (!(await fieldFocused())) throw new Error('the next title’s field doesn’t have focus')
  await page.keyboard.press('ArrowDown')
  if ((await dialog.getByRole('option', { selected: true }).textContent()).includes('Work and life')) throw new Error('↓ didn’t move to the second result')
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'detached' })
  if (chosen.join() !== '2') throw new Error(`chose ${chosen.join()} instead of 2`)
  await page.unroute(/\/api\/v1\/items\/\d+\/metadata\/match/)
  // The match was only pretended: back to both titles.
  await page.reload()

  step('Looks right takes it off the list')
  await row('Severance').getByRole('button', { name: 'Looks right' }).click()
  await row('Severance').waitFor({ state: 'detached' })
  if (sql(`SELECT match_checked FROM items WHERE title = 'Severance' AND kind = 'show'`) !== '1') throw new Error('not checked in the database')

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] matches test passed`)
  await browser.close()
}

if (!db) throw new Error('DB= the test server’s lithium.db')
for (const name of browsers) await run(name)
