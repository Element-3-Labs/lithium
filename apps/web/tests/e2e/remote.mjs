// The Remote panel: one of Alex's apps (a browser tab) plays music, another one (a second browser
// context, signed in to the same account) sees it, pauses it, seeks it, and with "Send here" takes the
// queue over at its position while the first one pauses. The keyboard alone drives the panel.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome OUT_DIR=… node tests/e2e/remote.mjs
// The server has an `alex` account ("a long password") and a library named Music with an album of 2+ tracks of 30 s or more.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
mkdirSync(out, { recursive: true })

async function signIn(browser, name) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => console.error(`[${name}] ${e.message}`))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await page.waitForLoadState('networkidle')
  return page
}

const audio = (page, check, arg) => page.waitForFunction(check, arg, { timeout: 15_000 })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
  try {
    const desk = await signIn(browser, 'desk')
    const laptop = await signIn(browser, 'laptop')
    step('the desk plays music')
    // The served page's own server isn't in localStorage: its library link has its key.
    await desk.getByRole('link', { name: 'Music', exact: true }).first().click()
    await desk.getByRole('button', { name: 'Shuffle', exact: true }).click()
    await audio(desk, () => (document.querySelector('audio')?.currentTime ?? 0) > 0.3)
    const song = (await desk.getByRole('region', { name: /Now playing/ }).getAttribute('aria-label')).replace(/^Now playing: /, '')

    step('the laptop shows a Devices button, and the panel lists the desk with its song')
    const devices = laptop.getByRole('button', { name: /^Your other apps/ })
    await devices.waitFor({ timeout: 15_000 })
    await devices.focus()
    await laptop.keyboard.press('Enter')
    const panel = laptop.getByRole('dialog', { name: 'Your other apps' })
    const row = panel.getByRole('button', { name: new RegExp(`Playing · ${song.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) })
    await row.waitFor({ timeout: 10_000 })
    // Keys land on the first app.
    if (!(await row.evaluate((el) => el === document.activeElement))) throw new Error('the panel did not focus the first app')
    await laptop.screenshot({ path: `${out}/remote-list.png` })

    step('OK on it opens its controls; Pause pauses the desk')
    await laptop.keyboard.press('Enter')
    const pause = laptop.getByRole('dialog').getByRole('button', { name: 'Pause' })
    await pause.waitFor()
    await pause.focus()
    await laptop.keyboard.press('Enter')
    await audio(desk, () => document.querySelector('audio')?.paused === true)
    await laptop.getByRole('dialog').getByRole('button', { name: 'Play' }).waitFor()
    await laptop.screenshot({ path: `${out}/remote-controls.png` })

    step('seeking from the laptop moves the desk')
    const scrubber = laptop.getByRole('dialog').getByRole('slider').first()
    // As with a remote: OK starts adjusting, the arrows move it, OK seeks.
    await scrubber.focus()
    await laptop.keyboard.press('Enter')
    for (let i = 0; i < 3; i++) await laptop.keyboard.press('ArrowRight')
    await laptop.keyboard.press('Enter')
    await audio(desk, () => (document.querySelector('audio')?.currentTime ?? 0) >= 5)
    const deskAt = await desk.evaluate(() => document.querySelector('audio').currentTime)
    // The laptop's panel shows the desk there (its time, left of the scrubber), as a person would see before moving it.
    await laptop.getByRole('dialog').locator('.tabular-nums > span').first().filter({ hasText: /^0:[1-9]\d$/ }).waitFor({ timeout: 5_000 })

    step('Send here: the laptop plays the same song from there, the desk stays paused')
    await laptop.getByRole('dialog').getByRole('button', { name: 'Send here' }).click()
    await laptop.getByRole('region', { name: `Now playing: ${song}` }).waitFor({ timeout: 15_000 })
    await audio(laptop, (at) => {
      const a = document.querySelector('audio')
      return a && !a.paused && a.currentTime >= at - 2
    }, deskAt).catch(async (e) => {
      await laptop.screenshot({ path: `${out}/remote-send-here-failed.png` })
      console.error({ deskAt, laptop: await laptop.evaluate(() => [...document.querySelectorAll('audio')].map((a) => ({ paused: a.paused, time: a.currentTime, src: a.src.slice(-40) }))) })
      throw e
    })
    if (!(await desk.evaluate(() => document.querySelector('audio')?.paused))) throw new Error('the desk kept playing')
    await laptop.screenshot({ path: `${out}/remote-sent-here.png` })
    step('ok')
  } finally {
    await browser.close()
  }
}

for (const name of browsers) await run(name)
