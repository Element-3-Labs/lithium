// A film's stream stops loading while it plays: a segment request is lost on the way (a proxy, a
// router) and never answered, as an Apple TV saw behind a reverse proxy, and the film plays on.
// In Chrome, hls.js sends the request again (its own timeout, then the player's 20 s load watch);
// Apple's players (Safari, the Apple TV, the iPhone and Mac apps) wait on it, and the load watch
// opens the stream again where it is (packages/core `loadWatch`, unit-tested: no browser here runs them).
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
  const sessions = []
  page.on('response', async (r) => {
    if (r.request().method() === 'POST' && /\/files\/\d+\/playback$/.test(r.url()) && r.ok()) sessions.push((await r.json()).method)
  })
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  const films = sql(`SELECT id FROM libraries WHERE name = 'Bench films'`)

  step('Long Run (8 Mb/s) plays at 2 Mb/s: converted, as a stream')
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
  if (sessions.at(-1) === 'direct') throw new Error('Long Run played directly: no stream to get stuck')

  step('its next segment request is lost: never answered; the ones after it get through')
  let lost = null
  // Held, never answered: the request a proxy dropped. Only the first: a request sent again goes through.
  await page.route(/\/seg\d+\.m4s(\?|$)/, (route) => {
    if (lost) return route.continue()
    lost = route.request().url().match(/seg\d+/)[0]
  })
  const buffered = await page.evaluate(() => {
    const v = document.querySelector('video')
    return v.buffered.length ? v.buffered.end(v.buffered.length - 1) : v.currentTime
  })

  step('the film plays on past what was loaded, without waiting minutes')
  const since = Date.now()
  await page.waitForFunction((end) => {
    const v = document.querySelector('video')
    return v && !v.paused && v.currentTime > end + 8
  }, buffered, { timeout: 60_000 }).catch(() => {
    throw new Error(`the film stopped at ${Math.round(buffered)} s after ${lost ?? 'no'} segment request was lost`)
  })
  console.log(`  ${lost} lost; played on past ${Math.round(buffered)} s, ${Math.round((Date.now() - since) / 1000)} s after`)
  await page.screenshot({ path: `${out}/playback-stuck.png` })
  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
} finally {
  await browser.close()
}
