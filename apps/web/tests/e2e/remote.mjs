// Controlling another app: one of Alex's apps (a browser tab) plays music; another one (a second
// browser context, same account) chooses it in the Remote panel, and its own player bar and queue
// then drive it: pause, seek, play another song of its queue, remove one; "This app" ends the
// control, and the laptop's own player picks the desk again.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome OUT_DIR=… node tests/e2e/remote.mjs
// The server has an `alex` account ("a long password") and a library named Music with an album of 2+ tracks of 30 s or more.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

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
  await shown(page)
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
    await desk.waitForURL(/\/libraries\//)
    await shown(desk)
    await desk.getByRole('button', { name: 'Shuffle', exact: true }).click()
    await audio(desk, () => (document.querySelector('audio')?.currentTime ?? 0) > 0.3)
    const song = (await desk.getByRole('region', { name: /Now playing/ }).getAttribute('aria-label')).replace(/^Now playing: /, '')

    step('the laptop lists the desk with its song; choosing it puts its bar in control')
    // In the profile menu, while another app is open.
    await laptop.getByRole('button', { name: /: profile, settings and servers$/ }).click()
    await laptop.getByRole('menuitem', { name: /^Your other apps/ }).click({ timeout: 15_000 })
    const panel = laptop.getByRole('dialog', { name: 'Your other apps' })
    const row = panel.getByRole('button', { name: new RegExp(`Playing · ${song.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) })
    await row.waitFor({ timeout: 10_000 })
    // Keys land on the first app.
    if (!(await row.evaluate((el) => el === document.activeElement))) throw new Error('the panel did not focus the first app')
    await laptop.screenshot({ path: `${out}/remote-list.png` })
    await laptop.keyboard.press('Enter')
    const bar = laptop.getByRole('region', { name: /^Controlling / })
    await bar.waitFor()
    await bar.getByRole('button', { name: /^Your other apps: controlling / }).waitFor()

    step('Pause in the bar pauses the desk')
    await bar.getByRole('button', { name: /^Pause / }).click()
    await audio(desk, () => document.querySelector('audio')?.paused === true)
    await bar.getByRole('button', { name: /^Play / }).waitFor()
    await laptop.screenshot({ path: `${out}/remote-bar.png` })

    step('seeking in the bar moves the desk')
    const scrubber = bar.getByRole('slider').first()
    // As with a remote: OK starts adjusting, the arrows move it, OK seeks.
    await scrubber.focus()
    await laptop.keyboard.press('Enter')
    for (let i = 0; i < 3; i++) await laptop.keyboard.press('ArrowRight')
    await laptop.keyboard.press('Enter')
    await audio(desk, () => (document.querySelector('audio')?.currentTime ?? 0) >= 5)

    step('the song\'s name opens the same full player, marked by the line along its top, and it drives the desk')
    await bar.locator('[data-expand]').click()
    // Found by its remote line: the song may change while it plays (the fixture's are short).
    const full = laptop.locator('[role=dialog].border-t-primary')
    await laptop.getByRole('dialog', { name: song }).waitFor()
    await full.getByRole('button', { name: `Play ${song}` }).click()
    await audio(desk, () => document.querySelector('audio')?.paused === false)
    await full.getByRole('button', { name: 'Lyrics' }).waitFor()
    await laptop.screenshot({ path: `${out}/remote-full.png` })
    // Paused again, for the queue step.
    await full.locator('[data-np=play]').click()
    await audio(desk, () => document.querySelector('audio')?.paused === true)
    await full.getByRole('button', { name: 'Close the player' }).click()
    await full.waitFor({ state: 'detached' })

    step('the queue is the desk’s: playing another song there, then removing one')
    await bar.getByRole('button', { name: 'Queue (Q)' }).click()
    const queueDialog = laptop.getByRole('dialog', { name: /^Queue on / })
    const rows = queueDialog.getByRole('button', { name: /^(Playing|Play from here): / })
    await rows.nth(1).waitFor({ timeout: 10_000 })
    const count = await rows.count()
    // A song after the playing one (songs already played may come first).
    const later = queueDialog.getByRole('button', { name: /^Play from here: / }).last()
    const other = (await later.getAttribute('aria-label')).replace(/^Play from here: /, '').replace(/, .*$/, '')
    await later.click()
    await desk.getByRole('region', { name: `Now playing: ${other}` }).waitFor({ timeout: 15_000 })
    await laptop.screenshot({ path: `${out}/remote-queue.png` })
    await queueDialog.getByRole('button', { name: /^Remove / }).last().click()
    await laptop.waitForFunction((n) => document.querySelectorAll('[role=dialog] [data-act=play]').length === n - 1, count, { timeout: 10_000 })
    await laptop.keyboard.press('Escape')

    step('"This app" in the picker ends the control')
    await bar.getByRole('button', { name: /^Your other apps: controlling / }).click()
    await laptop.getByRole('menuitemradio', { name: 'This app' }).click()
    await bar.waitFor({ state: 'detached' })

    step('the laptop’s own player picks the desk again from its "Your other apps" menu')
    await laptop.getByRole('link', { name: 'Music', exact: true }).first().click()
    await laptop.waitForURL(/\/libraries\//)
    await shown(laptop)
    await laptop.getByRole('button', { name: 'Shuffle', exact: true }).click()
    const own = laptop.getByRole('region', { name: /^Now playing: / })
    await own.getByRole('button', { name: 'Your other apps' }).click()
    await laptop.getByRole('menuitemradio').filter({ hasNotText: 'This app' }).first().click()
    await bar.waitFor()
    await audio(laptop, () => document.querySelector('audio')?.paused === true)
    await laptop.screenshot({ path: `${out}/remote-picked.png` })

    step('N opens only the desk\'s full player, not this app\'s own paused one')
    await laptop.locator('body').press('n')
    await laptop.getByRole('dialog').first().waitFor()
    const open = await laptop.getByRole('dialog').evaluateAll((els) => els.map((el) => el.classList.contains('border-t-primary')))
    if (open.length !== 1 || !open[0]) throw new Error(`expected the desk's full player alone, got ${JSON.stringify(open)}`)
    await laptop.keyboard.press('Escape')
    step('ok')
  } finally {
    await browser.close()
  }
}

for (const name of browsers) await run(name)
