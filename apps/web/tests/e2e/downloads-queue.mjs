// Downloads, queue and speed: Move to top / bottom, Start now, "Speed and sharing…" and Stop
// sharing, each from a download's menu and from a selection. The downloads API is stubbed.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/downloads-queue.mjs
// The server has an `alex` / "a long password" owner account.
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

const download = (id, name, extra) => ({
  id, name, release_title: name, info_hash: `${id}`.repeat(40).slice(0, 40), state: 'downloading', progress: 0.4, size: 4e9, downloaded: 1.6e9,
  download_speed: 1e6, upload_speed: 0, peers: 3, seeds: 2, ratio: 0, uploaded: 0, playable: false, episodes: [], added_at: '2026-12-05T10:00:00Z', start_now: false, ...extra,
})
const done = { state: 'seeding', progress: 1, completed_at: '2026-12-05T11:00:00Z', indexer_name: 'Example Tracker' }
const list = [
  download(1, 'Alien.1979', { queue_position: 0 }),
  download(2, 'Brazil.1985', { state: 'waiting', queue_position: 1, queue_place: 1, download_speed: 0 }),
  download(3, 'Casino.1995', { state: 'waiting', queue_position: 2, queue_place: 2, download_speed: 0 }),
  download(4, 'Dune.2021', done),
  download(5, 'Fargo.1996', done),
]
const byId = (id) => list.find((d) => d.id === Number(id))
const calls = []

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
await page.route(/\/api\/v1\/downloads\/(\d+)\/(position|start-now|stop-sharing|limits|sharing)$/, (route) => {
  const [, id, action] = route.request().url().match(/downloads\/(\d+)\/([\w-]+)$/)
  const body = route.request().postDataJSON()
  calls.push(body ? `${action} ${id} ${JSON.stringify(body)}` : `${action} ${id}`)
  const d = byId(id)
  if (action === 'start-now') Object.assign(d, { state: 'downloading', start_now: true, queue_place: null })
  if (action === 'stop-sharing') d.state = 'completed'
  if (action === 'limits' || action === 'sharing') Object.assign(d, body)
  route.fulfill({ status: 204 })
})

const menu = async (name, item) => {
  await page.getByRole('button', { name: `More for ${name}` }).click()
  await page.getByRole('menuitem', { name: item }).click()
}
const bar = page.getByRole('toolbar', { name: 'Selected downloads' })
/** Picks `names`, then runs the bar's `action`: on the bar, or under More when the line is full. */
const onSelection = async (names, action) => {
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  for (const name of names) await page.getByRole('checkbox', { name: `Select ${name}` }).click()
  if (await bar.getByRole('button', { name: action }).count()) await bar.getByRole('button', { name: action }).click()
  else {
    await bar.getByRole('button', { name: 'More' }).click()
    await page.getByRole('menuitem', { name: action }).click()
  }
}
const expectCalls = (want, what) => {
  check(JSON.stringify(calls) === JSON.stringify(want), `${what}: ${JSON.stringify(calls)}`)
  calls.length = 0
}

await page.goto(`${base}/server/${encodeURIComponent(key)}/downloads`)
await page.getByText('Casino.1995', { exact: true }).waitFor()

step('Move to top and Move to bottom, from the menu')
await page.getByRole('button', { name: 'More for Alien.1979' }).click()
check((await page.getByRole('menuitem', { name: 'Move to top' }).getAttribute('aria-disabled')) === 'true', 'the first can move to the top')
await page.getByRole('menuitem', { name: 'Move to bottom' }).click()
await page.waitForTimeout(200)
await menu('Casino.1995', 'Move to top')
await page.waitForTimeout(200)
expectCalls(['position 1 {"position":2}', 'position 3 {"position":0}'], 'top and bottom')

step('Move to top for a selection keeps the picked order')
await onSelection(['Casino.1995', 'Brazil.1985'], 'Move to top')
await page.getByText('Moved 2 downloads to the top').waitFor()
// The last picked goes up first: the first picked ends first in line.
expectCalls(['position 2 {"position":0}', 'position 3 {"position":0}'], 'selection to the top')

step('Start now from the menu runs a waiting download past the limit, and the row says so')
check(await page.getByText('Waiting · 1st in line').count(), 'Brazil waits 1st in line')
await menu('Brazil.1985', 'Start now')
await page.getByText('Downloading · started now').waitFor()
expectCalls(['start-now 2'], 'start now')

step('Start now for a selection takes only the waiting ones')
await onSelection(['Alien.1979', 'Casino.1995'], 'Start now')
await page.getByText('Started 1 download').waitFor()
expectCalls(['start-now 3'], 'selection start now')

step('Speed and sharing: its own caps and a custom goal')
await menu('Dune.2021', 'Speed and sharing…')
const dialog = page.getByRole('dialog', { name: 'Speed and sharing' })
await dialog.getByLabel('Download limit').fill('500')
await dialog.getByLabel('Upload limit').fill('50')
check(await dialog.getByText('Same as Example Tracker').count(), 'the first choice names its indexer')
// The D-pad navigation takes the arrows: a radio is picked with Space.
await dialog.getByRole('radio', { name: 'Custom' }).focus()
await page.keyboard.press('Space')
await dialog.getByLabel('Share ratio').fill('1.5')
await dialog.getByLabel('Seeding hours').fill('2')
await page.screenshot({ path: `${out}/downloads-queue-speed.png` })
await dialog.getByRole('button', { name: 'Save' }).click()
await dialog.waitFor({ state: 'hidden' })
expectCalls(['limits 4 {"download_limit":500,"upload_limit":50}', 'sharing 4 {"seed_ratio":1.5,"seed_minutes":120}'], 'speed and sharing')

step('opened again, it shows what was saved; changing only the goal leaves the caps (no restart)')
await menu('Dune.2021', 'Speed and sharing…')
check((await dialog.getByLabel('Download limit').inputValue()) === '500', 'the download cap is shown')
check((await dialog.getByLabel('Share ratio').inputValue()) === '1.5', 'the custom ratio is shown')
await dialog.getByRole('radio', { name: 'Always' }).focus()
await page.keyboard.press('Space')
await dialog.getByRole('button', { name: 'Save' }).click()
await dialog.waitFor({ state: 'hidden' })
expectCalls(['sharing 4 {"seed_ratio":0,"seed_minutes":0}'], 'sharing only')

step('Stop sharing, from the menu and for a selection (only the seeding ones)')
await menu('Dune.2021', 'Stop sharing')
await page.waitForTimeout(200)
expectCalls(['stop-sharing 4'], 'menu stop sharing')
await onSelection(['Alien.1979', 'Fargo.1996'], 'Stop sharing')
await page.getByText('Stopped sharing 1 download').waitFor()
expectCalls(['stop-sharing 5'], 'selection stop sharing')

check(!errors.length, `page errors: ${errors.join('; ')}`)
await browser.close()
console.log('downloads-queue: all passed')
