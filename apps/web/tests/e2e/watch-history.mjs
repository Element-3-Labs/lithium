// Watch history: Settings → Watch history. Connect Trakt shows a code; once approved on Trakt (the
// stand-in's /approve), Lithium links by itself and its first sync marks Heat watched here. A
// Letterboxd diary file is imported, and the films watched here export in Letterboxd's format.
// From the keyboard, the page lands on its first action.
// Usage: BASE_URL=http://localhost:18880 TRAKT_URL=<the stand-in> OUT_DIR=… node tests/e2e/watch-history.mjs
// The server's owner is `alex` ("a long password"); its Trakt is the stand-in (LITHIUM_TRAKT_URL).
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const trakt = process.env.TRAKT_URL
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const call = (path, init) => page.evaluate(async ([path, init]) => (await fetch(`/api/v1${path}`, init)).json(), [path, init])
  const movies = (await call('/libraries')).find((l) => l.name === 'Movies')
  const heat = (await call(`/libraries/${movies.id}/items`)).items.find((i) => i.title === 'Heat') ?? fail('no Heat in the fixture')
  if (heat.year !== 1995) fail(`the fixture's Heat is from ${heat.year}`)

  step('Settings → Watch history: Connect Trakt shows a code to enter on Trakt')
  await page.goto(`${base}/settings/watch-history`)
  const traktCard = page.getByRole('region', { name: 'Trakt' })
  await traktCard.getByRole('button', { name: 'Connect Trakt' }).click()
  await traktCard.getByText('E2E1').waitFor()
  await traktCard.getByText('Waiting for Trakt…').waitFor()
  await page.screenshot({ path: `${out}/watch-history-code.png` })

  step('approved on Trakt: linked by itself, and the first sync marks Heat watched')
  await fetch(`${trakt}/approve`)
  await traktCard.getByText('alex-trakt').waitFor({ timeout: 15_000 })
  await traktCard.getByText(/Synced .*1 added here/).waitFor({ timeout: 15_000 })
  const after = await call(`/items/${heat.id}`)
  if (!after.watched) fail('Heat isn’t watched after the sync')
  await page.screenshot({ path: `${out}/watch-history-linked.png` })

  step('Sync now runs again without error')
  await traktCard.getByRole('button', { name: 'Sync now' }).click()
  await traktCard.getByRole('button', { name: 'Sync now' }).waitFor()
  if (await traktCard.getByRole('alert').count()) fail(`Trakt shows an error: ${await traktCard.getByRole('alert').innerText()}`)

  step('Letterboxd files: a diary imported, watched films exported')
  await page.getByRole('button', { name: /Letterboxd files/ }).click()
  const diary = 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-02-01,Heat,1995,https://boxd.it/a,4.5,,,2024-01-31\n2024-02-01,Not Here At All,2001,https://boxd.it/b,3,,,2024-01-30\n'
  await page.getByLabel('Import your Letterboxd data').setInputFiles({ name: 'diary.csv', mimeType: 'text/csv', buffer: Buffer.from(diary) })
  await page.getByText(/added from 2 rows; 1 films aren’t in your libraries/).waitFor()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export for Letterboxd' }).click()])
  const csv = readFileSync(await download.path(), 'utf8')
  if (!csv.startsWith('Title,Year,tmdbID,imdbID,WatchedDate,Rating10\n')) fail(`the export starts ${csv.slice(0, 60)}`)
  if (!/^Heat,1995,[^,]*,[^,]*,\d{4}-\d{2}-\d{2},9$/m.test(csv)) fail(`Heat isn't exported with its rating: ${csv}`)

  step('from the keyboard (TV), the page lands on Sync now')
  const tv = await context.newPage()
  await tv.goto(`${base}/?tv=1`)
  await shown(tv)
  await tv.goto(`${base}/settings/watch-history`)
  await tv.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Sync now', null, { timeout: 10_000 })

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} finally {
  await browser.close()
}
