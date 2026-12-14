// Two servers in one browser: the page's own server (A, Alex is owner) and Claudy (B, Alex is a viewer).
// Usage: A_URL=http://localhost:18802 B_URL=http://localhost:18801 OUT_DIR=… node tests/e2e/multiserver.mjs
// Both servers have "Breaking Bad" (B only its first episode), and an `alex` / "a long password" account.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const A = process.env.A_URL ?? 'http://localhost:18802'
const B = process.env.B_URL ?? 'http://localhost:18801'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const password = 'a long password'
const step = (name) => console.log(`• ${name}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

step('sign in to the page’s own server')
await page.goto(`${A}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill(password)
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${A}/`)
await shown(page)

step('add Claudy and sign in there')
await page.goto(`${A}/connect`)
await page.getByLabel('Server address').fill(new URL(B).host)
await page.getByRole('button', { name: 'Connect' }).click()
await page.getByText('Use the account the owner of “Claudy” made for you.').waitFor()
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill(password)
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${A}/`)
await shown(page)

step('libraries of both servers, labelled with their server')
await page.getByRole('link', { name: /TV Shows.*Claudy/ }).first().waitFor()
await page.getByRole('link', { name: /TV Shows.*Den/ }).first().waitFor()
await page.screenshot({ path: `${out}/multi-home.png` })

step('one search result for a title on both servers')
await page.goto(`${A}/search?q=Breaking`)
await page.getByText('2 sources').first().waitFor({ timeout: 20_000 })
// The results settle after both servers answer: give the merge a moment.
// Only the libraries' section: "More titles" (online, with a TMDB key) links to titles too.
const titles = page.getByRole('region', { name: 'In your libraries' }).locator('a[href^="/title/"]')
for (let i = 0; i < 20 && (await titles.count()) !== 1; i++) await page.waitForTimeout(250)
const results = await titles.count()
if (results !== 1) throw new Error(`expected one result, got ${results}`)
await page.screenshot({ path: `${out}/multi-search.png` })

step('an episode on both servers: Play’s menu lists both copies, and one is chosen there')
// A plain Play takes the best copy at once; the ▾ beside it offers each copy.
await page.goto(`${A}/title/thetvdb-81189~1e1`)
const more = page.getByRole('main').getByRole('button', { name: 'More ways to play' })
await more.waitFor({ timeout: 20_000 })
for (let i = 0; i < 40; i++) {
  await more.click()
  if ((await page.getByRole('menuitem', { name: /^Play from (Claudy|Den)/ }).count()) === 2) break
  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)
}
const options = page.getByRole('menuitem', { name: /^Play from (Claudy|Den)/ })
if ((await options.count()) !== 2) throw new Error(`expected 2 copies in Play’s menu, got ${await options.count()}`)
if ((await page.getByRole('menuitem', { name: /\(default\)$/ }).count()) !== 1) throw new Error('no copy marked as Play’s default')
await page.screenshot({ path: `${out}/multi-picker.png` })
await page.getByRole('menuitem', { name: /^Play from Claudy/ }).click()
await page.locator('video').waitFor({ timeout: 20_000 })
await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 2, null, { timeout: 30_000 })
await page.keyboard.press('Escape')

