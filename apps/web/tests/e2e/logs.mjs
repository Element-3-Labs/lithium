// Server → Logs: the server's recent lines, newest first and live; filtered by level, area and words;
// copied for a bug report. Reached from the server's Settings menu, with the keyboard.
// Usage: BASE_URL=http://localhost:18880 OUT_DIR=… node tests/e2e/logs.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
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

  step('Settings → Server lists Logs, which opens the page')
  await page.goto(`${base}/server/${encodeURIComponent(key)}`)
  await shown(page)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('navigation', { name: 'Settings groups' }).getByRole('link', { name: 'Server' }).click()
  await page.getByRole('navigation', { name: 'Server settings' }).getByRole('link', { name: 'Logs' }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('heading', { name: 'Logs' }).waitFor()
  const lines = page.getByRole('region', { name: 'Log lines' }).getByRole('listitem')
  await lines.first().waitFor()

  step('it shows the start of the server (library watchers ready)')
  await page.getByText('library watchers ready').first().waitFor()
  await page.screenshot({ path: `${out}/logs.png` })

  step('new lines come in on their own, newest first, with their request (not the page’s own reads)')
  const status = page.getByRole('region', { name: 'Log lines' }).getByRole('status')
  const count = async () => Number((await status.innerText()).match(/[\d,]+/)[0].replace(/,/g, ''))
  const before = await count()
  await fetch(`${base}/api/v1/health?from=logs-e2e`)
  await page.waitForFunction((n) => Number(document.querySelector('section[aria-label="Log lines"] [role="status"]').textContent.match(/[\d,]+/)[0].replace(/,/g, '')) > n, before, { timeout: 15_000 })
  const times = await lines.locator('time').evaluateAll((els) => els.slice(0, 20).map((t) => t.getAttribute('datetime')))
  if (times.some((t, i) => i > 0 && t > times[i - 1])) throw new Error(`not newest first: ${times.join(', ')}`)

  await page.getByText('uri=/api/v1/health?from=logs-e2e').first().waitFor()
  if (await page.getByText('uri=/api/v1/server/logs').count()) throw new Error('the page lists its own reads')

  step('searching narrows to matching lines; an unknown word matches none')
  const search = page.getByRole('searchbox', { name: 'Search the lines' })
  await search.fill('library watchers')
  await page.waitForFunction(() => [...document.querySelectorAll('section[aria-label="Log lines"] li')].every((li) => li.textContent.includes('library watchers')))
  await search.fill('no line says zzqx')
  await page.getByText('No line matches these filters.').waitFor()
  await search.fill('')

  step('Errors keeps only errors (with the keyboard)')
  const level = page.getByRole('combobox', { name: 'Level' })
  await level.focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'option')
  // The list takes keys once it has opened (its animation).
  await page.waitForTimeout(300)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(100)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(100)
  const focusedOption = await page.evaluate(() => document.activeElement?.textContent)
  if (focusedOption !== 'Errors') throw new Error(`the arrows reached ${focusedOption}`)
  await page.keyboard.press('Enter')
  if ((await level.innerText()).trim() !== 'Errors') throw new Error(`level is ${await level.innerText()}`)
  const levels = await lines.evaluateAll((items) => items.map((li) => li.children[1].textContent))
  if (levels.some((l) => l !== 'ERROR')) throw new Error(`not only errors: ${levels.join(', ')}`)

  step('an area keeps only its lines')
  await level.click()
  await page.getByRole('option', { name: 'Every level' }).click()
  const area = page.getByRole('combobox', { name: 'Area' })
  await area.click()
  await page.getByRole('option', { name: 'lithium_server', exact: true }).click()
  const areas = await lines.evaluateAll((items) => items.map((li) => li.children[2].firstChild.textContent.trim()))
  if (!areas.length || areas.some((a) => a !== 'lithium_server')) throw new Error(`other areas listed: ${[...new Set(areas)].join(', ')}`)

  step('Copy puts the shown lines on the clipboard, one per line')
  await page.getByRole('button', { name: 'Copy' }).click()
  await page.getByText(/lines? copied/).waitFor()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  if (!copied.includes('INFO  lithium_server: library watchers ready elapsed_ms=')) throw new Error(`copied: ${copied.slice(0, 300)}`)

  step('Download saves the same text as a file')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).click()])
  if (!/^lithium-logs-.*\.txt$/.test(download.suggestedFilename())) throw new Error(`file name ${download.suggestedFilename()}`)

  step('signed out, the logs are refused; the owner’s token reads them')
  const login = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password' }) })
  const { token } = await login.json()
  const anonymous = await fetch(`${base}/api/v1/server/logs`)
  if (anonymous.status !== 401) throw new Error(`signed out: ${anonymous.status}`)
  const owner = await fetch(`${base}/api/v1/server/logs?after=0`, { headers: { authorization: `Bearer ${token}` } })
  if (!owner.ok) throw new Error(`owner: ${owner.status}`)

  step('in TV mode, the page starts on the level filter')
  const tv = await context.newPage()
  tv.on('pageerror', (e) => errors.push(e.message))
  await tv.goto(`${base}/?tv=1`)
  await shown(tv)
  await tv.goto(`${base}/server/${encodeURIComponent(key)}/logs`)
  await tv.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Level', null, { timeout: 10_000 })

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  step('done')
} finally {
  await browser.close()
}
