// Phone apps: the web build on another origin, as the iOS app and as the Android app on a phone
// (a fake `window.lithiumShell`, as the shells set it), in Chrome's phone emulation. Each connects
// to the server, signs in with a token, shows the tab bar (not TV mode) and names itself.
// Usage: APP_URL=… SERVER=localhost:18802 USER_NAME=alex USER_PASSWORD=… OUT=… node tests/e2e/phone-apps.mjs
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const server = process.env.SERVER ?? 'localhost:18802'
const app = process.env.APP_URL ?? 'http://localhost:4173'
const out = process.env.OUT ?? '.'
const PHONES = [
  {
    name: 'iPhone',
    shell: { platform: 'ios', tv: false, form: 'phone' },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  },
  {
    name: 'Android phone',
    shell: { platform: 'android', tv: false, form: 'phone' },
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
  },
]

const browser = await chromium.launch({ channel: 'chrome', headless: true })
for (const phone of PHONES) {
  const step = (s) => console.log(`• [${phone.name}] ${s}`)
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: phone.userAgent })
  await context.addInitScript((shell) => (window.lithiumShell = shell), phone.shell)
  const page = await context.newPage()
  const errors = []
  // Expected: no favicon, the session check before signing in, and Home's release calendar
  // (ListenBrainz), which answers no CORS to another origin; and the Android app's own plugins,
  // which a fake shell in Chrome doesn't have.
  const expected = /favicon|status of 401|listenbrainz|net::ERR_FAILED|plugin is not implemented on web/
  page.on('pageerror', (e) => !expected.test(e.message) && errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !expected.test(m.text() + (m.location().url ?? '')) && errors.push(m.text()))

  await page.goto(`${app}/`)
  step('opens on the welcome screen, not in TV mode')
  await page.getByRole('heading', { name: 'Welcome to Lithium' }).waitFor()
  if (await page.evaluate(() => document.documentElement.classList.contains('tv'))) throw new Error('a phone starts in TV mode')

  step('connects to the server by its address and signs in: a token')
  await page.getByRole('button', { name: /Connect to a server/ }).tap()
  await page.getByLabel('Server address').fill(server)
  await page.getByRole('button', { name: 'Connect' }).tap()
  await page.getByRole('heading', { name: /^Sign in to / }).waitFor()
  await page.getByLabel('Username').fill(process.env.USER_NAME)
  await page.getByLabel('Password').fill(process.env.USER_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).tap()
  await page.waitForURL(`${app}/`)
  await shown(page)
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lithium-servers') ?? '[]'))
  if (!stored.some((s) => s.url === `http://${server}` && s.token)) throw new Error('not stored: ' + JSON.stringify(stored))

  step('Home, with the tab bar')
  const tabs = page.getByRole('navigation', { name: 'Main' }).filter({ hasText: 'You' })
  await tabs.getByRole('link', { name: 'Home' }).waitFor()
  if (await page.evaluate(() => document.documentElement.classList.contains('tv'))) throw new Error('TV mode after signing in')
  await page.screenshot({ path: `${out}/phone-apps-${phone.shell.platform}-home.png` })

  step('no donation in a store app, on You or About; Share and the privacy policy are there')
  for (const path of ['/you', '/about']) {
    await page.goto(`${app}${path}`)
    await page.getByRole('button', { name: 'Share Lithium' }).waitFor()
    if (await page.getByText('Sponsor Lithium').count()) throw new Error(`${path} offers Sponsor Lithium`)
  }
  await page.getByRole('link', { name: 'Privacy policy' }).waitFor()

  step(`Settings → Devices names this one "${phone.name}"`)
  await page.goto(`${app}/settings/devices`)
  const name = page.getByLabel('This device’s name')
  await name.waitFor()
  if ((await name.inputValue()) !== phone.name) throw new Error(`named "${await name.inputValue()}"`)
  await page.screenshot({ path: `${out}/phone-apps-${phone.shell.platform}-devices.png` })

  step('reopened, it is still signed in on Home')
  await page.goto(`${app}/`)
  await tabs.getByRole('link', { name: 'Home' }).waitFor()
  if (page.url().includes('connect') || page.url().includes('login')) throw new Error(`reopened on ${page.url()}`)

  if (errors.length) throw new Error('console errors:\n' + errors.join('\n'))
  await context.close()
}
await browser.close()
console.log('✓ phone apps')
