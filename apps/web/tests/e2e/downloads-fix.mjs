// Downloads, fixing problems: the Stalled chip, "Find another release" (asks first; one or a
// selection), "Ask for peers" and "Copy magnet link". The downloads API is stubbed.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/downloads-fix.mjs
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
  download_speed: 1e6, upload_speed: 0, peers: 3, seeds: 2, ratio: 0, uploaded: 0, playable: false, episodes: [], added_at: '2026-12-05T10:00:00Z', ...extra,
})
let list = [
  download(1, 'Heat.1995.1080p', { wanted_id: 7, wanted_title: 'Heat', download_speed: 0, peers: 0, seeds: 0, stalled_minutes: 95 }),
  download(2, 'Ronin.1998.1080p', { wanted_id: 8, wanted_title: 'Ronin', download_speed: 0, peers: 0, seeds: 0, stalled_minutes: 40 }),
  download(3, 'Home.Video.2020', { state: 'seeding', progress: 1, completed_at: '2026-12-05T11:00:00Z' }),
]
const calls = []

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })
const page = await context.newPage()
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
await page.route(/\/api\/v1\/downloads\/(\d+)\/(replace|announce)$/, (route) => {
  const [, id, action] = route.request().url().match(/downloads\/(\d+)\/(\w+)$/)
  calls.push(`${action} ${id}`)
  if (action === 'replace') list = list.filter((d) => d.id !== Number(id))
  route.fulfill({ status: 204 })
})
await page.route(/\/api\/v1\/downloads\/3\/details$/, (route) =>
  route.fulfill({ json: { files: [], trackers: ['udp://tracker.example:80/announce'], info_hash: list.find((d) => d.id === 3).info_hash, folder: '/downloads', added_at: '2026-12-05T10:00:00Z' } }),
)

step('the Stalled chip keeps the downloads with no peers')
await page.goto(`${base}/server/${encodeURIComponent(key)}/downloads`)
await page.getByRole('radio', { name: /^Stalled/ }).click()
await page.getByText('Heat.1995.1080p', { exact: true }).waitFor()
check(!(await page.getByText('Home.Video.2020', { exact: true }).count()), 'a seeding download shows under Stalled')

step('Find another release from the menu asks first, then replaces it')
await page.getByRole('button', { name: 'More for Heat.1995.1080p' }).click()
await page.getByRole('menuitem', { name: 'Find another release…' }).click()
const dialog = page.getByRole('alertdialog', { name: 'Find another release for Heat?' })
await dialog.getByText(/files in the downloads folder are deleted/).waitFor()
await page.screenshot({ path: `${out}/downloads-fix-replace.png` })
await dialog.getByRole('button', { name: 'Keep it' }).click()
check(!calls.length, `Keep it called ${calls}`)
await page.getByRole('button', { name: 'More for Heat.1995.1080p' }).click()
await page.getByRole('menuitem', { name: 'Find another release…' }).click()
await dialog.getByRole('button', { name: 'Find another release' }).click()
await page.getByText('Replaced 1 download').waitFor()
check(JSON.stringify(calls) === '["replace 1"]', `replace called ${calls}`)

step('a selection: Ask for peers and Find another release, only where they apply')
calls.length = 0
await page.getByRole('radio', { name: /^All/ }).click()
const bar = page.getByRole('toolbar', { name: 'Selected downloads' })
await page.getByRole('button', { name: 'Select', exact: true }).click()
await page.getByRole('checkbox', { name: 'Select Ronin.1998.1080p' }).click()
await page.getByRole('checkbox', { name: 'Select Home.Video.2020' }).click()
// On the bar, or under More when the line is full.
if (await bar.getByRole('button', { name: 'Ask for peers' }).count()) await bar.getByRole('button', { name: 'Ask for peers' }).click()
else {
  await bar.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Ask for peers' }).click()
}
await page.getByText('Announced 2 downloads').waitFor()
check(JSON.stringify([...calls].sort()) === '["announce 2","announce 3"]', `announce called ${calls}`)

step('Ask for peers from a download\'s menu')
calls.length = 0
await page.getByRole('button', { name: 'More for Ronin.1998.1080p' }).click()
await page.getByRole('menuitem', { name: 'Ask for peers' }).click()
await page.getByText('Ronin.1998.1080p is asking for peers').waitFor()
check(JSON.stringify(calls) === '["announce 2"]', `menu announce called ${calls}`)

step('a selection: Find another release takes only the downloads it applies to')
calls.length = 0
await page.getByRole('button', { name: 'Select', exact: true }).click()
await page.getByRole('checkbox', { name: 'Select Ronin.1998.1080p' }).click()
await page.getByRole('checkbox', { name: 'Select Home.Video.2020' }).click()
if (await bar.getByRole('button', { name: 'Find another release' }).count()) await bar.getByRole('button', { name: 'Find another release' }).click()
else {
  await bar.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Find another release' }).click()
}
// The menu's "Replaced 1 download" toast may still be up: wait for a new one.
const replacedBefore = await page.getByText('Replaced 1 download').count()
await page.getByRole('alertdialog', { name: 'Find another release for Ronin?' }).getByRole('button', { name: 'Find another release' }).click()
await page.waitForFunction(
  (n) => [...document.querySelectorAll('[data-title]')].filter((e) => e.textContent === 'Replaced 1 download').length > n,
  replacedBefore,
)
check(JSON.stringify(calls) === '["replace 2"]', `bulk replace called ${calls}`)

step('Copy magnet link puts the hash, the name and the trackers on the clipboard')
await page.getByRole('button', { name: 'More for Home.Video.2020' }).click()
await page.getByRole('menuitem', { name: 'Copy magnet link' }).click()
await page.getByText('Magnet link copied').waitFor()
const copied = await page.evaluate(() => navigator.clipboard.readText())
check(copied === `magnet:?xt=urn:btih:${list.find((d) => d.id === 3).info_hash}&dn=Home.Video.2020&tr=udp%3A%2F%2Ftracker.example%3A80%2Fannounce`, `copied ${copied}`)

check(!errors.length, `page errors: ${errors.join('; ')}`)
await browser.close()
console.log('downloads-fix: all passed')
