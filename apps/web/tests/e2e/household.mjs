// Households: the owner creates one over two servers, adds a kid with a PIN limited to one library
// on the master, the kid enters with the PIN, and a second install sets itself up from the master.
// Usage: A_URL=http://localhost:18812 B_URL=http://localhost:18813 BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/household.mjs
// Both servers have an `alex` / "a long password" owner; A has a few libraries.
import { chromium, webkit } from 'playwright-core'

const A = process.env.A_URL ?? 'http://localhost:18812'
const B = process.env.B_URL ?? 'http://localhost:18813'
const name = process.env.BROWSER ?? 'chrome'
const out = process.env.OUT_DIR ?? '.'
const password = 'a long password'
const step = (text) => console.log(`• [${name}] ${text}`)
// WebKit reports fetches cut short by a page change as page errors.
const noise = /access control checks|Load failed|could not be reached/

const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
const open = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage()
  page.on('pageerror', (e) => noise.test(e.message) || errors.push(e.message))
  return page
}
const signIn = async (page) => {
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

step('the owner is signed in to both servers')
const page = await open()
await page.goto(`${A}/login`)
await signIn(page)
await page.waitForURL(`${A}/`)
await page.goto(`${A}/connect`)
await page.getByLabel('Server address').fill(new URL(B).host)
await page.getByRole('button', { name: 'Connect' }).click()
await page.getByLabel('Username').waitFor()
await signIn(page)
await page.waitForURL(`${A}/`)

step('creating the household, kept on A')
await page.goto(`${A}/settings/household`)
await page.getByLabel('Your password on the master server').fill(password)
await page.getByRole('button', { name: 'Create the household' }).click()
await page.getByRole('button', { name: 'Add someone' }).waitFor({ timeout: 30_000 })

step('a kid with a PIN, one library on A, nothing on B')
await page.getByRole('button', { name: 'Add someone' }).click()
await page.getByLabel('Name').fill('Kid')
await page.getByLabel('PIN').fill('1234')
const servers = page.locator('fieldset > div')
// Only the first server (A, the master, listed first) and its first library.
await servers.nth(1).getByRole('checkbox').first().uncheck()
const firstLibrary = servers.nth(0).getByRole('checkbox').nth(1)
await firstLibrary.waitFor()
const libraryName = (await servers.nth(0).locator('label').nth(1).innerText()).trim()
await firstLibrary.check()
await page.screenshot({ path: `${out}/household-editor-${name}.png` })
await page.getByRole('button', { name: 'Add', exact: true }).click()
await page.getByText('Kid').waitFor()
await page.getByText(/PIN · 1 of 2 servers/).waitFor()
await page.screenshot({ path: `${out}/household-people-${name}.png` })

step('the kid enters with their PIN, and sees one library')
await page.goto(`${A}/profiles`)
await page.getByRole('button', { name: 'Kid' }).click()
for (const digit of '0000') await page.keyboard.press(digit)
await page.keyboard.press('Enter')
await page.getByText('That PIN isn’t right.').waitFor()
for (const digit of '1234') await page.keyboard.press(digit)
await page.keyboard.press('Enter')
await page.waitForURL(`${A}/`)
await page.locator('nav a[href^="/libraries/"]').first().waitFor()
const libraries = await page.locator('nav a[href^="/libraries/"]').allInnerTexts()
if (libraries.length !== 1 || !libraries[0].includes(libraryName)) throw new Error(`the kid sees ${JSON.stringify(libraries)}, not only ${libraryName}`)

step('the owner comes back with their password')
await page.goto(`${A}/profiles`)
await page.getByRole('button', { name: 'Alex' }).click()
await page.getByRole('textbox', { name: 'Password' }).fill(password)
await page.getByRole('button', { name: 'Enter' }).click()
await page.waitForURL(`${A}/`)
await page.getByRole('button', { name: /profile, settings and servers/ }).click()
await page.locator('[role=menu] a[href^="/server/"]').first().waitFor()
await page.keyboard.press('Escape')

step('a second install sets itself up from the master')
const second = await open()
await second.goto(`${B}/connect`)
await second.getByLabel('Server address').fill(new URL(A).host)
await second.getByRole('button', { name: 'Connect' }).click()
await second.getByRole('heading', { name: /A household lives on/ }).waitFor()
await second.screenshot({ path: `${out}/household-setup-${name}.png` })
await second.getByLabel('Username').fill('alex')
await second.getByLabel('Password').fill(password)
await second.getByRole('button', { name: 'Set up from the household' }).click()
await second.waitForURL(`${B}/`, { timeout: 30_000 })
await second.goto(`${B}/profiles`)
await second.getByRole('button', { name: 'Kid' }).waitFor()

if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log(`✓ [${name}] household`)
await browser.close()
