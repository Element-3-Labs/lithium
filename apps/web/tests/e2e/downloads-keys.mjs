// Downloads, working fast: the keyboard shortcuts (/ to search, P to pause or resume, Delete to
// remove, ⌘/Ctrl+A to pick everything shown, Esc to stop picking), their place in the Keyboard
// shortcuts dialog, and the view (chip, sort, filters, search) kept on reload. The downloads API is stubbed.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/downloads-keys.mjs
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
const list = [
  download(1, 'Heat.1995.1080p', { indexer_name: 'Example Tracker' }),
  download(2, 'Ronin.1998.1080p', { indexer_name: 'Other Site' }),
  download(3, 'Casino.1995.1080p', { state: 'paused', download_speed: 0, indexer_name: 'Example Tracker' }),
]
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
await page.route(/\/api\/v1\/downloads\/(\d+)\/(pause|resume)$/, (route) => {
  const [, id, action] = route.request().url().match(/downloads\/(\d+)\/(\w+)$/)
  calls.push(`${action} ${id}`)
  list.find((d) => d.id === Number(id)).state = action === 'pause' ? 'paused' : 'downloading'
  route.fulfill({ status: 204 })
})
const expectCalls = (want, what) => {
  check(JSON.stringify([...calls].sort()) === JSON.stringify(want), `${what}: ${JSON.stringify(calls)}`)
  calls.length = 0
}
const searchBox = page.getByRole('searchbox', { name: 'Search downloads' })
const downloadsPage = `${base}/server/${encodeURIComponent(key)}/downloads`

await page.goto(downloadsPage)
await page.getByText('Casino.1995.1080p', { exact: true }).waitFor()

step('/ jumps to Search')
await page.locator('h2', { hasText: 'Downloads' }).click()
await page.keyboard.press('/')
check(await searchBox.evaluate((el) => el === document.activeElement), 'Search has no focus after /')
await page.locator('h2', { hasText: 'Downloads' }).click()

step('P pauses the download with focus, and resumes it when paused')
await page.getByRole('button', { name: 'Pause Heat.1995.1080p' }).focus()
await page.keyboard.press('p')
await page.getByRole('button', { name: 'Resume Heat.1995.1080p' }).waitFor()
expectCalls(['pause 1'], 'P on a running download')
await page.getByRole('button', { name: 'Resume Heat.1995.1080p' }).focus()
await page.keyboard.press('p')
await page.getByRole('button', { name: 'Pause Heat.1995.1080p' }).waitFor()
expectCalls(['resume 1'], 'P on a paused download')

step('Delete asks to remove the download with focus')
await page.getByRole('button', { name: 'Pause Ronin.1998.1080p' }).focus()
await page.keyboard.press('Delete')
const removeDialog = page.getByRole('alertdialog', { name: 'Remove Ronin.1998.1080p?' })
await removeDialog.waitFor()
await removeDialog.getByRole('button', { name: 'Keep it' }).click()
await removeDialog.waitFor({ state: 'hidden' })

step('⌘/Ctrl+A picks every download shown; P then pauses the running ones; Esc stops picking')
await page.locator('h2', { hasText: 'Downloads' }).click()
await page.keyboard.press('ControlOrMeta+a')
const ticked = page.locator('[role="checkbox"][aria-checked="true"]')
await page.waitForFunction(() => document.querySelectorAll('[role="checkbox"][aria-checked="true"]').length === 3)
await page.screenshot({ path: `${out}/downloads-keys-picked.png` })
await page.locator('h2', { hasText: 'Downloads' }).click()
await page.keyboard.press('p')
await page.getByText('Paused 2 downloads').waitFor()
expectCalls(['pause 1', 'pause 2'], 'P on the picked ones')
await page.keyboard.press('ControlOrMeta+a')
await page.waitForFunction(() => document.querySelectorAll('[role="checkbox"][aria-checked="true"]').length === 3)
await page.locator('h2', { hasText: 'Downloads' }).click()
await page.keyboard.press('Escape')
await page.getByRole('checkbox').first().waitFor({ state: 'detached' })
check(!(await ticked.count()), 'still picking after Esc')
check(page.url() === downloadsPage, `Esc left the page: ${page.url()}`)

step('the view is kept: chip, sort, indexer and search come back after a reload')
await page.getByRole('radio', { name: /^Paused/ }).click()
await page.getByRole('combobox', { name: 'Sort by' }).click()
await page.getByRole('option', { name: 'Name' }).click()
await page.getByRole('combobox', { name: 'Indexer' }).click()
await page.getByRole('option', { name: 'Example Tracker', exact: true }).click()
await searchBox.fill('1995')
await page.reload()
await page.getByText('Casino.1995.1080p', { exact: true }).waitFor()
check((await page.getByRole('radio', { name: /^Paused/ }).getAttribute('aria-checked')) === 'true', 'the Paused chip is not kept')
check((await page.getByRole('combobox', { name: 'Sort by' }).innerText()).includes('Name'), 'the sort is not kept')
check((await page.getByRole('combobox', { name: 'Indexer' }).innerText()).includes('Example Tracker'), 'the indexer is not kept')
check((await searchBox.inputValue()) === '1995', 'the search is not kept')
check(!(await page.getByText('Ronin.1998.1080p', { exact: true }).count()), 'Ronin shows through the kept filters')

step('the Keyboard shortcuts dialog lists the Downloads keys')
const menu = page.getByRole('button', { name: /profile, settings and servers/ })
await menu.focus()
await page.keyboard.press('Enter')
await page.getByRole('menuitem', { name: 'Keyboard shortcuts' }).focus()
await page.keyboard.press('Enter')
const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
await dialog.getByText('Downloads', { exact: true }).waitFor()
for (const does of ['Pause or resume the download with focus, or the picked ones', 'Remove the download with focus, or the picked ones', 'Pick every download shown', 'Search downloads', 'Stop picking'])
  check(await dialog.getByText(does, { exact: true }).count(), `the dialog lacks "${does}"`)

check(!errors.length, `page errors: ${errors.join('; ')}`)
await browser.close()
console.log('downloads-keys: all passed')
