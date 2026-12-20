// Wanted, episode by episode and on its own: Alex adds The Wire with no episode to get, checks one, and the
// next scheduled check (every 5 minutes, or every day) downloads that one alone and files it under its name.
// All, only new and none set every episode, and any one can still be switched. A source keeping French only
// shows no English release, and a release without a language counts as what that source's are. Once every
// episode asked for is in, the show leaves Wanted, and Alex's webhook gets one "Downloaded" naming both episodes.
// Usage: BASE_URL=… SEEDER_URL=… SERIES=<an empty folder> OUT_DIR=… node tests/e2e/wanted-episodes.mjs
// The servers are as in release-to-library.mjs, with a minute of the schedule lasting a second
// (LITHIUM_MONITOR_MINUTE_SECONDS=1), and notices waiting 10 seconds of quiet (LITHIUM_NOTIFY_QUIET_SECS=10).
// The episodes' names come from TVmaze.
import { readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { film, lookUp, seeder, signIn, swarm, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const series = process.env.SERIES
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const net = await swarm()
const episodes = [1, 2, 3].map((n) => net.torrent(film(join(out, 'made', `The.Wire.S01E0${n}.1080p.WEB-DL.x264-LITH.mp4`), { seconds: 6, hue: n * 60 })))
const source = await seeder(process.env.SEEDER_URL, net)
await source.seed(...episodes)

// A stand-in webhook: the notices Alex gets.
const notices = []
const hook = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  notices.push(JSON.parse(Buffer.concat(chunks)))
  res.end('{}')
})
await new Promise((ok) => hook.listen(0, '127.0.0.1', ok))

