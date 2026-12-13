// The server overview, in tabs: Status (totals, now playing), Activity, Collection, System.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/overview.mjs
// The server has movies, "Breaking Bad" and music, and an `alex` / "a long password" owner account.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))

  step('sign in')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  await page.waitForLoadState('networkidle')

  step('a play is recorded from progress reports')
  const recorded = await page.evaluate(async () => {
    const json = async (url) => (await fetch(url)).json()
    const found = await json('/api/v1/search?q=Breaking%20Bad')
    const show = (found.items ?? found).find((i) => i.title === 'Breaking Bad')
    if (!show) return 'no Breaking Bad'
    const [season] = await json(`/api/v1/items/${show.id}/children`)
    const id = (await json(`/api/v1/items/${season.id}/children`))[0]?.id
    if (!id) return 'no episode'
    for (const position of [1, 3]) {
      const r = await fetch(`/api/v1/items/${id}/progress`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ position, duration: 20 }) })
      if (!r.ok) return `progress ${r.status}`
    }
    return 'ok'
  })
  if (recorded !== 'ok') throw new Error(recorded)

  step('the server opens on its overview')
  // Servers you manage are in the profile menu.
  await page.getByRole('button', { name: /profile, settings and servers/ }).click()
  await page.getByRole('menuitem').and(page.locator('[href^="/server/"]')).first().click()
  const overview = page.getByRole('navigation', { name: 'Server sections' }).getByRole('link', { name: 'Overview' })
  await overview.waitFor()
  if ((await overview.getAttribute('aria-current')) !== 'page') throw new Error('Overview is not the current section')
  await page.getByText('To watch it all').waitFor()
  // A figure: its value, then its label.
  const movies = page.locator('div', { has: page.locator(':scope > span', { hasText: /^Movies$/ }) }).locator(':scope > span').first()
  if (!/^\d+$/.test((await movies.textContent()) ?? '')) throw new Error('no movie count')

  const tab = (label) => page.getByRole('navigation', { name: 'Overview sections' }).getByRole('link', { name: label, exact: true })
  if ((await tab('Status').getAttribute('aria-current')) !== 'page') throw new Error('the Status tab is not the first shown')

  step('now playing shows the play, on the Status tab')
  await page.getByRole('region', { name: 'Now playing' }).getByText('Breaking Bad').first().waitFor({ timeout: 15_000 })

  step('activity: plays over time, most watched and listened')
  await tab('Activity').click()
  for (const title of ['Most watched', 'Most listened', 'Top viewers']) await page.getByRole('region', { name: title, exact: true }).waitFor()
  const plays = page.getByRole('region', { name: 'Plays over time' })
  await plays.getByRole('button', { name: 'Show table' }).click()
  const today = await plays.locator('tbody tr').first().locator('td').nth(1).textContent()
  if (Number(today) < 1) throw new Error(`today shows ${today} plays`)
  await plays.getByRole('button', { name: 'Show chart' }).click()

  step('collection: libraries, quality and insights, kept in the address')
  await tab('Collection').click()
  await page.waitForURL(/[?&]tab=collection/)
  await shown(page)
  await page.reload()
  await tab('Collection').waitFor()
  if ((await tab('Collection').getAttribute('aria-current')) !== 'page') throw new Error('Collection is not kept after a reload')
  for (const title of ['Libraries', 'Disks', 'Resolution', 'Video', 'Audio', 'Genres']) await page.getByRole('region', { name: title, exact: true }).waitFor()
  const resolution = page.getByRole('region', { name: 'Resolution', exact: true })
  if ((await resolution.getByRole('listitem').count()) === 0) throw new Error('no resolution rows')
  await page.getByRole('region', { name: 'Libraries' }).getByRole('meter', { name: 'TV Shows' }).waitFor()

  step('system: the data folder, how to change it, setup, conversion, addresses')
  await tab('System').click()
  const folder = page.getByRole('region', { name: 'Data folder', exact: true })
  const path = await folder.getByRole('textbox', { name: 'Data folder' }).inputValue()
  if (!path.startsWith('/')) throw new Error(`data folder path: ${path}`)
  await folder.getByText(/--data-dir/).waitFor()
  await folder.getByRole('button', { name: 'Copy data folder' }).waitFor()
  await folder.getByText('Database', { exact: true }).waitFor()
  for (const title of ['Setup', 'Playback conversion', 'Addresses']) await page.getByRole('region', { name: title, exact: true }).waitFor()
  await page.screenshot({ path: `${out}/overview-${name}.png`, fullPage: true })

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] overview test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
