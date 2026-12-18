// Casting: a browser tab allows casting, another account casts a movie to it and drives it from the remote bar.
// Usage: BASE_URL=http://localhost:18850 ITEM=1 FRIEND_TOKEN=… BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/cast.mjs
// The server has a ~60 s movie (item ITEM) with a subtitle track, and two local accounts, `alex` and `sam`
// ("a long password"); FRIEND_TOKEN (optional) signs in a friend's (remote) account.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { resumeAt } from './lib/resume.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18850'
const item = process.env.ITEM ?? '1'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

async function signIn(browser, username) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => console.error(`[${username}] ${e.message}`))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  return page
}

const video = (page, check, arg, timeout = 20_000) => page.waitForFunction(check, arg, { timeout })

const browser = process.env.BROWSER === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
try {
  const tv = await signIn(browser, 'sam')
  const phone = await signIn(browser, 'alex')

  step('the TV tab allows casting (off by default in a browser)')
  await tv.goto(`${base}/settings/devices`)
  await tv.getByRole('button', { name: /^Casting to this screen/ }).click()
  const allow = tv.getByRole('switch', { name: 'Allow casting to this screen' })
  if ((await allow.getAttribute('aria-checked')) !== 'false') throw new Error('casting is on by default in a browser')
  await allow.click()
  await tv.getByLabel('Screen name').fill('Living room')
  await tv.locator('form', { has: tv.getByLabel('Screen name') }).getByRole('button', { name: 'Save' }).click()
  await tv.goto(`${base}/`)
  // Browsers only autoplay with sound in a tab the person used: someone left the TV tab open after touching it.
  await tv.mouse.click(700, 10)

  step('Alex was at 0:20; "Play on…" in the title’s Play menu lists the TV')
  resumeAt(item, 20, 60)
  await phone.goto(`${base}/items/${item}`)
  // The keyboard alone: holding OK on Play opens its menu, Play on… the picker; OK on the screen plays there.
  const play = phone.locator('main').getByRole('button', { name: /^Resume\b/ })
  await play.waitFor()
  await play.focus()
  await phone.keyboard.down('Enter')
  await phone.getByRole('menuitem', { name: 'Play on…' }).waitFor({ timeout: 3000 })
  await phone.keyboard.up('Enter')
  const playOn = phone.getByRole('menuitem', { name: 'Play on…' })
  await playOn.waitFor()
  await playOn.focus()
  await phone.keyboard.press('Enter')
  const picker = phone.getByRole('dialog', { name: 'Play on…' })
  const screen = picker.getByRole('button', { name: /Living room/ })
  await screen.waitFor()
  await phone.screenshot({ path: `${out}/cast-picker.png` })
  await screen.focus()
  await phone.keyboard.press('Enter')
  await picker.waitFor({ state: 'detached' })

  step('the TV plays it from 0:20, and says who cast it')
  await tv.getByRole('dialog', { name: /^Playing / }).waitFor()
  await tv.getByText(/^Cast from Alex · /).waitFor()
  await video(tv, () => {
    const v = document.querySelector('video')
    return v && !v.paused && v.currentTime >= 19
  }).catch(async (e) => {
    await tv.screenshot({ path: `${out}/cast-tv-failed.png` })
    console.error(await tv.evaluate(() => [...document.querySelectorAll('video')].map((v) => ({ src: v.src, paused: v.paused, time: v.currentTime, error: v.error?.message, ready: v.readyState }))))
    throw e
  })
  await tv.screenshot({ path: `${out}/cast-tv.png` })

  step('the remote bar follows it')
  const bar = phone.getByRole('region', { name: /^Playing on Living room/ })
  await bar.getByText('On Living room').waitFor()
  await phone.screenshot({ path: `${out}/cast-bar.png` })

  step('pause from the bar')
  await bar.getByRole('button', { name: 'Pause' }).click()
  await video(tv, () => document.querySelector('video')?.paused)
  await bar.getByRole('button', { name: 'Play', exact: true }).waitFor({ timeout: 5_000 })

  step('seek from the bar to about 0:45')
  const scrubber = await bar.getByLabel('Position').boundingBox()
  await phone.mouse.click(scrubber.x + scrubber.width * 0.75, scrubber.y + scrubber.height / 2)
  await video(tv, () => {
    const v = document.querySelector('video')
    return v && v.currentTime > 40
  })

  step('subtitles from the bar')
  await bar.getByRole('combobox', { name: 'Subtitles' }).click()
  await phone.getByRole('option').filter({ hasNotText: 'No subtitles' }).first().click()
  await video(tv, () => [...(document.querySelector('video')?.textTracks ?? [])].some((t) => t.mode === 'showing'))

  step('stop: the TV closes, the bar goes, and Alex’s play ends where the TV stopped')
  await bar.getByRole('button', { name: 'Stop playing on Living room' }).click()
  await tv.getByRole('dialog', { name: /^Playing / }).waitFor({ state: 'detached' })
  await bar.waitFor({ state: 'detached' })
  // The clip is a minute long, under the 2 minutes a title needs to resume: the play, in Alex's history, says where.
  const stoppedAt = () => Number(execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, `SELECT coalesce(max(last_position), 0) FROM plays WHERE item_id = ${Number(item)}`]).toString())
  let position = stoppedAt()
  for (let i = 0; position <= 40 && i < 20; i++) {
    await new Promise((r) => setTimeout(r, 250))
    position = stoppedAt()
  }
  if (position <= 40) throw new Error(`the caster’s play ends at ${position} s, not where the TV stopped`)

  if (process.env.FRIEND_TOKEN) {
    step('a friend’s account sees no screens')
    const found = await phone.evaluate((token) => fetch('/api/v1/cast/receivers', { credentials: 'omit', headers: { authorization: `Bearer ${token}` } }).then((r) => r.json()), process.env.FRIEND_TOKEN)
    if (found.length) throw new Error(`the friend sees ${JSON.stringify(found)}`)
  }
  console.log('cast: all passed')
} finally {
  await browser.close()
}