const api = await session(base)
await api.post('/me/channels', { kind: 'webhook', secret: `http://127.0.0.1:${hook.address().port}/` })
await api.put('/me/notifications', { on: true, kinds: { 'download.done': true } })
await api.post('/libraries', { name: 'Series', kind: 'shows', folders: [series] })
await api.post('/indexers', { name: 'Local feed', kind: 'torznab', url: net.feed })
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`
const downloaded = async () => (await api.get('/downloads')).downloads.map((d) => d.name).sort()
const files = () => readdirSync(series, { recursive: true }).filter((f) => f.endsWith('.mp4')).sort()
/** The schedule's checks so far: they ask for the newest releases, of no title. */
const checks = () => net.searches.filter((s) => !s.get('q') && !s.get('tvdbid')).length

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
let page
try {
  page = await signIn(browser, base, errors)
  const pick = async (field, option) => {
    await page.getByRole('combobox', { name: field }).click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  const every = async (option) => {
    await page.goto(server('/settings/downloads'))
    await shown(page)
    await page.locator('summary').filter({ hasText: 'Looking for releases' }).click()
    await pick('Check the indexers for wanted items', option)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('button', { name: 'Saved', exact: true }).waitFor()
  }
  const get = (n) => page.getByRole('checkbox', { name: `Get S01E0${n}` })
  const episode = (n) => page.getByRole('listitem').filter({ has: get(n) })

  step('checks once a day: nothing is asked of the source meanwhile')
  await every('Every day')

  step('The Wire joins Wanted with no episode to get')
  await page.goto(server('/wanted?kind=show'))
  await page.getByRole('main').getByRole('button', { name: /Add a show/ }).first().click()
  const dialog = page.getByRole('dialog')
  await lookUp(dialog, 'The Wire', /^The Wire \(2002\)/)
  await dialog.getByRole('combobox', { name: 'Library' }).click()
  await page.getByRole('option', { name: 'Series', exact: true }).click()
  await dialog.getByRole('radio', { name: 'None for now' }).check()
  await dialog.getByRole('button', { name: 'Add show', exact: true }).click()
  await episode(1).getByText('Not wanted').waitFor()
  const entry = page.url()

  step('all episodes, only new ones (the show is over: none), then none: each sets the list')
  await pick('Episodes to get', 'All episodes')
  await episode(3).getByText('Looking for a release').waitFor()
  if (!(await get(1).isChecked())) fail('S01E01 isn’t asked for with All episodes')
  await pick('Episodes to get', 'Only new episodes')
  await episode(3).getByText('Not wanted').waitFor()
  await pick('Episodes to get', 'None')
  await page.getByRole('combobox', { name: 'Episodes to get' }).getByText('None', { exact: true }).waitFor()

  step('one episode checked, from the keyboard: it’s looked for, the others aren’t')
  await get(2).focus()
  await page.keyboard.press('Space')
  await episode(2).getByText('Looking for a release').waitFor()
  await page.getByRole('combobox', { name: 'Episodes to get' }).getByText('Only those checked').waitFor()
  await page.screenshot({ path: `${out}/episodes.png` })

  step('a source in French only: its English release isn’t offered; one without a language is French there')
  const french = net.release(episodes[1], { title: 'The.Wire.S01E02.FRENCH.1080p.WEB-DL.x264-LITH' })
  const english = net.release(episodes[1], { title: 'The.Wire.S01E02.ENGLISH.1080p.WEB-DL.x264-LITH' })
  const plain = net.release(episodes[1])
  net.releases = [french, english, plain]
  const setSource = async (change) => {
    await page.goto(server('/settings/indexers'))
    await page.getByRole('button', { name: 'Edit Local feed' }).click()
    await change()
    await page.getByRole('button', { name: 'Save and test' }).click()
    await page.getByRole('button', { name: 'Save and test' }).waitFor({ state: 'detached' })
  }
  const offered = async (...expected) => {
    await page.goto(entry)
    await episode(2).getByRole('button', { name: 'Releases' }).click()
    const list = episode(2).getByRole('list').getByRole('listitem')
    await list.first().waitFor()
    const titles = (await list.allInnerTexts()).map((t) => t.split('\n')[0].trim()).sort()
    const want = expected.map((r) => r.title).sort()
    if (titles.join() !== want.join()) fail(`the source offers ${titles.join(', ')}; not ${want.join(', ')}`)
  }
  const language = (name) => page.getByRole('checkbox', { name, exact: true })
  await offered(french, english, plain)
  await setSource(() => language('French').check())
  await offered(french)
  await setSource(() => pick('Language of untagged releases', 'French'))
  await offered(french, plain)
  await setSource(async () => {
    await language('French').uncheck()
    await pick('Language of untagged releases', 'The original (English)')
  })

  step('a second episode checked: E03')
  await page.goto(entry)
  await get(3).click()
  await episode(3).getByText('Looking for a release').waitFor()

  step('every 5 minutes: the next check downloads the checked episodes, and only those')
  const before = checks()
  if (before > 1) fail(`the source was asked ${before} times while set to every day`)
  net.releases = episodes.map((e) => net.release(e))
  await every('Every 5 minutes')
  await until('the episodes are in the library', () => files().length === 2, 60_000)
  if (files().join() !== 'The Wire/Season 01/E02 The Detail.mp4,The Wire/Season 01/E03 The Buys.mp4') fail(`the library holds ${files().join(', ')}`)
  if (!readFileSync(join(series, files()[0])).equals(readFileSync(episodes[1].path))) fail('the episode differs from the one seeded')
  const checked = checks()
  await until('two more checks', () => checks() >= checked + 2, 60_000)
  if ((await downloaded()).join() !== [episodes[1].name, episodes[2].name].sort().join()) fail(`it downloaded ${await downloaded()}`)

  step('one "Downloaded" for both, naming them')
  const done = () => notices.filter((n) => n.key === 'download.done')
  await until('the Downloaded notice', () => done().length, 60_000)
  // Past the quiet window again: nothing more came.
  await new Promise((r) => setTimeout(r, 12_000))
  if (JSON.stringify(done().map((n) => `${n.title}: ${n.body}`)) !== '["Downloaded: The Wire, S1 E2–E3"]') fail(`told: ${JSON.stringify(done())}`)

  step('that was all it wanted: the show leaves Wanted')
  await page.goto(server('/wanted?kind=show'))
  await page.getByText('No shows wanted yet.').waitFor()

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/failed.png`, fullPage: true })
  throw e
} finally {
  await browser.close()
  net.close()
  hook.close()
}
