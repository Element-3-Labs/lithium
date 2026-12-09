// The profile menu (About first, then the servers; Switch profile last) and the About page it opens: the app's version,
// commit and build time, and each signed-in server's version. Keyboard only.
// Usage: BASE_URL=http://localhost:18891 OUT_DIR=… node tests/e2e/about.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const version = /^version\s*=\s*"([^"]+)"/m.exec(readFileSync(new URL('../../../../Cargo.toml', import.meta.url), 'utf8'))[1]

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)

  step('the profile menu starts with About, then the managed server (no other profiles: no Switch profile)')
  const menu = page.getByRole('button', { name: /profile, settings and servers/ })
  await menu.focus()
  await page.keyboard.press('Enter')
  const items = page.getByRole('menuitem')
  await items.first().waitFor()
  const names = (await items.allInnerTexts()).map((t) => t.trim())
  if (names[0] !== `About ${version}`) throw new Error(`About ${version} is not first: ${names.join(' | ')}`)
  if (names.indexOf('Settings') < 2) throw new Error(`no server between About and Settings: ${names.join(' | ')}`)
  if (names.includes('Switch profile')) throw new Error('Switch profile offered with nobody to switch to')

  step('About opens with the keyboard; its first link has focus')
  // Arrows, like a remote, up to About.
  await page.keyboard.press('ArrowDown')
  for (let i = 0; i < 20 && !(await items.first().evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('ArrowUp')
  if (!(await items.first().evaluate((el) => el === document.activeElement))) throw new Error('About does not have focus')
  await page.keyboard.press('Enter')
  await page.waitForURL(`${base}/about`)
  await page.getByRole('heading', { name: `Lithium ${version}` }).waitFor()
  await page.waitForFunction(() => document.activeElement?.textContent?.startsWith('What’s new'), null, { timeout: 5000 }).catch(async (e) => {
    console.error('focused:', await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200)))
    throw e
  })

  step('it shows the commit, the build time and the server’s version')
  const main = page.locator('main')
  for (const term of ['Commit', 'Built', 'Runs on']) await main.getByText(term, { exact: true }).waitFor()
  const commit = await main.locator('dt:text-is("Commit") + dd').innerText()
  if (!/^[0-9a-f]{7,}$|^unknown$/.test(commit)) throw new Error(`odd commit: ${commit}`)
  const servers = page.getByRole('region', { name: 'Your servers' })
  await servers.locator('dd').filter({ hasText: / · / }).first().waitFor({ timeout: 5000 })
  await page.screenshot({ path: `${out}/about.png` })
  step('passed')
} finally {
  await browser.close()
}
