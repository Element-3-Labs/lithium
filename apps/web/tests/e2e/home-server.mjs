// Home server: a computer starts on its own server (name only, no password), adds a profile, then
// signs in to a home server: its server joins the home household, each profile as chosen.
// Usage: APP_URL=http://localhost:4173 LOCAL=127.0.0.1:18941 HOME_SERVER=127.0.0.1:18942 OUT_DIR=… node tests/e2e/home-server.mjs
// LOCAL is blank (this computer’s server); HOME_SERVER has the owner `alex` ("a long password") and a user `sam`, no household.
// The desktop app is faked: its server is LOCAL, its keychain lives in localStorage.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const app = process.env.APP_URL ?? 'http://localhost:4173'
const localServer = `http://${process.env.LOCAL ?? '127.0.0.1:18941'}`
const homeServer = process.env.HOME_SERVER ?? '127.0.0.1:18942'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
/** A desktop app: Tauri's bridge answers the server and keychain commands. */
async function desktop() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await context.addInitScript((server) => {
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
      transformCallback: () => Math.floor(Math.random() * 1e9),
      invoke: async (cmd, args) => {
        if (cmd === 'start_server') return server
        if (cmd === 'local_secret_get') return localStorage.getItem('fake-keychain')
        if (cmd === 'local_secret_set') return localStorage.setItem('fake-keychain', args.password)
        return null
      },
    }
  }, localServer)
  const page = await context.newPage()
  page.on('pageerror', (e) => console.error('page error:', e.message))
  return page
}

try {
  step('another computer connects the home server: its owner signs in, a household is made there')
  const other = await desktop()
  await other.goto(`${app}/`)
  await other.getByRole('button', { name: /Connect to my home server/ }).click()
  await other.getByLabel('Server address').fill(homeServer)
  await other.getByRole('button', { name: 'Connect' }).click()
  await other.getByRole('heading', { name: /^Sign in to / }).waitFor()
  await other.getByLabel('Username').fill('sam')
  await other.getByLabel('Password').fill('a long password')
  await other.getByRole('button', { name: 'Sign in', exact: true }).click()
  await other.getByText(/Only the owner or an admin/).waitFor()
  await other.getByLabel('Username').fill('alex')
  await other.getByRole('button', { name: 'Sign in', exact: true }).click()
  await other.waitForURL(`${app}/`, { timeout: 30_000 })
  await other.goto(`${app}/profiles`)
  await other.getByRole('button', { name: 'Sam' }).waitFor()
  await other.context().close()

  step('this computer starts on its own server: only a name')
  const page = await desktop()
  await page.goto(`${app}/`)
  await page.getByRole('button', { name: /Start on this computer/ }).click()
  await page.getByRole('heading', { name: 'What’s your name?' }).waitFor()
  if (await page.getByLabel('Password').count()) throw new Error('a password is asked')
  await page.getByLabel('Your name').fill('Edgar')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { name: 'Pick a folder with your media' }).waitFor()
  if (!(await page.evaluate(() => localStorage.getItem('fake-keychain')))) throw new Error('no password in the keychain')

  step('a profile "Kid" with a PIN; the household opens without a password')
  await page.goto(`${app}/settings/household`)
  await page.getByRole('button', { name: 'Add someone' }).click()
  await page.getByLabel('Name').fill('Kid')
  await page.getByLabel('PIN').fill('1234')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByText('Kid', { exact: true }).waitFor()

  step('sign in to the home server; Kid is added as a new person')
  await page.getByRole('button', { name: 'Sign in to a home server' }).click()
  await page.getByLabel('Server address').fill(homeServer)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { name: /^Who is who on / }).waitFor()
  await page.getByRole('combobox', { name: 'Kid in the home household' }).waitFor()
  await page.screenshot({ path: `${out}/home-server-fates.png` })
  await page.getByRole('button', { name: 'Join the home household' }).click()
  await page.waitForURL(`${app}/`, { timeout: 30_000 })

  step('Who’s watching? lists the home household with Kid')
  await page.goto(`${app}/profiles`)
  for (const name of ['Alex', 'Sam', 'Kid']) await page.getByRole('button', { name }).waitFor()
  await page.screenshot({ path: `${out}/home-server-profiles.png` })
  step('Kid enters with their PIN, on this computer’s server')
  await page.getByRole('button', { name: 'Kid' }).click()
  for (const key of '1234') await page.keyboard.press(key)
  await page.keyboard.press('Enter')
  await page.waitForURL(`${app}/`, { timeout: 30_000 })
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('lithium-servers') ?? '[]'))
  if (!kept.some((s) => /127\.0\.0\.1:18941/.test(s.url) && s.token)) throw new Error(`Kid isn't in on this computer's server: ${JSON.stringify(kept)}`)
  console.log('home-server: all passed')
} finally {
  await browser.close()
}
