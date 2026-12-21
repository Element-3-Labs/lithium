// The short way at home, as the apps run (the UI on its own origin, the server elsewhere): the app
// connects to the server by its "public" address; the owner sets its address on the home network in
// Server → At home; the app then reaches the server there, and once that address stops answering
// (leaving home) it goes back to the public one, still working. Both names are stand-ins Chrome
// resolves to this computer: away.test (the public address) and home.test (the home network).
// Usage: APP_URL=… SERVER=host:port OUT_DIR=… node tests/e2e/home-address.mjs (run.mjs: app mode).
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const app = process.env.APP_URL ?? 'http://localhost:4173'
const port = (process.env.SERVER ?? 'localhost:18802').split(':')[1]
const away = `http://away.test:${port}`
const home = `http://home.test:${port}`
const out = process.env.OUT_DIR ?? '.'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

const key = (await (await fetch(`http://127.0.0.1:${port}/api/v1/health`)).json()).public_key
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--host-resolver-rules=MAP away.test 127.0.0.1, MAP home.test 127.0.0.1'] })
// A TV's shell (Tizen): the app's UI on its own origin.
const tv = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
await tv.addInitScript(() => { window.lithiumShell = { platform: 'tizen', tv: true } })
const page = await tv.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
/** Where the app's API requests went, by origin, since the last `reset`. */
let hits = { away: 0, home: 0 }
page.on('request', (r) => {
  const url = r.url()
  if (!url.includes('/api/v1/') || url.endsWith('/api/v1/health')) return
  if (url.startsWith(away)) hits.away++
  if (url.startsWith(home)) hits.home++
})
const reset = () => (hits = { away: 0, home: 0 })
/** Moves inside the app, as a person does: the running app, not a new start. */
const go = (path) => page.evaluate((path) => {
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}, path)
const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('lithium-servers') ?? '[]'))

try {
  step('connect to the server by its public address and sign in')
  await page.goto(`${app}/`)
  await page.getByRole('button', { name: /Connect to a server/ }).click()
  await page.getByLabel('Server address').fill(away)
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${app}/`)
  await shown(page)
  if (hits.home) throw new Error('the app used a home address before one was set')

  step('the owner sets the address on the home network, in the server\'s own page')
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await owner.goto(`http://localhost:${port}/login`)
  await owner.getByLabel('Username').fill('alex')
  await owner.getByLabel('Password').fill('a long password')
  await owner.getByRole('button', { name: 'Sign in' }).click()
  await owner.waitForURL((url) => !url.pathname.startsWith('/login'))
  await owner.goto(`http://localhost:${port}/server/${encodeURIComponent(key)}/settings/server`)
  await owner.getByRole('button', { name: /^At home/ }).click()
  const field = owner.getByLabel(/Address on your home network/)
  await field.fill(home.replace('http://', ''))
  await field.press('Enter')
  await owner.getByRole('button', { name: new RegExp(`^At home.*${home.replace(/\./g, '\\.')}`) }).waitFor()
  await owner.screenshot({ path: `${out}/home-address-setting.png` })
  await owner.close()

  step('the app, started again, reaches the server at home')
  await page.goto(`${app}/`)
  await shown(page)
  await go('/settings/servers')
  await page.getByText(`${away} · at home`).waitFor({ timeout: 15_000 })
  reset()
  const searched = page.waitForResponse((r) => r.url().includes('/api/v1/search') && r.ok())
  await go('/search?q=sintel')
  console.log('  search went to', (await searched).url())
  if (!hits.home || hits.away) throw new Error(`requests went home ${hits.home}, away ${hits.away}`)
  const stored = (await kept())[0]
  if (stored?.url !== away) throw new Error(`the device keeps ${stored?.url}, not the address given`)
  await page.screenshot({ path: `${out}/home-address-servers.png` })

  step('leaving home: the home address stops answering, the app goes back to the public one')
  await page.route(`${home}/**`, (route) => route.abort('addressunreachable'))
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await go('/settings/servers')
  await page.getByText(away, { exact: true }).waitFor({ timeout: 15_000 })
  reset()
  const again = page.waitForResponse((r) => r.url().includes('/api/v1/search') && r.ok())
  await go('/search?q=tears')
  await again
  if (!hits.away) throw new Error('no request reached the public address after leaving home')
  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  console.log('home-address: passed')
} finally {
  await browser.close()
}
