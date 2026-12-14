// The title page's Play: one press plays; its ▾ (or holding Enter on Play) opens the other ways to play:
// From the start, Play with… (subtitles and quality chosen before it starts), a show's first episode, and
// with a remote, ▾ is its own stop beside Play.
// Usage: BASE_URL=http://localhost:18802 MOVIE=1 OUT_DIR=… node tests/e2e/play-menu.mjs
// The server has "Breaking Bad" season 1 and the movie MOVIE with an English text subtitle (a cue at 1–5 s);
// its owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const movie = process.env.MOVIE
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const time = (page) => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0)
const playing = (page, past) =>
  page.waitForFunction((s) => {
    const v = document.querySelector('video')
    return v && !v.paused && v.currentTime > s
  }, past, { timeout: 30_000 })

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const main = page.locator('main')
  const more = main.getByRole('button', { name: 'More ways to play' })
  const playButton = main.getByRole('button', { name: /^(Resume|Play)\b/ }).first()
  const player = page.getByRole('dialog', { name: /^Playing / })
  const close = async () => {
    await page.keyboard.press('Escape')
    await player.waitFor({ state: 'detached' })
  }

  step('the ▾ beside Play opens its menu from the keyboard; From the start, Play with…, Play on…, no copies to choose')
  await page.evaluate((id) => fetch(`/api/v1/items/${id}/progress`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ position: 5, duration: 10 }) }), movie)
  await page.goto(`${base}/items/${movie}`)
  await shown(page)
  await more.focus()
  await page.keyboard.press('Enter')
  for (const label of ['From the start', 'Play with…', 'Play on…']) await page.getByRole('menuitem', { name: label }).waitFor()
  if (await page.getByRole('menuitem', { name: /^Play from / }).count()) fail('a single copy is offered as a choice')
  for (const gone of ['From the start', 'Play on…', 'Watch trailer']) if (await main.getByRole('button', { name: gone, exact: true }).count()) fail(`"${gone}" is still a button in the row`)
  await page.screenshot({ path: `${out}/play-menu.png` })
  await page.keyboard.press('Escape')

  step('holding Enter on Play opens the same menu')
  await playButton.focus()
  await page.keyboard.down('Enter')
  await page.getByRole('menuitem', { name: 'Play with…' }).waitFor({ timeout: 3000 })
  await page.keyboard.up('Enter')
  if (await player.count()) fail('holding Enter also played')
  await page.keyboard.press('Escape')

  step('From the start plays from 0, not from where it was')
  await more.click()
  await page.getByRole('menuitem', { name: 'From the start' }).click()
  await playing(page, 0.3)
  if ((await time(page)) > 4) fail(`From the start began at ${await time(page)} s`)
  await close()

  step('Play with…: English subtitles and 4 Mb/s, chosen before it starts')
  await more.click()
  await page.getByRole('menuitem', { name: 'Play with…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Play with…' })
  await dialog.waitFor()
  await dialog.getByLabel('Subtitles').click()
  await page.getByRole('option', { name: /^English/ }).click()
  await dialog.getByLabel('Quality').click()
  await page.getByRole('option', { name: '4 Mb/s' }).click()
  await page.screenshot({ path: `${out}/play-with.png` })
  await dialog.getByRole('button', { name: 'Play' }).click()
  await playing(page, 0.3)
  await page.keyboard.press('k')
  await page.waitForFunction(() => document.querySelector('video')?.paused)
  await page.mouse.move(600, 400)
  await player.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  if ((await settings.getByRole('radiogroup', { name: 'Subtitles' }).getByRole('radio', { name: 'Off' }).getAttribute('aria-checked')) === 'true') fail('the subtitles chosen before playing are off')
  if ((await settings.getByRole('radiogroup', { name: 'Quality' }).getByRole('radio', { name: '4 Mb/s' }).getAttribute('aria-checked')) !== 'true') fail('the quality chosen before playing is not 4 Mb/s')
  await page.keyboard.press('Escape')
  await settings.waitFor({ state: 'detached' })
  await page.evaluate(() => (document.querySelector('video').currentTime = 2))
  await page.waitForFunction(() => [...document.querySelector('video').textTracks].some((t) => t.mode === 'showing' && t.activeCues?.length), null, { timeout: 15_000 })
  await close()

  step('a show: From the first episode plays S1 E1')
  await page.goto(`${base}/title/thetvdb-81189`)
  await shown(page)
  await more.click()
  await page.getByRole('menuitem', { name: 'From the first episode' }).click()
  await playing(page, 0.3)
  await player.getByRole('link', { name: 'S01E01 · Pilot', exact: true }).waitFor()
  await close()

  step('TV mode: → from Play reaches the ▾, OK opens the menu')
  await page.goto(`${base}/items/${movie}?tv=1`)
  await shown(page)
  await playButton.focus()
  // Arrived with the remote: already using keys (a first arrow on a fresh page only lands on it).
  await page.evaluate(() => document.documentElement.setAttribute('data-keys', ''))
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'More ways to play', null, { timeout: 3000 }).catch(async () => fail(`→ from Play does not reach the ▾: focus on ${await page.evaluate(() => { const a = document.activeElement; return `${a?.tagName} "${a?.getAttribute('aria-label') ?? a?.textContent?.trim().slice(0, 40)}"` })}`))
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Play with…' }).waitFor()
  await page.screenshot({ path: `${out}/play-menu-tv.png` })
  await page.keyboard.press('Escape')

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  console.log('play-menu: all passed')
} finally {
  await browser.close()
}
