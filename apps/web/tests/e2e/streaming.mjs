// Streaming libraries: Alex adds a streaming movies library (the notice must be confirmed), adds a
// movie no server has from its page, sees it checked and shown with its release, finds it in the
// library and in Search, and presses Play: the player says what it's doing, then why it can't
// play (nobody seeds the test release). The library's "Not available" filter is there for admins.
// The library searches only the script's feed (its Indexers choice), and offers French and
// English: the release names no language (English), so it leaves when English is turned off; Sam's languages are his own.
// Usage: BASE_URL=http://localhost:18802 TMDB_KEY=… BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/streaming.mjs
// The server has an `alex` / "a long password" owner. TMDB is live (the key is set on the server);
// the indexer is a Torznab feed this script serves, listing one 1080p release of The Matrix.
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const tmdbKey = process.env.TMDB_KEY
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
if (!tmdbKey) throw new Error('TMDB_KEY is needed: the server matches the movie on TMDB')
mkdirSync(out, { recursive: true })

const CAPS = `<caps><searching><search available="yes" supportedParams="q"/>
<movie-search available="yes" supportedParams="q,imdbid"/><tv-search available="yes" supportedParams="q,season,ep,tvdbid"/></searching></caps>`
const HASH = '0123456789abcdef0123456789abcdef01234567'
const FEED = `<rss xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel><item>
<title>The.Matrix.1999.1080p.BluRay.x264-E2E</title><guid>e2e-matrix</guid>
<link>magnet:?xt=urn:btih:${HASH}&amp;dn=The.Matrix.1999.1080p.BluRay.x264-E2E</link><size>8589934592</size>
<torznab:attr name="seeders" value="12"/><torznab:attr name="infohash" value="${HASH}"/><torznab:attr name="imdbid" value="0133093"/>
</item></channel></rss>`

