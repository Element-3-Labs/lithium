// Share Lithium from the app: the profile menu and the About page open the dialog (keyboard only); its
// links are each network's share page for lithium.stream; Copy link copies it; TVs don't offer it.
// The networks are intercepted: nothing is really opened there.
// Usage: BASE_URL=http://localhost:18891 OUT_DIR=… node tests/e2e/share.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const site = 'https://lithium.stream/'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })
  await context.route(/^https:\/\/(x\.com|www\.facebook\.com|www\.linkedin\.com|www\.reddit\.com|bsky\.app|wa\.me|t\.me)\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Network</title>' }),
  )
  const page = await context.newPage()
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('the profile menu offers Share Lithium after Sponsor; it opens the dialog by keyboard')
  const menu = page.getByRole('button', { name: /profile, settings and servers/ })
  await menu.focus()
  await page.keyboard.press('Enter')
  const focusOn = (name) => page.waitForFunction((n) => document.activeElement?.textContent?.startsWith(n), name)
  await focusOn('About ')
  for (const name of ['Request a feature', 'Declare an issue', 'Sponsor Lithium', 'Share Lithium']) {
    await page.keyboard.press('ArrowDown')
    await focusOn(name)
  }
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Share Lithium' })
  await dialog.waitFor()

  step('each network’s link shares lithium.stream')
  const links = dialog.getByRole('list', { name: 'Share on' }).getByRole('link')
  const names = await links.allInnerTexts()
  if (names.join() !== 'X,Facebook,LinkedIn,Reddit,Bluesky,WhatsApp,Telegram,Email') throw new Error(`networks: ${names}`)
  for (const name of names) {
    const href = await dialog.getByRole('link', { name, exact: true }).getAttribute('href')
    if (!decodeURIComponent(href).includes(site)) throw new Error(`${name} doesn't share ${site}: ${href}`)
  }
  const [tab] = await Promise.all([context.waitForEvent('page'), dialog.getByRole('link', { name: 'WhatsApp' }).click()])
  await tab.waitForLoadState()
  if (!tab.url().startsWith('https://wa.me/?text=')) throw new Error(`opened ${tab.url()}`)
  await tab.close()

  step('Copy link copies it and says so')
  await dialog.getByRole('button', { name: 'Copy link' }).click()
  await dialog.getByRole('button', { name: 'Copied' }).waitFor()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  if (copied !== site) throw new Error(`copied ${copied}`)
  await page.screenshot({ path: `${out}/share.png` })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  // Radix gives the focus back a frame after the dialog hides.
  await menu.evaluate((el) => new Promise((ok, no) => { const t = Date.now(); (function check() { if (el === document.activeElement) ok(); else if (Date.now() - t > 2000) no(new Error('focus did not come back to the profile menu')); else requestAnimationFrame(check) })() }))

  step('the About page has a Share Lithium button')
  await page.goto(`${base}/about`)
  await page.getByRole('button', { name: 'Share Lithium' }).click()
  await dialog.waitFor()
  await page.keyboard.press('Escape')

  step('in TV mode, nothing offers it')
  await page.goto(`${base}/about?tv=1`)
  await page.getByRole('heading', { name: /^Lithium / }).waitFor()
  if (await page.getByRole('button', { name: 'Share Lithium' }).count()) throw new Error('TV mode offers Share Lithium')
  step('passed')
} finally {
  await browser.close()
}
