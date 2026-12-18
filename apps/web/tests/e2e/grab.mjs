// Grab says what happened: "Adding…", then "Added" and a toast with a way to Downloads; a refusal
// shows its reason and leaves Grab as it was. On a wanted title: a release already in Downloads
// can't be grabbed, "Grab the best match" says what it found, and a download under way shows its numbers.
// Downloads names the tracker each download came from, marks one whose files left the downloads folder,
// and lists the files no download owns for review.
// The search, the wanted title and the download calls are stubbed.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome OUT_DIR=… node tests/e2e/grab.mjs
// The server has an `alex` / "a long password" owner account and at least one indexer (Settings → Indexers shows its search only then).
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
mkdirSync(out, { recursive: true })

const release = (guid, title) => ({ guid, title, size: 4e9, seeders: 12, indexer: 'Test', indexer_id: 1, protocol: 'torrent', download: `magnet:?xt=urn:btih:${guid.repeat(40).slice(0, 40)}` })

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

  await page.route(/\/api\/v1\/releases\/search/, (route) => route.fulfill({ json: [release('a', 'Good.Release.2021.1080p'), release('b', 'Refused.Release.2021.720p')] }))
  await page.route(/\/api\/v1\/downloads$/, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    const body = route.request().postDataJSON()
    await new Promise((r) => setTimeout(r, 300))
    if (body.release_title.startsWith('Refused')) return route.fulfill({ status: 409, json: { title: 'Conflict', status: 409, detail: 'this torrent is already downloading' } })
    route.fulfill({ status: 201, json: { id: 1 } })
  })

  step('search; a refused grab says why and stays a Grab')
  await page.goto(`${base}/server/${encodeURIComponent(key)}/settings/indexers`)
  await page.getByRole('button', { name: /^Search See what your indexers find/ }).click()
  await page.getByLabel('Try a search').fill('release')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: 'Grab' }).nth(1).click()
  await page.getByRole('button', { name: 'Download without adding' }).click()
  await page.getByText('this torrent is already downloading', { exact: false }).waitFor()
  if ((await page.getByRole('button', { name: 'Grab' }).count()) !== 2) throw new Error('a refused grab didn’t stay a Grab')

  step('Grab: Adding…, then Added and a toast that opens Downloads')
  await page.getByRole('button', { name: 'Grab' }).first().click()
  await page.getByRole('button', { name: 'Download without adding' }).click()
  await page.getByRole('button', { name: 'Adding…' }).waitFor()
  await page.getByRole('button', { name: 'Added' }).waitFor()
  await page.getByText('Added to Downloads').waitFor()
  await page.screenshot({ path: `${out}/grab-${name}.png` })
  await page.getByRole('button', { name: 'Open Downloads' }).click()
  await page.waitForURL(/\/downloads$/)
  await shown(page)

  step('a wanted title being downloaded: its numbers instead of "Downloading"')
  const entry = { id: 77, kind: 'movie', title: 'Dune', year: 2021, status: 'downloading', monitor: 'all', library_id: 1, missing: 0, episodes: [], external_ids: {}, provider_id: 'tmdb:1', added_at: '2026-12-01T00:00:00Z' }
  const download = { id: 5, wanted_id: 77, name: 'Dune.2021.1080p', state: 'downloading', progress: 0.42, download_speed: 2e6, upload_speed: 1e5, eta_seconds: 600, peers: 9, seeds: 4, indexer_id: 1, indexer_name: 'Example Tracker', episodes: [], size: 4e9, downloaded: 1.7e9, uploaded: 0, ratio: 0, added_at: '2026-12-05T00:00:00Z' }
  await page.route(/\/api\/v1\/wanted\/77$/, (route) => route.fulfill({ json: entry }))
  await page.route(/\/api\/v1\/downloads$/, (route) => route.fulfill({ json: { downloads: [download] } }))
  let found = []
  await page.route(/\/api\/v1\/wanted\/77\/search$/, async (route) => {
    await new Promise((r) => setTimeout(r, 300))
    route.fulfill({ json: { grabbed: found } })
  })
  await page.route(/\/api\/v1\/wanted\/77\/releases/, (route) => route.fulfill({ json: [{ ...release('c', 'Dune.2021.1080p'), in_downloads: true }, release('d', 'Dune.2021.2160p')] }))
  step('Downloads names the tracker it came from, and the filter finds it')
  // The page needs the whole answer (port, free space…): the server's, with the download in it.
  const full = async (route) => route.fulfill({ json: { ...(await (await route.fetch()).json()), downloads: [download] } })
  await page.route(/\/api\/v1\/downloads$/, full)
  await page.goto(`${base}/server/${encodeURIComponent(key)}/downloads`)
  await page.getByText('From Example Tracker').waitFor()
  await page.getByLabel('Search downloads').fill('example tracker')
  await page.getByText('Dune.2021.1080p').waitFor()
  await page.getByLabel('Search downloads').fill('other tracker')
  await page.getByText('No download matches').waitFor()

  step('a download done sharing has left the downloads folder: marked, nothing to play, resume or check')
  const cleaned = { ...download, id: 6, name: 'Arrival.2016.1080p', state: 'completed', progress: 1, completed_at: '2026-12-06T00:00:00Z', imported_at: '2026-12-06T00:00:00Z', library_name: 'Movies', files_removed: true, playable: true, eta_seconds: null, download_speed: 0, upload_speed: 0 }
  await page.unroute(/\/api\/v1\/downloads$/, full)
  const withCleaned = async (route) => route.fulfill({ json: { ...(await (await route.fetch()).json()), downloads: [cleaned] } })
  await page.route(/\/api\/v1\/downloads$/, withCleaned)
  await page.goto(`${base}/server/${encodeURIComponent(key)}/downloads`)
  await page.getByText('done sharing, removed from the downloads folder').waitFor()
  if (await page.getByRole('button', { name: 'Play Arrival.2016.1080p' }).count()) throw new Error('a removed download offers Play')
  if (await page.getByRole('button', { name: 'Resume Arrival.2016.1080p' }).count()) throw new Error('a removed download offers Resume')
  await page.getByRole('button', { name: 'More for Arrival.2016.1080p' }).click()
  await page.getByRole('menuitem', { name: 'Remove…' }).waitFor()
  for (const name of ['Resume', 'Check files again', 'Play']) {
    if (await page.getByRole('menuitem', { name }).count()) throw new Error(`a removed download's menu offers ${name}`)
  }
  await page.keyboard.press('Escape')
  await page.unroute(/\/api\/v1\/downloads$/, withCleaned)

  step('files no download owns: a notice, reviewed one by one, only the checked ones deleted')
  let leftovers = [{ path: 'Old.Movie.2019/Old.Movie.2019.mkv', size: 4e9 }, { path: 'Keep.Me.iso', size: 7e8 }]
  let deletedPaths = null
  await page.route(/\/api\/v1\/downloads\/leftovers$/, async (route) => {
    if (route.request().method() === 'DELETE') {
      deletedPaths = route.request().postDataJSON().paths
      leftovers = leftovers.filter((f) => !deletedPaths.includes(f.path))
      return route.fulfill({ json: { deleted: deletedPaths.length, freed: 4e9 } })
    }
    route.fulfill({ json: { files: leftovers } })
  })
  // The list from the server itself (an earlier stub gives only part of it).
  const real = (route) => route.continue()
  await page.route(/\/api\/v1\/downloads$/, real)
  await page.goto(`${base}/server/${encodeURIComponent(key)}/downloads`)
  await page.getByText(/2 files \(.+\) in the downloads folder belong to no download/).waitFor()
  await page.getByRole('button', { name: 'Review…' }).click()
  const review = page.getByRole('dialog', { name: 'Files no download owns' })
  await review.getByText('2 of 2 files checked').waitFor()
  await review.getByRole('checkbox', { name: /Keep\.Me\.iso/ }).focus()
  await page.keyboard.press('Space')
  await review.getByText('1 of 2 files checked').waitFor()
  await page.screenshot({ path: `${out}/download-leftovers-${name}.png` })
  await review.getByRole('button', { name: /^Delete 1 file/ }).click()
  await page.getByText(/Deleted 1 file, .+ freed/).waitFor()
  if (JSON.stringify(deletedPaths) !== JSON.stringify(['Old.Movie.2019/Old.Movie.2019.mkv'])) throw new Error(`deleted ${JSON.stringify(deletedPaths)}`)
  await page.getByText(/1 file \(.+\) in the downloads folder belong to no download/).waitFor()
  await page.unroute(/\/api\/v1\/downloads\/leftovers$/)
  await page.unroute(/\/api\/v1\/downloads$/, real)

  await page.goto(`${base}/server/${encodeURIComponent(key)}/wanted/77`)
  await page.getByText('42%').waitFor()
  await page.getByText('9 peers · 4 seeds').waitFor()
  // The settings' menu has a group of that name.
  if (await page.getByText('Downloading', { exact: true }).evaluateAll((all) => all.some((el) => !el.closest('nav')))) throw new Error('"Downloading" is still shown')

  step('its releases are listed at once; the one in Downloads can’t be grabbed')
  await page.getByRole('button', { name: 'In Downloads' }).waitFor()
  if (!(await page.getByRole('button', { name: 'In Downloads' }).isDisabled())) throw new Error('a release in Downloads can be grabbed')
  if ((await page.getByRole('button', { name: 'Grab', exact: true }).count()) !== 1) throw new Error('the other release lost its Grab')

  step('Grab the best match: Looking…, then what came of it')
  await page.getByRole('button', { name: 'Grab the best match' }).click()
  await page.getByRole('button', { name: 'Looking…' }).waitFor()
  await page.getByText('Nothing to grab right now').waitFor()
  found = ['Dune.2021.2160p']
  await page.getByRole('button', { name: 'Grab the best match' }).click()
  await page.getByText('Added to Downloads').waitFor()
  await page.screenshot({ path: `${out}/wanted-downloading-${name}.png` })

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  await browser.close()
}

for (const name of browsers) await run(name)
console.log('grab: all passed')
