// What downloads do on their own, with real torrents: a .torrent saved in the watch folder starts by itself
// (a wrong one is set aside); under the free space asked for, downloads wait, and go on once there's room; the
// week painted from the keyboard holds them for an hour marked "No transfer", and turns "Limit speed" on for
// one marked "Limited"; a download nobody shares, and one that can't be written, each tell Alex with a pop-up.
// Usage: BASE_URL=… SEEDER_URL=… OUT_DIR=… DB=<the server's database> node tests/e2e/download-rules.mjs
// The servers are as in release-to-library.mjs. DB is changed with the sqlite3 CLI once: half an hour without
// peers can't be waited for.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'
import { film, seeder, signIn, swarm, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const out = process.env.OUT_DIR ?? '.impeccable/review'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const net = await swarm()
const make = (name, options) => net.torrent(film(join(out, 'made', `${name}.mp4`), options))
const walk = make('Night.Walk.x264-LITH', { seconds: 60, kbps: 3000 })
const blocked = make('Blocked.Clip.x264-LITH', { seconds: 4, hue: 90 })
const lonely = make('Lonely.Clip.x264-LITH', { seconds: 4, hue: 180 })
const source = await seeder(process.env.SEEDER_URL, net)
await source.seed(walk, blocked)
await source.limit(150)

const api = await session(base)
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`
const state = async (torrent) => (await api.get('/downloads')).downloads.find((d) => d.info_hash === torrent.hash)
const watched = join(out, 'watched')
mkdirSync(watched, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
// The system's pop-ups, recorded, as if Lithium were behind another window.
await context.addInitScript(() => {
  window.__notes = []
  window.Notification = class {
    static permission = 'granted'
    static requestPermission = async () => 'granted'
    constructor(title, options) {
      window.__notes.push(`${title}: ${options?.body ?? ''}`)
    }
  }
  document.hasFocus = () => false
})
const errors = []
let page
try {
  page = await signIn(context, base, errors)
  const row = (torrent) => page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('progressbar', { name: `${torrent.name} progress` }) })
  const openDownloads = async () => {
    await page.goto(server('/downloads'))
    await shown(page)
  }
  const openSettings = async (card) => {
    await page.goto(server('/settings/downloads'))
    await shown(page)
    await page.locator('summary').filter({ hasText: card }).focus()
    await page.keyboard.press('Enter')
  }
  const save = async () => {
    await page.getByRole('button', { name: 'Save', exact: true }).focus()
    await page.keyboard.press('Enter')
  }
  const saved = () => page.getByRole('button', { name: 'Saved', exact: true }).waitFor()
  /** Nothing more of `torrent` comes in, over three of the engine's rounds (2 s each). */
  const holds = async (torrent) => {
    const before = (await state(torrent)).downloaded
    await page.waitForTimeout(6000)
    const after = (await state(torrent)).downloaded
    if (after !== before) fail(`it still downloads: ${before} bytes, then ${after}`)
  }

  step('a watch folder that doesn’t exist is refused; a real one is kept')
  await openSettings('Folders')
  await page.getByLabel('Watch folder', { exact: true }).fill(join(out, 'nowhere'))
  await save()
  await page.getByRole('alert').getByText(/nowhere isn't a folder/).waitFor()
  await page.getByLabel('Watch folder', { exact: true }).fill(watched)
  await save()
  await saved()

  step('a .torrent saved there starts on its own; one that isn’t a torrent is set aside')
  writeFileSync(join(watched, 'walk.torrent'), walk.bytes)
  writeFileSync(join(watched, 'page.torrent'), '<html>not found</html>')
  await openDownloads()
  // The folder is looked at every 30 s.
  await row(walk).getByText(/^Downloading · /).waitFor({ timeout: 45_000 })
  await until('the folder says what became of them', () => readdirSync(watched).sort().join() === 'page.torrent.invalid,walk.torrent.added')
  await until('bytes arrive', async () => (await state(walk)).downloaded > 0)

  step('less free space than asked for: it waits, and says why')
  await openSettings('Folders')
  await page.getByLabel('Keep free space').fill('100000')
  await save()
  await saved()
  await openDownloads()
  await page.getByText('Downloads wait: low disk space').waitFor()
  await row(walk).getByText(/^Waiting/).waitFor()
  await holds(walk)
  await page.screenshot({ path: `${out}/low-disk.png` })

  step('room again: it goes on')
  const held = (await state(walk)).downloaded
  await openSettings('Folders')
  await page.getByLabel('Keep free space').fill('0')
  await save()
  await saved()
  await openDownloads()
  await page.getByText('Downloads wait: low disk space').waitFor({ state: 'hidden' })
  await row(walk).getByText(/^Downloading/).waitFor()
  await until('more bytes arrive', async () => (await state(walk)).downloaded > held)

  // This hour and the next, so an hour striking meanwhile changes nothing.
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  const hours = [0, 1].map((ahead) => {
    const at = new Date(Date.now() + ahead * 3_600_000)
    return `${days[(at.getDay() + 6) % 7]} ${String(at.getHours()).padStart(2, '0')}:00`
  })
  /** Paints the two hours `mode`, with the keyboard only. */
  const paint = async (mode) => {
    const brush = page.getByRole('radio', { name: mode })
    await brush.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('radio', { name: mode, checked: true }).waitFor()
    for (const hour of hours) {
      await page.getByRole('button', { name: new RegExp(`^${hour},`) }).focus()
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: `${hour}, ${mode.toLowerCase()}` }).waitFor()
    }
  }

  step('the week, from the keyboard: this hour set to No transfer holds the download')
  await openSettings('Speed and queue')
  await page.getByRole('switch', { name: 'On a weekly schedule' }).focus()
  await page.keyboard.press('Space')
  await paint('No transfer')
  await page.screenshot({ path: `${out}/schedule.png` })
  await save()
  await saved()
  await openDownloads()
  await page.getByText(/^No transfer until .*\d\d:00 \(schedule\)$/).waitFor()
  await row(walk).getByText(/^Waiting/).waitFor()
  await holds(walk)

  step('set to Limited, it goes on, and “Limit speed” is on by itself')
  const paused = (await state(walk)).downloaded
  await openSettings('Speed and queue')
  await page.getByLabel('Download, KB/s').fill('100')
  await paint('Limited')
  await save()
  await saved()
  await openDownloads()
  await page.getByRole('switch', { name: /^Limit speed/, checked: true }).waitFor()
  await row(walk).getByText(/^Downloading/).waitFor()
  await until('more bytes arrive', async () => (await state(walk)).downloaded > paused)

  step('a whole day by the mouse, then back to Full speed: the limit goes, and the download finishes')
  await openSettings('Speed and queue')
  await page.getByRole('radio', { name: 'Full speed' }).click()
  for (const day of new Set(hours.map((h) => h.split(' ')[0]))) await page.getByRole('button', { name: `Set all of ${day} to full speed` }).click()
  await save()
  await saved()
  await source.limit(null)
  await openDownloads()
  await page.getByRole('switch', { name: /^Limit speed/, checked: false }).waitFor()
  await row(walk).getByText(/^Seeding/).waitFor({ timeout: 90_000 })
  const { folder } = await api.get('/settings/downloads')
  if (!readFileSync(join(folder, walk.name)).equals(readFileSync(walk.path))) fail('the finished file differs from the one seeded')

  step('pop-ups on this device')
  await page.goto(`${base}/settings/notifications`)
  await page.getByRole('button', { name: 'Add a channel' }).click()
  await page.getByRole('button', { name: 'This device' }).click()
  const add = page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true })
  if (await add.count()) await add.click()
  await until('this device is a channel', async () => JSON.stringify(await api.get('/me/channels')).includes('"device"'))
  await openDownloads()
  const told = (note) => page.waitForFunction((n) => window.__notes.includes(n), note, { timeout: 15_000 }).catch(async () => fail(`no pop-up "${note}"; there were: ${JSON.stringify(await page.evaluate(() => window.__notes))}`))
  const addLink = async (link) => {
    await page.getByRole('button', { name: 'Add a torrent' }).click()
    await page.getByLabel('Magnet link or .torrent URL').fill(link)
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Download without adding' }).click()
  }

  step('nobody shares it: after half an hour, the row and a pop-up say so')
  await addLink(lonely.link)
  await row(lonely).getByText('0 peers · 0 seeds').waitFor()
  // Marked by the engine once it has looked for peers; then half an hour passes.
  await until('the engine notes it has no peer', async () => {
    execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, `UPDATE downloads SET stalled_since = datetime('now', '-40 minutes') WHERE info_hash = '${lonely.hash}' AND stalled_since IS NOT NULL`])
    return (await state(lonely)).stalled_minutes >= 40
  })
  await told(`Download stuck: no peers: ${lonely.name}`)
  await row(lonely).getByText(/^No peers for 40 min/).waitFor()
  await page.screenshot({ path: `${out}/stuck.png` })

  step('it can’t be written (a folder has its name): the row says why, and a pop-up comes')
  mkdirSync(join(folder, blocked.name))
  await addLink(blocked.link)
  await row(blocked).getByText(/^Failed · \S/).waitFor()
  await told(`Download failed: ${blocked.name}`)
  await page.screenshot({ path: `${out}/failed-download.png` })

  step('removed, the folder out of the way, added again: it downloads')
  await row(blocked).getByRole('button', { name: /^More for/ }).click()
  await page.getByRole('menuitem', { name: 'Remove…' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await row(blocked).waitFor({ state: 'detached' })
  rmdirSync(join(folder, blocked.name))
  await addLink(blocked.link)
  await row(blocked).getByText(/^Seeding/).waitFor({ timeout: 60_000 })

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} catch (e) {
  await page?.screenshot({ path: `${out}/failed.png`, fullPage: true })
  throw e
} finally {
  await browser.close()
  net.close()
}
