// *arr import: a Radarr card has no library or sync any more, only Import…; the dialog lists what
// each monitored title becomes, a library per wanted one, and imports the chosen rows. The Wanted
// page's Music tab lists the monitored artists.
// Usage: BASE_URL=http://localhost:18802 FOLDER=/an/empty/folder BROWSERS=chrome OUT_DIR=… node tests/e2e/arr-import.mjs
// The server has an `alex` / "a long password" owner account and no connection. Radarr's answers
// (the import list and result, the monitored artists) are stubbed in the browser.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const folder = process.env.FOLDER
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
if (!folder) throw new Error('FOLDER is needed: an empty folder for a movies library')
mkdirSync(out, { recursive: true })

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
  const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`

  step('two movies libraries and a Radarr connection')
  mkdirSync(join(folder, 'docs'), { recursive: true })
  const { films, docs, radarr } = await page.evaluate(async (folder) => {
    const post = async (path, body) => (await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()
    const libraries = await (await fetch('/api/v1/libraries')).json()
    const films = libraries.find((l) => l.name === 'Import films') ?? (await post('/api/v1/libraries', { name: 'Import films', kind: 'movies', folders: [folder] }))
    const docs = libraries.find((l) => l.name === 'Import docs') ?? (await post('/api/v1/libraries', { name: 'Import docs', kind: 'movies', folders: [`${folder}/docs`] }))
    const connections = await (await fetch('/api/v1/integrations')).json()
    const radarr = connections.find((c) => c.kind === 'radarr') ?? (await post('/api/v1/integrations', { kind: 'radarr', url: 'http://127.0.0.1:9', secret: 'e2e' }))
    return { films: films.id, docs: docs.id, radarr: radarr.id }
  }, folder)

  const rows = [
    { key: 1, kind: 'movie', title: 'Buzz Lightyear of Star Command: The Adventure Begins Again and Again', year: 2000, poster: null, state: 'monitor', item_id: 7, library_id: films },
    { key: 2, kind: 'movie', title: 'Dune', year: 2021, poster: null, state: 'want', item_id: null, library_id: null, suggested_library_id: docs },
    { key: 3, kind: 'movie', title: 'Heat', year: 1995, poster: null, state: 'monitored', item_id: 8, library_id: films },
    { key: 4, kind: 'movie', title: 'Alien', year: 1979, poster: null, state: 'elsewhere', item_id: null, library_id: null },
  ]
  let posted = null
  await page.route(new RegExp(`/api/v1/integrations/${radarr}/import$`), (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: rows })
    posted = route.request().postDataJSON()
    route.fulfill({ json: { counts: { monitored: 1, added: 1 }, unmatched: [] } })
  })

  // One AI model, which puts Dune in the films library.
  await page.route(/\/api\/v1\/models$/, (route) => route.fulfill({ json: [{ id: 1, name: 'Claude', kind: 'anthropic', model: 'claude-opus-5-5', endpoint: '', key_set: true }] }))
  await page.route(new RegExp(`/api/v1/integrations/${radarr}/import/placement$`), (route) => route.fulfill({ json: [{ key: 2, library_id: films }] }))

  step('the Radarr card: no library, no Sync now, an Import… button')
  await page.goto(server('/settings/connections'))
  await page.getByRole('button', { name: /Radarr/ }).first().click()
  await page.getByText('Connected: import its titles any time.').first().waitFor()
  if (await page.getByText('Into the library').count()) throw new Error('the library choice is still there')
  if (await page.getByRole('button', { name: 'Sync now' }).count()) throw new Error('Sync now is still on an *arr card')
  await page.getByRole('button', { name: 'Import…' }).click()

  step('the dialog: what each becomes; the monitored and elsewhere rows can’t be chosen')
  const dialog = page.getByRole('dialog', { name: 'Import from Radarr' })
  step('Only missing, to start: just Dune; off shows the rest')
  await dialog.getByText('1 of 4: not in a library').waitFor()
  if (await dialog.getByText('Already monitored').count()) throw new Error('Only missing shows a monitored title')
  await dialog.getByRole('button', { name: 'Import 1' }).waitFor()
  await dialog.getByRole('switch', { name: 'Only missing' }).click()
  await dialog.getByText('will be monitored').waitFor()
  await dialog.getByText('Already monitored').waitFor()
  await dialog.getByText(/In Radarr’s files, not in a library/).waitFor()
  if (!(await dialog.getByRole('checkbox', { name: 'Import Heat' }).isDisabled())) throw new Error('an already monitored row can be chosen')
  if (!(await dialog.getByRole('checkbox', { name: 'Import Alien' }).isDisabled())) throw new Error('an elsewhere row can be chosen')
  step('Dune starts in its likeliest library; the AI model moves it')
  const duneLibrary = dialog.getByRole('combobox', { name: 'Library for Dune' })
  if (!(await duneLibrary.textContent()).includes('Import docs')) throw new Error('Dune isn’t in its suggested library')
  await dialog.getByRole('button', { name: 'Ask Claude' }).click()
  await page.getByText('Claude placed 1 of 1 titles.').waitFor()
  if (!(await duneLibrary.textContent()).includes('Import films')) throw new Error('the AI model’s choice isn’t applied')
  step('Select none clears every row, Select all picks them again')
  await dialog.getByRole('checkbox', { name: 'Select none' }).click()
  await dialog.getByRole('button', { name: 'Import 0' }).waitFor()
  await dialog.getByRole('checkbox', { name: 'Select all' }).click()
  await dialog.getByRole('button', { name: 'Import 2' }).waitFor()
  await dialog.getByRole('switch', { name: 'Search for them now' }).click()
  await page.screenshot({ path: `${out}/arr-import-${name}.png` })
  await dialog.getByRole('button', { name: 'Import 2' }).click()
  await page.getByText('Radarr: 1 now monitored · 1 added to Wanted').waitFor()
  const sorted = posted?.items.sort((a, b) => a.key - b.key)
  if (JSON.stringify(sorted) !== JSON.stringify([{ key: 1, library_id: null }, { key: 2, library_id: films }]) || posted.search !== true) throw new Error(`posted ${JSON.stringify(posted)}`)

  step('Wanted · Music lists the monitored artists; one is stopped')
  let artists = [{ id: 5, name: 'Sia', mbid: 'a-sia', library_id: 1, monitor: 'all', added_at: '2026-12-01T00:00:00Z', checked_at: null }]
  await page.route(/\/api\/v1\/monitored-artists(\/\d+)?$/, (route) => {
    if (route.request().method() === 'DELETE') {
      artists = []
      return route.fulfill({ status: 204 })
    }
    route.fulfill({ json: artists })
  })
  await page.goto(server('/wanted?kind=album'))
  // Music shows one tile per artist; opened, the artist's monitoring and Stop monitoring.
  const sia = page.getByRole('list', { name: 'Artists' }).getByRole('link', { name: /^Sia\b.*Every album/ })
  await sia.click()
  await page.getByText('Monitored: every album join Wanted.').waitFor()
  await page.getByRole('button', { name: 'Stop monitoring' }).click()
  await page.getByRole('list', { name: 'Artists' }).getByRole('link', { name: /^Sia\b/ }).waitFor({ state: 'detached' })

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  await browser.close()
}

for (const name of browsers) await run(name)
console.log('arr-import: all passed')
