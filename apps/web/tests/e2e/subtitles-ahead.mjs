// Subtitles inside a film take the server a while to read the first time (the whole file, on a NAS):
// the lines around the position show at once, the others once read. A film closed meanwhile lets go of
// all its requests, so the next one starts at once. The wait is the script's: it holds the whole track.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/subtitles-ahead.mjs (the golden fixture: Night Sky has English subtitles)
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

const api = await session(base)
const found = await api.get('/search?q=Night%20Sky')
const film = (found.items ?? found).find((i) => i.kind === 'movie')
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)

  // The server still reading the track: the first answer has the first line only, the whole is held.
  let holding = true
  const held = []
  await page.route(/\/subtitles\/\d+\.vtt/, async (route) => {
    if (!holding) return route.continue()
    if (!route.request().url().includes('at=')) return held.push(route)
    const answer = await route.fetch()
    const first = (await answer.text()).split('\n\n').slice(0, 2).join('\n\n')
    await route.fulfill({ status: 200, body: `${first}\n`, headers: { 'content-type': 'text/vtt', 'x-lithium-partial': '1' } })
  })
  const lines = () => page.evaluate(() => [...(document.querySelector('video')?.textTracks ?? [])].filter((t) => t.mode !== 'disabled').flatMap((t) => [...(t.cues ?? [])].map((c) => c.text)))
  const until = async (what, check) => {
    for (let i = 0; !(await check()); i++) {
      if (i > 60) throw new Error(`${what}: ${JSON.stringify(await lines())}`)
      await page.waitForTimeout(250)
    }
  }
  const play = async () => {
    await page.goto(`${base}/title/s-${key}-${film.id}`)
    await shown(page)
    await page.getByRole('main').getByRole('button', { name: 'More ways to play' }).click()
    await page.getByRole('menuitem', { name: 'Play with…' }).click()
    const choices = page.getByRole('dialog', { name: 'Play with…' })
    await choices.getByLabel('Subtitles').click()
    await page.getByRole('option', { name: /English/ }).click()
    await choices.getByRole('button', { name: 'Play' }).click()
  }

  step('Night Sky with English subtitles: the first line shows while the rest is still read')
  await play()
  await until('the first line', async () => (await lines()).join() === 'Hello from the test')
  await until('the whole track is asked for', () => held.length === 1)
  await page.screenshot({ path: `${out}/subtitles-ahead-first.png` })

  step('closed meanwhile: the player lets go of the request, and asks nothing more')
  const dropped = page.waitForEvent('requestfailed', { predicate: (r) => r.url().includes('/subtitles/'), timeout: 10_000 })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('video'))
  await dropped
  const after = []
  page.on('request', (r) => /\/playback\/[^/]+\/(index|seg|subtitles)/.test(r.url()) && after.push(r.url()))
  await page.waitForTimeout(3_000)
  if (after.length) throw new Error(`still asked for after closing: ${after.join(' ')}`)

  step('opened again, the rest comes in as soon as it’s read')
  held.length = 0
  await play()
  await until('the first line', async () => (await lines()).join() === 'Hello from the test')
  await until('the whole track is asked for', () => held.length === 1)
  holding = false
  await held[0].continue()
  await until('every line', async () => (await lines()).join() === 'Hello from the test,A second line')
  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  step('done')
} finally {
  await browser.close()
}
