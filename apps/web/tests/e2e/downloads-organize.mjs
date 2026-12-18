// Downloads, finding and organizing: the Indexer and Library filters, the totals line (for what's
// shown, then for the picked ones), and "Choose a library…" for a selection, asked one download
// after the other. The downloads API and release identification are stubbed.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/downloads-organize.mjs
// The server has an `alex` / "a long password" owner account and a Movies library.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const check = (ok, message) => {
  if (!ok) throw new Error(message)
}

const GB = 2 ** 30
const download = (id, name, extra) => ({
  id, name, release_title: name, info_hash: `${id}`.repeat(40).slice(0, 40), state: 'downloading', progress: 0.5, size: 2 * GB, downloaded: GB,
  download_speed: 2 ** 20, upload_speed: 0, peers: 3, seeds: 2, ratio: 0, uploaded: 0, playable: false, episodes: [], added_at: '2026-12-05T10:00:00Z', start_now: false, ...extra,
})
const list = [
  download(1, 'Heat.1995.1080p', { indexer_name: 'Example Tracker', library_name: 'Movies', wanted_id: 7, wanted_title: 'Heat' }),
  download(2, 'Ronin.1998.1080p', { indexer_name: 'Example Tracker' }),
  download(3, 'Casino.1995.1080p', { indexer_name: 'Other Site' }),
  download(4, 'Home.Video.2020', { size: 4 * GB, downloaded: 0 }),
]
const placed = []

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key

await page.route(/\/api\/v1\/downloads$/, (route) =>
  route.fulfill({ json: { downloads: list, engine_error: null, free_space: 1e12, speed_limited: false, low_disk: false, schedule: null, port: { port: 6881, state: 'open', score: 100, term: '' } } }),
)
await page.route(/\/api\/v1\/releases\/identify\?/, (route) => {
  const title = new URL(route.request().url()).searchParams.get('name').split('.')[0]
  route.fulfill({ json: { kind: 'movie', title, year: 1998, season: null, episodes: [], matches: [{ provider_id: `tmdb:${title}`, title, year: 1998, artist: null, overview: null, poster_url: null, wanted_id: null }] } })
})
await page.route(/\/api\/v1\/downloads\/(\d+)\/destination$/, (route) => {
  if (route.request().method() !== 'PUT') return route.fallback()
  const id = Number(route.request().url().match(/downloads\/(\d+)\//)[1])
  placed.push(`${id} ${route.request().postDataJSON().title.provider_id}`)
  Object.assign(list.find((d) => d.id === id), { library_name: 'Movies', wanted_id: 10 + id })
  route.fulfill({ json: list.find((d) => d.id === id) })
})

const names = async () => (await page.locator('ul li p.font-medium').allTextContents()).sort().join(', ')
const totals = page.getByText(/downloads? (shown|picked) ·/)
const choose = async (label, option) => {
  await page.getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

await page.goto(`${base}/server/${encodeURIComponent(key)}/downloads`)
await page.getByText('Home.Video.2020', { exact: true }).waitFor()

step('the totals line adds up what is shown')
// 10 GB in all, 4 MB/s coming in, 5 GB left: all in about 21 minutes from now.
check(/^4 downloads shown · 10 GB · ↓ 4\.0 MB\/s ↑ 0 B\/s · all in around \S/.test(await totals.textContent()), `totals: ${await totals.textContent()}`)

step('the Indexer filter keeps one indexer’s downloads, or those added by hand')
await choose('Indexer', 'Example Tracker')
check((await names()) === 'Heat.1995.1080p, Ronin.1998.1080p', `Example Tracker shows ${await names()}`)
check((await totals.textContent()).startsWith('2 downloads shown · 4.0 GB'), `totals: ${await totals.textContent()}`)
await choose('Indexer', 'Added by hand')
check((await names()) === 'Home.Video.2020', `added by hand shows ${await names()}`)
await choose('Indexer', 'Every indexer')

step('the Library filter, and both together')
await choose('Library', 'Not in a library')
check((await names()) === 'Casino.1995.1080p, Home.Video.2020, Ronin.1998.1080p', `not in a library shows ${await names()}`)
await choose('Indexer', 'Other Site')
check((await names()) === 'Casino.1995.1080p', `both filters show ${await names()}`)
await choose('Indexer', 'Every indexer')

step('while picking, the totals are the picked ones’')
await page.getByRole('button', { name: 'Select', exact: true }).click()
await page.getByRole('checkbox', { name: 'Select Ronin.1998.1080p' }).click()
await page.getByRole('checkbox', { name: 'Select Casino.1995.1080p' }).click()
check((await totals.textContent()).startsWith('2 downloads picked · 4.0 GB'), `picked totals: ${await totals.textContent()}`)

step('Choose a library… asks for each picked download in turn')
const bar = page.getByRole('toolbar', { name: 'Selected downloads' })
if (await bar.getByRole('button', { name: 'Choose a library…' }).count()) await bar.getByRole('button', { name: 'Choose a library…' }).click()
else {
  await bar.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Choose a library…' }).click()
}
const dialog = page.getByRole('dialog', { name: /Add to a library/ })
await dialog.getByText('1 of 2').waitFor()
await dialog.getByText('Ronin.1998.1080p').waitFor()
await dialog.getByText('Ronin → Movies').waitFor()
await page.screenshot({ path: `${out}/downloads-organize-place.png` })
await dialog.getByRole('button', { name: 'Add to library' }).click()
await dialog.getByText('2 of 2').waitFor()
await dialog.getByText('Casino → Movies').waitFor()
await dialog.getByRole('button', { name: 'Not now' }).click()
await dialog.waitFor({ state: 'hidden' })
check(JSON.stringify(placed) === '["2 tmdb:Ronin"]', `placed ${placed}`)
await page.getByText('Ronin.1998.1080p', { exact: true }).waitFor({ state: 'hidden' })
check((await names()) === 'Casino.1995.1080p, Home.Video.2020', `still not in a library: ${await names()}`)

check(!errors.length, `page errors: ${errors.join('; ')}`)
await browser.close()
console.log('downloads-organize: all passed')