step('progress was saved on Claudy')
const token = (await (await fetch(`${B}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password }) })).json()).token
const continuing = await (await fetch(`${B}/api/v1/me/continue`, { headers: { authorization: `Bearer ${token}` } })).json()
if (!continuing.some((i) => i.kind === 'episode')) throw new Error('no progress on Claudy')

step('an episode on one server only plays at once')
await page.goto(`${A}/title/thetvdb-81189~1`)
const plays = page.getByRole('button', { name: /^Play / })
await plays.nth(1).waitFor({ timeout: 20_000 })
await plays.nth(1).click()
await page.locator('video').waitFor({ timeout: 20_000 })
await page.keyboard.press('Escape')

step('the Server menu lists only servers Alex administers')
await page.getByRole('button', { name: /profile, settings and servers/ }).click()
await page.locator('[role=menu] a[href^="/server/"]').first().click()
await page.waitForURL(/\/server\/[^/]+$/)
await shown(page)
const administered = decodeURIComponent(new URL(page.url()).pathname.split('/')[2])
const own = (await (await fetch(`${A}/api/v1/health`)).json()).public_key
if (administered !== own) throw new Error('Server menu opened another server')

step('Settings → Servers lists both')
await page.goto(`${A}/settings/servers`)
await page.getByText('Claudy').first().waitFor()
await page.getByText('This server').first().waitFor()
// A card's details keep their width: the controls wrap below them instead of squeezing them.
for (const width of [1280, 760]) {
  await page.setViewportSize({ width, height: 900 })
  const narrowest = await page.locator('li').filter({ has: page.getByRole('switch') }).evaluateAll((cards) =>
    Math.min(...cards.map((li) => li.firstElementChild.getBoundingClientRect().width)))
  if (narrowest < 240) throw new Error(`a server card's details are squeezed to ${narrowest}px at ${width}px`)
  await page.screenshot({ path: `${out}/multi-servers-${width}.png` })
}
await page.setViewportSize({ width: 1440, height: 900 })

step('Claudy turned off: its libraries leave the app; turned on, they come back')
await page.getByRole('switch', { name: 'Use Claudy' }).click()
await page.getByText('Turned off', { exact: false }).waitFor()
await page.goto(`${A}/`)
// One server left: its libraries no longer carry its name.
await page.getByRole('link', { name: /^TV Shows$/ }).first().waitFor()
if (await page.getByRole('link', { name: /TV Shows.*Claudy/ }).count()) throw new Error('a turned-off server still shows its libraries')
await page.reload()
await page.goto(`${A}/settings/servers`)
if (await page.getByRole('switch', { name: 'Use Claudy' }).isChecked()) throw new Error('turned off did not last a reload')
await page.getByRole('switch', { name: 'Use Claudy' }).click()
await page.getByText('Signed in as', { exact: false }).nth(1).waitFor()
await page.goto(`${A}/`)
await page.getByRole('link', { name: /TV Shows.*Claudy/ }).first().waitFor()
await page.goto(`${A}/settings/servers`)

step('link a device: the code hands both servers over')
await page.getByRole('button', { name: 'Link a device' }).click()
const linkDialog = page.getByRole('dialog', { name: 'Link a device' })
await linkDialog.getByRole('button', { name: 'Show a code' }).click()
const codeText = await linkDialog.getByLabel(/^Code /).textContent({ timeout: 15_000 })
const code = codeText.replace(/\s/g, '')
const address = await linkDialog.getByText(/^localhost:\d+$/).textContent()
await page.screenshot({ path: `${out}/multi-link.png` })

const other = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const tv = await other.newPage()
tv.on('pageerror', (e) => errors.push(`second device: ${e.message}`))
await tv.goto(`${B}/connect`)
await tv.getByLabel('Address shown on the other device').fill(address)
await tv.getByLabel('Code').fill(code.slice(0, 3) + ' ' + code.slice(3))
await tv.getByRole('button', { name: 'Add my servers' }).click()
await tv.waitForURL(`${B}/`)
await shown(tv)
await tv.getByRole('link', { name: /TV Shows.*Claudy/ }).first().waitFor()
await tv.getByRole('link', { name: /TV Shows.*Den/ }).first().waitFor()
await tv.reload()
await tv.getByRole('link', { name: /TV Shows.*Den/ }).first().waitFor({ timeout: 15_000 })

step('the code works only once, and the linked device named itself')
const again = await fetch(`${A}/api/v1/links/claim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) })
if (again.status !== 404) throw new Error(`second claim answered ${again.status}`)
const ownerToken = (await (await fetch(`${A}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password }) })).json()).token
const devices = await (await fetch(`${A}/api/v1/me/devices`, { headers: { authorization: `Bearer ${ownerToken}` } })).json()
if (devices.some((d) => d.name === 'Linked device')) throw new Error('linked device kept its placeholder name')
await other.close()

if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
console.log('✓ multi-server test passed')
await browser.close()
