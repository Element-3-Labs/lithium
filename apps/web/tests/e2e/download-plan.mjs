// Downloads: each one going to a library says its folder there, and its files button lists where
// each file will be stored; one imported for a title that has since left the wanted list (nothing
// left to get) says where it was added. The downloads and their plans are stubbed in the browser.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome OUT_DIR=… node tests/e2e/download-plan.mjs
// The server has an `alex` / "a long password" owner account.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
mkdirSync(out, { recursive: true })

const download = (id, extra) => ({
  id, name: `Download ${id}`, info_hash: `${id}`.repeat(40).slice(0, 40), state: 'downloading', progress: 0.4, size: 4e9, downloaded: 1.6e9,
  download_speed: 1e6, upload_speed: 0, peers: 3, seeds: 2, ratio: 0, playable: false, episodes: [], added_at: '2026-12-05T10:00:00Z', ...extra,
})

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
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
    route.fulfill({
      json: {
        downloads: [
          download(1, { release_title: 'Breaking.Bad.S01.1080p', wanted_id: 5, wanted_title: 'Breaking Bad', library_name: 'Séries TV', season: 1 }),
          download(2, { release_title: 'Some.Linux.iso' }),
          download(3, { release_title: 'A.Concert.2008.1080p', wanted_id: 9, wanted_title: 'A Concert', library_name: 'Films', state: 'queued', size: null, progress: 0 }),
          download(4, { release_title: 'Heat.1995.1080p', library_name: 'Films', state: 'seeding', progress: 1, completed_at: '2026-12-05T11:00:00Z', imported_at: '2026-12-05T11:01:00Z' }),
        ],
        engine_error: null, free_space: 1e12, speed_limited: false, low_disk: false, schedule: null,
        port: { port: 6881, state: 'open', score: 100, term: '' },
      },
    }),
  )
  await page.route(/\/api\/v1\/downloads\/1\/destination$/, (route) =>
    route.fulfill({ json: { library_id: 6, library: 'Séries TV', guessed: false, folder: 'Breaking Bad/Season 01', files: ['Breaking Bad/Season 01/Breaking Bad - S01E01.mkv', 'Breaking Bad/Season 01/Breaking Bad - S01E02.mkv'] } }),
  )

  await page.route(/\/api\/v1\/downloads\/3\/destination$/, (route) =>
    route.fulfill({ json: { library_id: 4, library: 'Films', guessed: true, folder: 'A Concert (2008)', files: ['A Concert (2008)/A.Concert.2008.1080p.mkv'] } }),
  )

  step('a download going to a library says its folder there')
  await page.goto(`${base}/server/${encodeURIComponent(key)}/downloads`)
  await page.getByText('/ Breaking Bad/Season 01').waitFor()

  step('its files button lists where each file goes; one without a library has none')
  if (await page.getByRole('button', { name: 'Where the files of Download 2 go' }).count()) throw new Error('a download without a library has a files button')
  await page.getByRole('button', { name: 'Where the files of Download 1 go' }).click()
  const popover = page.getByRole('dialog', { name: 'Where the files of Download 1 go' })
  await popover.getByText('In Séries TV').waitFor()
  await popover.getByText('Breaking Bad/Season 01/Breaking Bad - S01E02.mkv').waitFor()
  await popover.getByText('Named with the library’s naming.').waitFor()
  await page.keyboard.press('Escape')

  step('a magnet waiting for a peer: the plan is a guess, and says so')
  await page.getByRole('button', { name: 'Where the files of Download 3 go' }).click()
  const guess = page.getByRole('dialog', { name: 'Where the files of Download 3 go' })
  await guess.getByText(/^A guess: the torrent’s files aren’t known/).waitFor()
  await guess.getByText('A Concert (2008)/A.Concert.2008.1080p.mkv').waitFor()
  await page.keyboard.press('Escape')

  step('imported, its title done and off the wanted list: added, not waiting for a library')
  await page.getByText('Added to Films', { exact: true }).waitFor()
  const unplaced = await page.getByText('Not in a library yet').count()
  if (unplaced !== 1) throw new Error(`${unplaced} downloads read "Not in a library yet"; only Download 2 has no library`)
  await page.screenshot({ path: `${out}/download-plan-${name}.png` })

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  await browser.close()
}

for (const name of browsers) await run(name)
console.log('download-plan: all passed')
