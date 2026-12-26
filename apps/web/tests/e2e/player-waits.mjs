// A film runs out of data while it plays, then goes on: the player tells the server how long it
// waited, and the server's Logs page shows it as a warning, with the file, the wait and what was
// loaded ahead (so a spinner on a TV leaves a line to read the next day).
// Usage (through the runner, with the bench films): BASE_URL DB OUT_DIR
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, statement]).toString().trim()

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  const reports = []
  page.on('request', (r) => r.method() === 'POST' && /\/playback\/[^/]+\/waits$/.test(r.url()) && reports.push(JSON.parse(r.postData())))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  const films = sql(`SELECT id FROM libraries WHERE name = 'Bench films'`)

  step('Long Run plays at 2 Mb/s: converted, as a stream')
  await page.goto(`${base}/libraries/${key}/${films}`)
  await shown(page)
  await page.getByRole('link', { name: /Long Run/ }).first().click()
  await page.getByRole('main').getByRole('button', { name: 'More ways to play' }).click()
  await page.getByRole('menuitem', { name: 'Play with…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Play with…' })
  await dialog.getByLabel('Quality').click()
  await page.getByRole('option', { name: '2 Mb/s' }).click()
  await dialog.getByRole('button', { name: 'Play' }).click()
  await page.waitForFunction(() => {
    const v = document.querySelector('video')
    return v && !v.paused && v.currentTime > 1
  }, null, { timeout: 45_000 })

  step('the server stops answering segments until the film has waited 4 s, then answers again')
  const held = []
  let holding = true
  await page.route(/\/seg\d+\.m4s(\?|$)/, (route) => (holding ? held.push(route) : route.continue()))
  await page.evaluate(() => new Promise((resolve) => document.querySelector('video').addEventListener('waiting', resolve, { once: true })))
  await page.waitForTimeout(4_000)
  holding = false
  for (const route of held) await route.continue().catch(() => {})

  step('the film plays on, and the player tells the server it stalled for about 4 s')
  await page.waitForFunction(() => {
    const v = document.querySelector('video')
    return v && !v.paused && v.readyState >= 3
  }, null, { timeout: 60_000 })
  await page.waitForFunction(() => true)
  const deadline = Date.now() + 15_000
  while (!reports.some((r) => r.kind === 'stall') && Date.now() < deadline) await page.waitForTimeout(250)
  const stall = reports.find((r) => r.kind === 'stall')
  if (!stall) throw new Error(`no stall reported: ${JSON.stringify(reports)}`)
  if (stall.waited_ms < 3_000) throw new Error(`the stall lasted ${stall.waited_ms} ms`)
  console.log(`  reported: ${JSON.stringify(stall)}`)

  step('the server’s Logs page shows it as a warning, with the file and the wait')
  await page.keyboard.press('Escape')
  await page.goto(`${base}/server/${encodeURIComponent(key)}/logs`)
  await page.getByRole('heading', { name: 'Logs' }).waitFor()
  await page.getByRole('combobox', { name: 'Level' }).click()
  await page.getByRole('option', { name: 'Warnings and errors' }).click()
  const line = page.getByRole('region', { name: 'Log lines' }).getByRole('listitem').filter({ hasText: 'playback stalled' }).first()
  await line.waitFor({ timeout: 15_000 })
  const text = await line.innerText()
  for (const part of ['WARN', `waited_ms=${stall.waited_ms}`, 'kind=Stall', 'Long Run']) if (!text.includes(part)) throw new Error(`the line lacks ${part}: ${text}`)
  await page.screenshot({ path: `${out}/player-waits-logs.png` })
  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  step('done')
} finally {
  await browser.close()
}
