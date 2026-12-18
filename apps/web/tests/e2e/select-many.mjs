// Monitor from a menu, and several items selected at once. An artist's menu says Monitor, then Unmonitor.
// In Movies, Select ticks films with the keyboard and a Shift-click range; Mark watched and Add to playlist…
// act on all of them. Two artists are monitored and unmonitored together; search results go to the queue; an
// artist's albums play; Fix match… walks the selected films one by one. Rita, not an admin, gets no Monitor,
// Refresh metadata or Fix match….
// Usage: BASE_URL=… DB=… node tests/e2e/select-many.mjs
// The server is the golden fixture: `alex` (owner) and `rita`, the films Heat, Night Sky and Test Pattern, the
// artists Daft Punk and Muse.
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { PASSWORD, session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { signIn, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const db = process.env.DB
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', db, statement]).toString().trim()

const api = await session(base)
const find = async (title, kind) => {
  const found = await api.get(`/search?q=${encodeURIComponent(title)}`)
  return (found.items ?? found).find((i) => i.title === title && i.kind === kind) ?? fail(`no ${kind} “${title}”`)
}
const daft = await find('Daft Punk', 'artist')
const muse = await find('Muse', 'artist')
// Monitoring an artist needs their MusicBrainz id: the fixture's are matched offline, so some may lack one.
for (const [artist, mbid] of [[daft, '056e4f3e-d505-4dad-8ec1-d04f521cbb56'], [muse, '9c9f1380-2516-4fc9-a3e6-f9f61941d090']]) {
  if (!artist.external_ids?.musicbrainz) sql(`UPDATE items SET external_ids = json_set(coalesce(external_ids, '{}'), '$.musicbrainz', '${mbid}') WHERE id = ${artist.id}`)
}
const monitored = async (item) => (await api.get(`/items/${item.id}/monitoring`)).monitored

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
try {
  const page = await signIn(browser, base, errors)
  const bar = page.getByRole('toolbar', { name: 'Selected items' })
  const tile = (name) => page.locator('main').getByRole('checkbox', { name: new RegExp(`^${name}`) }).first()
  const library = async (name) => {
    const href = await page.locator('a[href*="/libraries/"]').filter({ hasText: new RegExp(`^${name}$`) }).first().getAttribute('href')
    await page.goto(base + href)
    await page.getByRole('heading', { level: 1, name }).waitFor()
    await shown(page)
  }
  const select = () => page.locator('main').getByRole('button', { name: 'Select', exact: true }).first().click()
  const toasted = (text) => page.locator('[data-sonner-toast]').filter({ hasText: text }).first().waitFor({ timeout: 15_000 })

  step("an artist's menu: Monitor, then Unmonitor")
  await library('Music')
  await page.locator('main a[href^="/title/"]').filter({ hasText: 'Daft Punk' }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Monitor', exact: true }).click()
  await toasted('Monitoring Daft Punk')
  if (!(await monitored(daft))) fail('Daft Punk was not monitored')
  await page.locator('main a[href^="/title/"]').filter({ hasText: 'Daft Punk' }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Unmonitor', exact: true }).click()
  await toasted('Daft Punk is no longer monitored')
  if (await monitored(daft)) fail('Daft Punk stayed monitored')

  step('two artists selected: Monitor both, then Unmonitor both')
  await select()
  await tile('Daft Punk').click()
  await tile('Muse').click()
  await bar.getByText('2 selected').waitFor()
  if (await bar.getByRole('button', { name: 'Mark watched' }).count()) fail('music offered Mark watched')
  await bar.getByRole('button', { name: 'Monitor', exact: true }).click()
  await toasted('2 items monitored')
  if (!(await monitored(daft)) || !(await monitored(muse))) fail('both artists should be monitored')
  await select()
  await tile('Daft Punk').click()
  await tile('Muse').click()
  if (await bar.getByRole('button', { name: 'Monitor', exact: true }).count()) fail('Monitor offered for monitored artists')
  await bar.getByRole('button', { name: 'Unmonitor' }).click()
  await toasted('2 items no longer monitored')
  if ((await monitored(daft)) || (await monitored(muse))) fail('both artists should be unmonitored')

  step('Movies: Select, tick with the keyboard, Shift-click a range')
  await library('Movies')
  await select()
  const films = page.locator('main').getByRole('checkbox')
  const count = await films.count()
  if (count < 3) fail(`only ${count} films`)
  await films.nth(0).focus()
  await page.keyboard.press('Enter')
  await bar.getByText('1 selected').waitFor()
  await page.keyboard.press('Space')
  await bar.getByText('Pick items').waitFor()
  await page.keyboard.press('Space')
  await bar.getByText('1 selected').waitFor()
  await films.nth(2).click({ modifiers: ['Shift'] })
  await bar.getByText('3 selected').waitFor()
  if ((await page.locator('main [role="checkbox"][aria-checked="true"]').count()) !== 3) fail('the range did not tick three films')
  // The library holds the three films: all of them are ticked.
  const picked = await Promise.all(['Heat', 'Night Sky', 'Test Pattern'].map(async (title) => (await find(title, 'movie')).id))

  step('Mark watched marks all three')
  await bar.getByRole('button', { name: 'Mark watched' }).click()
  await toasted('3 items marked watched')
  for (const id of picked) if (!(await api.get(`/items/${id}`)).watched) fail(`film ${id} not watched`)
  if (await bar.count()) fail('selecting did not end after the action')

  step('Add to playlist… puts them in a new playlist')
  await select()
  for (const i of [0, 1, 2]) await films.nth(i).click()
  if (await bar.getByRole('button', { name: 'Mark watched' }).count()) fail('Mark watched offered on watched films')
  await bar.getByRole('button', { name: 'Mark unwatched' }).waitFor()
  await bar.getByRole('button', { name: 'Add to playlist…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add to playlist' })
  await dialog.getByLabel('New playlist name').fill('Picked films')
  await dialog.getByRole('button', { name: 'Create' }).click()
  const playlist = await until('the playlist holds the three films', async () => {
    const all = await api.get('/playlists')
    const made = (all.items ?? all).find((p) => p.name === 'Picked films')
    return made && (await api.get(`/playlists/${made.id}`)).entries.length === 3 && made
  })

  step('Fix match… walks the selected films one by one')
  await select()
  await films.nth(0).click()
  await films.nth(1).click()
  await bar.getByRole('button', { name: 'Fix match…' }).click()
  const fix = page.getByRole('dialog', { name: /Fix match/ })
  await fix.getByText('1 of 2').waitFor()
  await page.keyboard.press('Shift+Enter')
  await fix.getByText('2 of 2').waitFor()
  await page.keyboard.press('Escape')
  await fix.waitFor({ state: 'hidden' })

  step('search results: select, Add to queue')
  await page.goto(`${base}/search?q=${encodeURIComponent('Daft Punk')}`)
  await shown(page)
  await select()
  await tile('Daft Punk').click()
  await bar.getByRole('button', { name: 'Add to queue' }).click()
  await until('the queue holds Daft Punk', () => page.evaluate(() => (JSON.parse(localStorage.getItem('lithium-queue') ?? 'null')?.items?.length ?? 0) > 0), 10_000)

  step("an artist's albums: select, Play")
  await page.goto(`${base}/title/${encodeURIComponent(`mb-${sql(`SELECT json_extract(external_ids, '$.musicbrainz') FROM items WHERE id = ${daft.id}`)}`)}`)
  await shown(page)
  await select()
  await tile('Discovery').click()
  await bar.getByRole('button', { name: 'Play', exact: true }).click()
  await page.getByRole('button', { name: /^Pause/ }).first().waitFor({ timeout: 20_000 })

  step('Rita, not an admin, gets no Monitor, Refresh metadata or Fix match…')
  const users = await api.get('/users')
  const movies = (await api.get('/libraries')).find((l) => l.name === 'Movies')
  await api.put(`/users/${(users.items ?? users).find((u) => u.username === 'rita').id}/libraries`, { library_ids: [movies.id] })
  const rita = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  rita.on('pageerror', (e) => errors.push(e.message))
  await rita.goto(`${base}/login`)
  await rita.getByLabel('Username').fill('rita')
  await rita.getByLabel('Password').fill(PASSWORD)
  await rita.getByRole('button', { name: 'Sign in' }).click()
  await rita.waitForURL(`${base}/`)
  await shown(rita)
  await rita.goto(base + (await rita.locator('a[href*="/libraries/"]').filter({ hasText: /^Movies$/ }).first().getAttribute('href')))
  await rita.getByRole('heading', { level: 1, name: 'Movies' }).waitFor()
  await rita.locator('main').getByRole('button', { name: 'Select', exact: true }).click()
  await rita.locator('main').getByRole('checkbox').first().click()
  const ritaBar = rita.getByRole('toolbar', { name: 'Selected items' })
  await ritaBar.getByRole('button', { name: 'Mark watched' }).waitFor()
  for (const name of ['Monitor', 'Refresh metadata', 'Fix match…']) if (await ritaBar.getByRole('button', { name, exact: true }).count()) fail(`Rita was offered ${name}`)
  await api.del(`/playlists/${playlist.id}`)
  if (errors.length) fail(`page errors: ${errors.join('; ')}`)
  console.log('select-many: ok')
} catch (e) {
  for (const [i, shot] of browser.contexts().flatMap((c) => c.pages()).entries()) await shot.screenshot({ path: `${process.env.OUT_DIR ?? '.'}/select-many-failed-${i}.png` })
  throw e
} finally {
  await browser.close()
}
