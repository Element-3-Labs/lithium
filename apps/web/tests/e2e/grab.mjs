// Grab says what happened: "Adding…", then "Added" and a toast with a way to Downloads; a refusal
// shows its reason and leaves Grab as it was. On a wanted title: a release already in Downloads
// can't be grabbed, "Grab the best match" says what it found, and a download under way shows its numbers.
// Downloads names the tracker each download came from, marks one whose files left the downloads folder,
// lists the files no download owns for review, and acts on several downloads picked at once.
// A wanted movie shows its scores from TMDB, IMDb, Rotten Tomatoes and Metacritic.
// The Wanted tiles say where each title is (downloading 42%, being added, not added); a title whose
// import failed says why and tries again.
// The search, the wanted title, its scores and the download calls are stubbed.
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
  const entry = { id: 77, kind: 'movie', title: 'Dune', year: 2021, status: 'downloading', monitor: 'all', library_id: 1, missing: 0, episodes: [], external_ids: { tmdb: '438631', imdb: 'tt1160419' }, provider_id: 'tmdb:438631', added_at: '2026-12-01T00:00:00Z' }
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
  // The page remembers its search: cleared, so the next visit lists everything.
  await page.getByLabel('Search downloads').fill('')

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

  step('select several downloads: the bar offers what fits them, each action says how it went')
  const many = [
    { ...download, id: 11, wanted_id: null, name: 'Heat.1995.1080p', state: 'downloading' },
    { ...download, id: 12, wanted_id: null, name: 'Ronin.1998.1080p', state: 'paused', download_speed: 0, upload_speed: 0, eta_seconds: null },
    { ...cleaned, id: 13, name: 'Collateral.2004.1080p' },
  ]
  const calls = []
  const withMany = async (route) => route.fulfill({ json: { ...(await (await route.fetch()).json()), downloads: many } })
  await page.route(/\/api\/v1\/downloads$/, withMany)
  await page.route(/\/api\/v1\/downloads\/1[1-3](\/(pause|resume|recheck))?(\?.*)?$/, (route) => {
    const url = new URL(route.request().url())
    calls.push(`${route.request().method()} ${url.pathname.replace('/api/v1/downloads/', '')}${url.search}`)
    // Ronin won't resume: the bar says so.
    if (url.pathname.endsWith('12/resume')) return route.fulfill({ status: 500, json: { title: 'Internal Server Error', status: 500, detail: 'the engine is stopped' } })
    route.fulfill({ status: 204 })
  })
  await page.goto(`${base}/server/${encodeURIComponent(key)}/downloads`)
  await page.getByText('Ronin.1998.1080p').waitFor()
  // One download's own buttons: Pause calls its endpoint; a Resume that fails says why.
  await page.getByRole('button', { name: 'Pause Heat.1995.1080p' }).click()
  await page.getByRole('button', { name: 'Resume Ronin.1998.1080p' }).click()
  await page.getByText(/Ronin\.1998\.1080p: the engine is stopped/i).waitFor()
  if (JSON.stringify(calls) !== JSON.stringify(['POST 11/pause', 'POST 12/resume'])) throw new Error(`the row buttons called ${JSON.stringify(calls)}`)
  calls.length = 0
  const bar = page.getByRole('toolbar', { name: 'Selected downloads' })
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await bar.getByText('Pick downloads').waitFor()
  await page.getByRole('checkbox', { name: 'Select Heat.1995.1080p' }).click()
  await page.getByRole('checkbox', { name: 'Select Collateral.2004.1080p' }).click({ modifiers: ['Shift'] })
  await bar.getByText('3 selected').waitFor()
  // Every action is offered: on the bar, or under More when the line is full.
  const offered = new Set(await bar.getByRole('button').allInnerTexts().then((t) => t.map((x) => x.trim())))
  if (offered.has('More')) {
    await bar.getByRole('button', { name: 'More' }).click()
    for (const t of await page.getByRole('menuitem').allInnerTexts()) offered.add(t.trim())
    await page.keyboard.press('Escape')
  }
  for (const label of ['Pause', 'Resume', 'Check files again', 'Remove from list', 'Delete with files']) if (!offered.has(label)) throw new Error(`the bar doesn't offer ${label}: ${[...offered]}`)
  await page.screenshot({ path: `${out}/downloads-select-${name}.png` })
  await bar.getByRole('button', { name: 'Pause' }).click()
  await page.getByText('Paused 1 download').waitFor()
  if (await bar.count()) throw new Error('selecting goes on after an action')
  if (JSON.stringify(calls) !== JSON.stringify(['POST 11/pause'])) throw new Error(`pause called ${JSON.stringify(calls)}`)

  // ⌘/Ctrl-click a row starts selecting; the keyboard ticks the next one.
  calls.length = 0
  await page.getByText('Ronin.1998.1080p', { exact: true }).click({ modifiers: ['ControlOrMeta'] })
  await bar.getByText('1 selected').waitFor()
  await bar.getByRole('button', { name: 'Resume' }).click()
  await page.getByText('0 of 1 resumed').waitFor()
  await page.getByText(/the engine is stopped/i).first().waitFor()

  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Select Heat.1995.1080p' }).focus()
  await page.keyboard.press('Space')
  await page.getByRole('checkbox', { name: 'Select Ronin.1998.1080p' }).focus()
  await page.keyboard.press('Space')
  await bar.getByText('2 selected').waitFor()
  // A download whose files are gone has nothing to resume or check.
  await page.getByRole('checkbox', { name: 'Select Collateral.2004.1080p' }).click()
  await bar.getByText('3 selected').waitFor()
  // On the bar, or under More when the line is full.
  if (await bar.getByRole('button', { name: 'Delete with files' }).count()) await bar.getByRole('button', { name: 'Delete with files' }).click()
  else {
    await bar.getByRole('button', { name: 'More' }).click()
    await page.getByRole('menuitem', { name: 'Delete with files' }).click()
  }
  const confirm = page.getByRole('alertdialog')
  await confirm.getByText(/Delete 3 downloads \(.+\)\?/).waitFor()
  await confirm.getByRole('button', { name: 'Delete with files' }).click()
  await page.getByText('Deleted 3 downloads').waitFor()
  const deleted = calls.filter((c) => c.startsWith('DELETE')).sort()
  if (JSON.stringify(deleted) !== JSON.stringify(['DELETE 11?delete_files=true', 'DELETE 12?delete_files=true', 'DELETE 13?delete_files=true'])) throw new Error(`delete called ${JSON.stringify(calls)}`)

  // Escape ends selecting; Remove from list keeps the files.
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await bar.waitFor()
  await page.keyboard.press('Escape')
  await bar.waitFor({ state: 'detached' })
  if (!page.url().endsWith('/downloads')) throw new Error(`Escape left the page for ${page.url()}`)
  calls.length = 0
  await page.getByText('Heat.1995.1080p', { exact: true }).click({ modifiers: ['ControlOrMeta'] })
  await bar.getByRole('button', { name: 'Remove from list' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove from list' }).click()
  await page.getByText('Removed 1 download').waitFor()
  if (JSON.stringify(calls) !== JSON.stringify(['DELETE 11?delete_files=false'])) throw new Error(`remove called ${JSON.stringify(calls)}`)
  await page.unroute(/\/api\/v1\/downloads\/1[1-3](\/(pause|resume|recheck))?(\?.*)?$/)
  await page.unroute(/\/api\/v1\/downloads$/, withMany)

  // Its scores: TMDB's (through the server's key, or the app's own) and the server's OMDb ones.
  const dune = { id: 438631, title: 'Dune', release_date: '2021-09-15', imdb_id: 'tt1160419', vote_average: 7.78, vote_count: 12000 }
  await page.route(/\/api\/v1\/tmdb\/status$/, (route) => route.fulfill({ json: { available: true } }))
  await page.route(/\/api\/v1\/tmdb\?/, (route) => (new URL(route.request().url()).searchParams.get('path') === '/movie/438631' ? route.fulfill({ json: dune }) : route.continue()))
  await page.route(/api\.themoviedb\.org\/3\/movie\/438631\b/, (route) => route.fulfill({ json: dune }))
  await page.route(/\/api\/v1\/scores\?imdb=tt1160419$/, (route) =>
    route.fulfill({ json: [{ source: 'imdb', value: 8, max: 10, votes: 900000 }, { source: 'rotten_tomatoes', value: 83, max: 100 }, { source: 'metacritic', value: 74, max: 100 }] }),
  )
  await page.goto(`${base}/server/${encodeURIComponent(key)}/wanted/77`)
  await page.getByText('42%').waitFor()
  await page.getByText('9 peers · 4 seeds').waitFor()

  step('a wanted movie shows its scores from every source: TMDB, IMDb, Rotten Tomatoes, Metacritic')
  const chips = page.getByRole('list', { name: 'Scores' }).getByRole('listitem')
  for (const [source, value] of [['TMDB', '7.8'], ['IMDb', '8.0'], ['Rotten Tomatoes', '83%'], ['Metacritic', '74']]) {
    const text = await chips.filter({ hasText: source }).innerText({ timeout: 10_000 }).catch(() => {
      throw new Error(`no ${source} score on the wanted movie`)
    })
    if (!text.includes(value)) throw new Error(`the wanted movie's ${source} score reads “${text}”, not ${value}`)
  }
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

  step('Wanted says where each title is: downloading, or downloaded but not added to its library, and why')
  const failed = { ...entry, id: 78, title: 'Arrival', year: 2016, external_ids: {}, library_name: 'Movies', download: { id: 9, stage: 'import_failed', progress: 1, library_name: 'Movies', import_error: 'no video file in the download' } }
  const inProgress = { ...entry, library_name: 'Movies', download: { id: 5, stage: 'downloading', progress: 0.42, library_name: 'Movies', import_error: null } }
  const adding = { ...entry, id: 79, title: 'Heat', year: 1995, external_ids: {}, library_name: 'Movies', download: { id: 10, stage: 'importing', progress: 1, library_name: 'Movies', import_error: null } }
  await page.route(/\/api\/v1\/wanted\?kind=movie$/, (route) => route.fulfill({ json: [failed, adding, inProgress] }))
  await page.goto(`${base}/server/${encodeURIComponent(key)}/wanted?kind=movie`)
  await shown(page)
  await page.getByRole('link', { name: /^Dune\b.*Downloading 42%/ }).waitFor()
  await page.getByRole('link', { name: /^Heat\b.*Downloaded, adding to Movies/ }).waitFor()
  await page.getByRole('link', { name: /^Arrival\b.*Couldn’t add to Movies/ }).waitFor()
  await page.screenshot({ path: `${out}/wanted-stages-${name}.png` })
  let retried = false
  await page.route(/\/api\/v1\/wanted\/78$/, (route) => route.fulfill({ json: failed }))
  await page.route(/\/api\/v1\/wanted\/78\/releases/, (route) => route.fulfill({ json: [] }))
  await page.route(/\/api\/v1\/downloads\/9\/import$/, (route) => {
    retried = route.request().method() === 'POST'
    route.fulfill({ status: 202 })
  })
  await page.getByRole('link', { name: /^Arrival\b/ }).click()
  await page.getByText('Downloaded, but not added to Movies: no video file in the download').waitFor()
  await page.getByRole('link', { name: 'Open Downloads' }).waitFor()
  await page.screenshot({ path: `${out}/wanted-import-failed-${name}.png` })
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.getByText('Adding it to the library again').waitFor()
  if (!retried) throw new Error('Try again didn’t ask the server to add the download again')

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  await browser.close()
}

for (const name of browsers) await run(name)
console.log('grab: all passed')