/** The Torznab feed, on a free local port. */
function feed() {
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'application/xml')
    response.end(new URL(request.url, 'http://x').searchParams.get('t') === 'caps' ? CAPS : FEED)
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/api` })))
}

async function api(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  })
  if (!response.ok && response.status !== 404) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
  return response.status === 204 ? null : response.json().catch(() => null)
}

async function run(name, indexerUrl) {
  let current = ''
  const step = (text) => console.log(`• [${name}] ${(current = text)}`)
  const { token } = await api('/auth/login', { method: 'POST', body: { username: 'alex', password: 'a long password' } })
  // A clean start: no streaming library or test indexer from an earlier run.
  for (const library of await api('/libraries', { token })) {
    if (library.source === 'indexers') await api(`/libraries/${library.id}`, { method: 'DELETE', token })
  }
  for (const indexer of await api('/indexers', { token })) {
    if (indexer.name === 'E2E feed') await api(`/indexers/${indexer.id}`, { method: 'DELETE', token })
  }
  await api('/indexers', { method: 'POST', token, body: { name: 'E2E feed', kind: 'torznab', url: indexerUrl } })
  await api('/settings/metadata', { method: 'PUT', token, body: { tmdb_api_key: tmdbKey } })
  const { public_key: key } = await api('/health')

  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(`${current}: ${e.message}`))
  try {
    step('sign in')
    await page.goto(`${base}/login`)
    await page.getByLabel('Username').fill('alex')
    await page.getByLabel('Password').fill('a long password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL(`${base}/`)
    await shown(page)

    step('add a streaming movies library: the notice comes first')
    await page.goto(`${base}/server/${key}/libraries`)
    await page.getByRole('button', { name: 'Add library' }).click()
    const dialog = page.getByRole('dialog')
    const streaming = dialog.getByRole('button', { name: /Your indexers \(streaming\)/ })
    await streaming.focus()
    await page.keyboard.press('Enter')
    if ((await streaming.getAttribute('aria-pressed')) !== 'true') throw new Error('the keyboard did not choose streaming')
    if (await dialog.getByRole('button', { name: 'Network shares' }).count()) throw new Error('folders are still asked for')
    await dialog.getByLabel('Name').fill('Stream movies')
    // Only titles asked for: no daily lists, no feed titles.
    await dialog.getByLabel(/Popular, trending and upcoming titles/).uncheck()
    await dialog.getByLabel(/Titles new on your indexers/).uncheck()
    // Only the script's feed: every other indexer unchecked.
    await dialog.getByLabel('Only these').check()
    for (const box of await dialog.getByRole('group', { name: 'Indexers' }).getByRole('checkbox').all()) {
      const label = await box.evaluate((el) => el.closest('label')?.textContent ?? '')
      if (label.includes('E2E feed')) await box.check()
      else await box.uncheck()
    }
    const offered = dialog.getByRole('group', { name: /Languages offered/ })
    await offered.getByLabel('French').check()
    await offered.getByLabel('English').check()
    const add = dialog.getByRole('button', { name: 'Add library' })
    if (await add.isEnabled()) throw new Error('the library could be added before the notice was read')
    await page.screenshot({ path: `${out}/streaming-${name}-dialog.png` })
    await dialog.getByLabel('I understand').check()
    await add.click()
    await dialog.waitFor({ state: 'detached' })
    await page.getByText(/Streaming$/).first().waitFor()
    const feedId = (await api('/indexers', { token })).find((i) => i.name === 'E2E feed').id
    const created = (await api('/libraries', { token })).find((l) => l.name === 'Stream movies')
    if (JSON.stringify(created.indexer_ids) !== JSON.stringify([feedId])) throw new Error(`the library searches ${JSON.stringify(created.indexer_ids)}`)
    if (JSON.stringify(created.languages) !== '["eng","fre"]') throw new Error(`the library offers ${JSON.stringify(created.languages)}`)
    // Both chosen, whatever Alex's own languages are.
    await api(`/libraries/${created.id}/languages`, { method: 'PUT', token, body: { languages: ['eng', 'fre'] } })

    step('add The Matrix from its page')
    await page.goto(`${base}/title/tmdb-603`)
    await page.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name: 'Add to Stream movies' }).click()
    // The page becomes the library's title (its address may stay the same).
    await page.getByText(/^(Streams ·|Checking sources|No release)/).first().waitFor()
    const titlePage = page.url()

    step('it is checked, then shown with its release')
    let line = ''
    for (let n = 0; n < 60 && !line.startsWith('Streams'); n++) {
      await page.goto(titlePage)
      await page.getByRole('heading', { level: 1 }).waitFor()
      line = ((await page.getByText(/^(Streams ·|Checking sources|No release)/).first().textContent({ timeout: 5_000 }).catch(() => '')) ?? '').trim()
      if (!line.startsWith('Streams')) await page.waitForTimeout(2000)
    }
    if (!/^Streams · 1080p Blu-ray · 12 seeders/.test(line)) throw new Error(`the title says "${line}"`)
    await page.screenshot({ path: `${out}/streaming-${name}-title.png` })

    step('in the library, and in Search')
    const libraries = await api('/libraries', { token })
    const library = libraries.find((l) => l.source === 'indexers')
    await page.goto(`${base}/libraries/${key}/${library.id}`)
    await page.getByRole('link', { name: /The Matrix/ }).first().waitFor()
    await page.getByRole('button', { name: 'Not available' }).waitFor()
    step('without English, the English release’s title leaves; with it, it’s back')
    const languages = page.getByRole('group', { name: 'Languages' })
    const english = languages.getByRole('button', { name: 'English' })
    await english.click()
    await page.getByRole('link', { name: /The Matrix/ }).first().waitFor({ state: 'detached' })
    if ((await english.getAttribute('aria-pressed')) !== 'false') throw new Error('English is still on')
    await page.screenshot({ path: `${out}/streaming-${name}-languages.png` })
    step('Sam chooses his own: he still has the English title, and English stays his when Alex drops it')
    const sam = (await api('/users', { token })).find((u) => u.username === 'sam')
    await api(`/users/${sam.id}/libraries`, { method: 'PUT', token, body: { library_ids: [library.id] } })
    const his = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    await his.goto(`${base}/login`)
    await his.getByLabel('Username').fill('sam')
    await his.getByLabel('Password').fill('a long password')
    await his.getByRole('button', { name: 'Sign in' }).click()
    await his.waitForURL(`${base}/`)
    await shown(his)
    await his.goto(`${base}/libraries/${key}/${library.id}`)
    await his.getByRole('link', { name: /The Matrix/ }).first().waitFor()
    await his.getByRole('group', { name: 'Languages' }).getByRole('button', { name: 'English', pressed: true }).waitFor()
    await his.context().close()
    await english.click()
    await page.getByRole('link', { name: /The Matrix/ }).first().waitFor()
    await page.goto(`${base}/search?q=matrix`)
    await page.getByText('The Matrix').first().waitFor()

    step('Play says what it does, then why it can’t play')
    await page.goto(titlePage)
    await page.getByRole('button', { name: /Stream from/ }).click()
    await page.getByRole('menuitem', { name: /Stream movies/ }).click()
    await page.getByText(/Finding a source…|Connecting to peers…/).first().waitFor({ timeout: 30_000 })
    await page.screenshot({ path: `${out}/streaming-${name}-starting.png` })
    await page.getByText(/can’t be streamed right now/).waitFor({ timeout: 240_000 })
    await page.screenshot({ path: `${out}/streaming-${name}-failed.png` })
  } catch (e) {
    await page.screenshot({ path: `${out}/streaming-${name}-failed-step.png` })
    throw new Error(`[${name}] ${current}: ${e.message}`)
  } finally {
    await browser.close()
  }
  if (errors.length) throw new Error(`[${name}] page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] streaming`)
}

const { server, url } = await feed()
try {
  for (const name of browsers) await run(name, url)
} finally {
  server.close()
}
