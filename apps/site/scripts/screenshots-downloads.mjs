// Captures the Downloads page and the weekly speed schedule for the site, from a fresh server.
// The torrents are Blender open movies (CC BY, credited in content/legal/credits.md), fetched from
// webtorrent.io and downloaded briefly at a capped speed into DOWNLOADS_DIR.
// 1. Start a release server on its own port with an empty data dir, e.g.
//    target/release/lithium-server --data-dir <scratch>/data --port 18901 --ui-dir apps/web/dist
// 2. BASE_URL=http://localhost:18901 DOWNLOADS_DIR=<scratch>/downloads [TORRENT_PORT=6891] node scripts/screenshots-downloads.mjs
//    (a port no other Lithium on this machine listens on). With another Lithium running on this machine, start
//    this server with its own HOME: both would share librqbit's DHT file and port otherwise.
// Writes downloads.jpg and speed-schedule.jpg to src/assets/screenshots/. Delete DOWNLOADS_DIR afterwards.
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18901'
const folder = process.env.DOWNLOADS_DIR
if (!folder) throw new Error('DOWNLOADS_DIR is required (a scratch folder: real files are downloaded)')
const out = new URL('../src/assets/screenshots/', import.meta.url).pathname
const user = { username: 'demo', display_name: 'Alex', password: 'a long demo password' }
// Not Big Buck Bunny: its colours clash (README, Screenshots).
const torrents = ['sintel', 'tears-of-steel', 'cosmos-laundromat'].map((name) => `https://webtorrent.io/torrents/${name}.torrent`)

// A week like a household's: nights at full speed, evenings limited for streaming, Sunday evening paused.
const day = (hours) => hours.join('')
const weekday = day([...'FFFFFFF', ...'LL', ...'FFFFFFFF', ...'LLLLLLL'])
const weekend = day([...'FFFFFFFFF', ...'LLLLLLLLLLL', ...'LLLL'])
const sunday = day([...'FFFFFFFFF', ...'LLLLLLLLLLL', ...'OOO', 'L'])
const schedule = weekday.repeat(5) + weekend + sunday
if (schedule.length !== 168) throw new Error(`schedule has ${schedule.length} hours`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage()
await page.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.getElementById('splash')?.remove(); document.head.append(Object.assign(document.createElement('style'), { textContent: '[aria-label$=": open Jobs"] { display: none !important }' })) })) // no splash, no job pills in captures
const step = (t) => console.log(`• ${t}`)
const api = (path, method = 'GET', body) =>
  page.evaluate(async ([path, method, body]) => {
    const r = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json().catch(() => null) }
  }, [path, method, body])

step('set up the owner and sign in')
await page.goto(base + '/')
await api('/api/v1/setup', 'POST', user)
await page.goto(base + '/login')
if (await page.getByLabel('Username').waitFor({ timeout: 5000 }).then(() => true, () => false)) {
  await page.getByLabel('Username').fill(user.username)
  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
}

// Name the server, not the capturing machine (README, Screenshots).
await api('/api/v1/settings/server', 'PUT', { name: 'Home' })
step('downloads into the scratch folder, at a capped speed, on the schedule')
const settings = await api('/api/v1/settings/downloads', 'PUT', { folder, port: Number(process.env.TORRENT_PORT ?? 6891), speed_limited: true, download_limit: 1500, upload_limit: 200, max_active: 3, limit_schedule: true, speed_schedule: schedule, min_free_gb: 0, watch_folder: '' })
if (settings.status !== 200) throw new Error(`download settings: ${settings.status} ${JSON.stringify(settings.body)}`)

step('three Blender open movies')
for (const link of torrents) {
  const added = await api('/api/v1/downloads', 'POST', { link })
  if (added.status >= 300) console.log(`  not added: ${link} (${added.status} ${JSON.stringify(added.body)})`)
}
// Time to fetch the metadata, find peers and make some progress.
await page.waitForTimeout(45_000)

// Pages of a server live under its key: its public key.
const serverKey = (await api('/api/v1/health')).body.public_key
const shoot = async (name, target) => {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(800)
  await (target ?? page).screenshot({ path: `${out}${name}.jpg`, type: 'jpeg', quality: 88 })
  step(`captured ${name}`)
}

// No warning banner in a capture that isn't about it: "Got it" on every server warning.
for (const w of (await api('/api/v1/server/warnings')).body ?? []) await api('/api/v1/server/warnings/ack', 'POST', { kind: w.kind, text: w.text })

step('the Downloads page')
await page.goto(`${base}/server/${encodeURIComponent(serverKey)}/downloads`)
await page.getByRole('button', { name: 'Hide setup checklist' }).click().catch(() => {})
await shoot('downloads')

step('the weekly speed schedule')
await page.goto(`${base}/server/${encodeURIComponent(serverKey)}/settings/downloads`)
const card = page.locator('details').filter({ hasText: 'Speed and queue' }).first()
await card.locator('summary').click()
await card.getByText('On a weekly schedule').waitFor()
await shoot('speed-schedule', card)

step('stop the downloads')
const list = (await api('/api/v1/downloads')).body?.downloads ?? []
for (const d of list) await api(`/api/v1/downloads/${d.id}?delete_files=true`, 'DELETE')
await browser.close()
