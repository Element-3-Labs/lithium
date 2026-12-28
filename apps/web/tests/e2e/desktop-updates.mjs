// "Check for updates" in the desktop app, with Tauri's bridge stubbed: a newer version found when the app
// opens is offered in a note, on screen; the app checks when it opens,
// Settings › Devices shows its version and checks on demand (up to date, a newer version offered in
// a note, a failed check), About checks too and offers the update in a note and with its own
// Install and restart button (a spinner on it until the app restarts), the note's button spins then gives way to the progress, and the tray's "Check for Updates…" checks and answers in a note.
// Usage: SERVER=http://localhost:18802 USER_NAME=… USER_PASSWORD=… APP_URL=… BROWSER=chrome|webkit node tests/e2e/desktop-updates.mjs
import { chromium, webkit } from 'playwright-core'

const server = process.env.SERVER ?? 'http://localhost:18802'
const login = await (await fetch(`${server}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: process.env.USER_NAME, password: process.env.USER_PASSWORD }) })).json()
const health = await (await fetch(`${server}/api/v1/health`)).json()

// WebKit is what the desktop app runs in on a Mac.
const browser = process.env.BROWSER === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext()
await context.addInitScript(([entry]) => {
  localStorage.setItem('lithium-servers', JSON.stringify([entry]))
  const callbacks = {}
  let next = 1
  window.__fire = {}
  window.__checks = 0
  // What the next check answers: a newer version, null (up to date), or { error }.
  window.__answer = null
  window.__installs = 0
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback: (callback) => {
      const id = next++
      callbacks[id] = callback
      return id
    },
    invoke: async (command, args) => {
      if (command === 'plugin:app|version') return '0.5.1'
      if (command === 'check_update') {
        window.__checks++
        if (window.__answer?.error) throw window.__answer.error
        return window.__answer
      }
      if (command === 'install_update') return void window.__installs++
      if (command === 'nearby_state') return { device: 'Test Mac', apps: [], servers: [] }
      if (command === 'plugin:event|listen') {
        window.__fire[args.event] = (payload) => callbacks[args.handler]({ event: args.event, id: 1, payload })
        return 1
      }
      return null
    },
  }
}, [{ key: health.public_key, url: server, name: health.server_name, token: login.token, user: null }])
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && !/Access to fetch at 'https:\/\/|net::ERR_|Failed to load resource/.test(m.text()) && errors.push(m.text()))
const step = (name) => console.log(`• ${name}`)
const app = process.env.APP_URL ?? 'http://localhost:4173'

/** The update note, on screen (in the viewport, not covered) with its Install and restart button. */
async function noteShown(version) {
  const note = page.locator('[data-sonner-toast]').filter({ hasText: `Lithium ${version} is available` })
  await note.getByRole('button', { name: 'Install and restart' }).waitFor()
  // Past its slide-in.
  await page.waitForTimeout(1000)
  const box = await note.boundingBox()
  const view = page.viewportSize()
  if (!box || box.x < 0 || box.y < 0 || box.x + box.width > view.width || box.y + box.height > view.height) throw new Error(`the update note is off screen: ${JSON.stringify(box)}`)
  const top = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-sonner-toast]') != null, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
  if (!top) throw new Error('the update note is covered')
  return note
}

step('a newer version found when the app opens is offered in a note, top right')
await page.addInitScript(() => (window.__answer = sessionStorage.getItem('answer') ? JSON.parse(sessionStorage.getItem('answer')) : null))
await page.goto(`${app}/`)
await page.evaluate(() => sessionStorage.setItem('answer', JSON.stringify({ version: '0.6.0', notes: null })))
await page.reload()
await page.waitForFunction(() => window.__checks >= 1, null, { timeout: 15_000 })
await noteShown('0.6.0')

step('narrowed to a phone, the note is a whole card on screen, its button inside it, below the Mac window buttons')
// The window narrowed while the note shows: the app switches to its phone layout under it.
await page.setViewportSize({ width: 390, height: 844 })
const narrow = await noteShown('0.6.0')
const card = await narrow.evaluate((el) => {
  const box = el.getBoundingClientRect()
  const button = el.querySelector('button[data-button]').getBoundingClientRect()
  return { top: box.top, mac: document.documentElement.classList.contains('mac-app'), position: getComputedStyle(el).position, background: getComputedStyle(el).backgroundColor, width: box.width, inside: button.left >= box.left && button.right <= box.right && button.bottom <= box.bottom }
})
if (card.position !== 'absolute' || card.background === 'rgba(0, 0, 0, 0)' || card.width < 300 || !card.inside || card.top < (card.mac ? 44 : 16)) throw new Error(`the update note isn't a card on a phone: ${JSON.stringify(card)}`)
await page.setViewportSize({ width: 1280, height: 720 })
await page.evaluate(() => sessionStorage.removeItem('answer'))

step('the app checks for updates when it opens, quietly when up to date')
await page.goto(`${app}/`)
await page.waitForFunction(() => window.__checks >= 1 && window.__fire['check-updates'], null, { timeout: 15_000 })
if (await page.getByText('Lithium is up to date').count()) throw new Error('an automatic check spoke up')

step('Settings › Devices shows the version and checks on demand')
await page.goto(`${app}/settings/devices`)
const section = page.getByRole('region', { name: 'Updates' })
await section.getByText('Version 0.5.1').waitFor()
await section.getByRole('button', { expanded: false }).click()
await section.getByRole('button', { name: 'Check for updates' }).click()
await section.getByRole('status').filter({ hasText: 'Lithium is up to date.' }).waitFor()

step('a newer version is offered, with Install and restart')
await page.evaluate(() => (window.__answer = { version: '0.6.0', notes: null }))
await section.getByRole('button', { name: 'Check for updates' }).click()
await section.getByRole('status').filter({ hasText: 'Lithium 0.6.0 is available.' }).waitFor()
await section.getByText('Version 0.5.1 · 0.6.0 available').waitFor()
await page.getByText('Lithium 0.6.0 is available', { exact: true }).waitFor()
await page.getByRole('button', { name: 'Install and restart' }).waitFor()

step('a failed check says why')
await page.evaluate(() => (window.__answer = { error: 'error sending request' }))
await section.getByRole('button', { name: 'Check for updates' }).click()
await section.getByRole('status').filter({ hasText: 'Couldn’t check for updates: error sending request' }).waitFor()

step('About: a newer version shows in a note and with its own Install and restart button')
await page.goto(`${app}/about`)
// The app's own check when it opens goes first: one still running re-renders Install and restart, which loses its focus.
await page.waitForFunction(() => window.__checks >= 1)
const checkNow = page.getByRole('button', { name: 'Check for updates' })
await page.waitForFunction(() => ![...document.querySelectorAll('button')].some((b) => b.textContent.includes('Check for updates') && b.disabled))
await page.evaluate(() => (window.__answer = { version: '0.6.0', notes: null }))
await checkNow.click()
await page.waitForFunction(() => window.__checks >= 2)
await page.getByRole('status').filter({ hasText: 'Lithium 0.6.0 is available.' }).waitFor()
await page.getByText('Lithium 0.6.0 is available', { exact: true }).waitFor()
const note = page.locator('[data-sonner-toast]').filter({ hasText: 'Lithium 0.6.0 is available' })
await note.getByRole('button', { name: 'Install and restart' }).waitFor()
const install = page.locator('main').getByRole('button', { name: 'Install and restart' })
await install.focus()
await page.keyboard.press('Enter')
await page.waitForFunction(() => window.__installs === 1)

step('while it installs, the button spins and stays disabled until the app restarts')
await page.getByRole('status').filter({ hasText: 'Installing Lithium 0.6.0… Lithium restarts when it’s done.' }).waitFor()
if (!(await install.isDisabled())) throw new Error('Install and restart is still enabled while installing')
if (!(await install.locator('svg.motion-safe\\:animate-spin').count())) throw new Error('no spinner on Install and restart')
if (!(await page.getByRole('button', { name: 'Check for updates' }).isDisabled())) throw new Error('Check for updates is enabled while installing')

step('the note’s own button spins at once, then the note shows the download and the install, and stays')
await page.goto(`${app}/`)
await page.waitForFunction(() => window.__checks >= 1 && window.__fire['check-updates'], null, { timeout: 15_000 })
await page.evaluate(() => (window.__answer = { version: '0.6.0', notes: null }))
await page.evaluate(() => window.__fire['check-updates']())
await (await noteShown('0.6.0')).getByRole('button', { name: 'Install and restart' }).click()
const updating = page.locator('[data-sonner-toast]').filter({ hasText: 'Lithium 0.6.0' })
await updating.getByRole('button', { name: 'Install and restart', disabled: true }).locator('svg[class*="animate-spin"]').waitFor({ timeout: 2000 })
if (process.env.OUT_DIR) await updating.screenshot({ path: `${process.env.OUT_DIR}/update-starting.png` })
await page.waitForFunction(() => window.__installs === 1)
// Longer than a dismissed note takes to leave.
await page.waitForTimeout(1500)
if (!(await updating.isVisible())) throw new Error('the update note left after its button was clicked')
await page.evaluate(() => window.__fire['update-progress']({ downloaded: 42_000_000, total: 100_000_000 }))
await updating.getByText('42% ·').waitFor()
if (await updating.getByRole('button', { name: 'Install and restart' }).count()) throw new Error('the button is still there next to the progress bar')
await page.evaluate(() => window.__fire['update-installing']())
await updating.getByText('Installing Lithium 0.6.0…').waitFor()
if (process.env.OUT_DIR) await page.screenshot({ path: `${process.env.OUT_DIR}/update-installing.png` })

step('over the full-screen player, the note’s button works, and the player stays open')
await page.goto(`${app}/music`)
await page.waitForFunction(() => window.__checks >= 1 && window.__fire['check-updates'], null, { timeout: 15_000 })
await page.locator('main').getByRole('link', { name: /^Music/ }).first().click()
await page.waitForURL(/\/libraries\//)
await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
await page.waitForURL(/\/title\//)
await page.getByRole('button', { name: 'Play', exact: true }).first().click()
const bar = page.getByRole('region', { name: /^Now playing/ })
await bar.locator('button[aria-describedby]').click()
const player = page.getByRole('dialog')
await player.waitFor()
await page.evaluate(() => (window.__answer = { version: '0.6.0', notes: null }))
await page.evaluate(() => window.__fire['check-updates']())
const over = await noteShown('0.6.0')
if (process.env.OUT_DIR) await page.screenshot({ path: `${process.env.OUT_DIR}/update-over-player.png` })
// Where a person clicks, whatever takes the click there.
const at = await over.getByRole('button', { name: 'Install and restart' }).boundingBox()
await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
await updating.getByRole('button', { name: 'Install and restart', disabled: true }).locator('svg[class*="animate-spin"]').waitFor({ timeout: 2000 })
await page.waitForFunction(() => window.__installs === 1, null, { timeout: 5000 })
if (!(await player.isVisible())) throw new Error('the player closed when the note was clicked')

step('the tray’s Check for Updates… answers in a note')
await page.evaluate(() => (window.__answer = null))
await page.goto(`${app}/`)
await page.waitForFunction(() => window.__fire['check-updates'], null, { timeout: 15_000 })
await page.evaluate(() => window.__fire['check-updates']())
await page.getByText('Lithium is up to date', { exact: true }).waitFor()

if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
await browser.close()
console.log('desktop-updates: ok')
