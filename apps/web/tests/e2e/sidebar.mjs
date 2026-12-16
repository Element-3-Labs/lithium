// The sidebar fits without scrolling, its icons (the settings one beside the logo too) and person menu work by mouse and keys, and
// "Customize the sidebar" (beside the logo, in the person menu, in Appearance) arranges it in a dialog, for this person on every device.
// Usage: LITHIUM_URL=http://localhost:18816 BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/sidebar.mjs
// The server has an `alex` / "a long password" owner, 8 libraries (Lib 1…Lib 8) and 8 pinned playlists.
import { chromium, webkit } from 'playwright-core'
import { shown as pageShown } from './lib/pages.mjs'

const base = process.env.LITHIUM_URL ?? 'http://localhost:18816'
const name = process.env.BROWSER ?? 'chrome'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [${name}] ${text}`)
const noise = /access control checks|Load failed|could not be reached/
const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
const open = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage()
  page.on('pageerror', (e) => noise.test(e.message) || errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await pageShown(page)
  await page.locator('nav a[href^="/libraries/"]').first().waitFor()
  return page
}
const libraries = (page) => page.getByRole('navigation', { name: 'Main' }).locator('a[href^="/libraries/"]').allInnerTexts()

const page = await open()
step('fits without a scrollbar at 1280×800')
await page.waitForTimeout(800)
await page.screenshot({ path: `${out}/sidebar-${name}.png` })
const overflow = await page.evaluate(() => {
  const area = document.querySelector('nav[aria-label="Main"] > div.overflow-y-auto')
  return area.scrollHeight - area.clientHeight
})
if (overflow > 0) throw new Error(`the sidebar scrolls by ${overflow}px`)
if ((await page.getByRole('group', { name: 'Playlists' }).locator('a[href^="/playlists/"]').count()) > 3) throw new Error('more than three playlists shown')

step('header icons')
const nav = page.getByRole('navigation', { name: 'Main' })
await nav.getByRole('link', { name: 'Discover' }).click()
await page.waitForURL(`${base}/discover`)
await pageShown(page)
await nav.getByRole('link', { name: 'Calendar' }).click()
await page.waitForURL(`${base}/calendar`)
await pageShown(page)
await nav.getByRole('button', { name: 'Search or jump to' }).click()
await page.getByRole('dialog', { name: 'Search or jump to' }).waitFor()
await page.keyboard.press('Escape')

step('the logo opens Home with a click, and never takes the focus')
const logo = nav.getByRole('link', { name: 'Lithium' })
const onLogo = () => logo.evaluate((el) => el === document.activeElement)
await logo.click()
await page.waitForURL(`${base}/`)
await pageShown(page)
if (await onLogo()) throw new Error('a click gives the logo the focus')
for (const key of ['ArrowUp', 'ArrowLeft', 'Shift+Tab']) {
  await nav.getByRole('button', { name: 'Customize the sidebar' }).focus()
  await page.keyboard.press(key)
  if (await onLogo()) throw new Error(`${key} gives the logo the focus`)
}

step('the settings icon beside the logo opens the sidebar’s settings in a dialog, on the same page')
const customize = nav.getByRole('button', { name: 'Customize the sidebar' })
const [logoBox, iconBox] = [await nav.getByRole('link', { name: 'Lithium' }).boundingBox(), await customize.boundingBox()]
if (Math.abs(logoBox.y + logoBox.height / 2 - (iconBox.y + iconBox.height / 2)) > 2) throw new Error('the settings icon isn’t on the logo’s row')
const navBox = await nav.boundingBox()
if (navBox.x + navBox.width - (iconBox.x + iconBox.width) > 24) throw new Error('the settings icon isn’t at the end of the row')
const here = page.url()
await customize.click()
const dialog = page.getByRole('dialog', { name: 'Customize the sidebar' })
await dialog.getByRole('list', { name: 'Sidebar entries' }).getByText('Lib 1').waitFor()
await page.screenshot({ path: `${out}/sidebar-dialog-${name}.png` })
if (page.url() !== here) throw new Error(`the dialog left the page for ${page.url()}`)
await dialog.getByRole('button', { name: 'Done' }).click()
await dialog.waitFor({ state: 'hidden' })
// With the keys, as with a remote: Enter opens it, Escape closes it, and the focus is back on the icon.
await customize.focus()
await page.keyboard.press('Enter')
await dialog.waitFor()
await page.keyboard.press('Escape')
await dialog.waitFor({ state: 'hidden' })
await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Customize the sidebar', null, { timeout: 2000 }).catch(async () => {
  throw new Error(`closing the dialog gave the focus to ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))}, not its icon`)
})

step('Up from the libraries reaches the icon row, not the logo')
await nav.locator('a[href^="/libraries/"]').first().focus()
// Already moving with the keys (Tab and back): a first arrow after the mouse starts on the page's content instead.
await page.keyboard.press('Tab')
await page.keyboard.press('Shift+Tab')
await page.keyboard.press('ArrowUp')
await page.keyboard.press('ArrowUp')
const landed = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
if (landed !== 'Search or jump to') throw new Error(`Up from Home reached ${landed}, not Search`)

step('a page opened with the keys starts on its first item')
await nav.getByRole('link', { name: /All playlists/ }).focus()
await page.keyboard.press('Enter')
await page.waitForURL(`${base}/playlists`)
await pageShown(page)
await page.waitForFunction(() => document.activeElement?.matches('main a[data-media][href^="/playlists/"]'))

step('the person menu, with the keys')
await nav.getByRole('button', { name: /profile, settings and servers/ }).focus()
await page.keyboard.press('Enter')
await page.getByRole('menuitem', { name: 'Settings', exact: true }).waitFor()
// Customize the sidebar opens its dialog over the page, wherever it's asked from.
const before = page.url()
await page.getByRole('menuitem', { name: 'Customize the sidebar' }).click()
await dialog.waitFor()
if (page.url() !== before) throw new Error(`the person menu left the page for ${page.url()}`)

step('hide a library, move another to the top, in the dialog')
await dialog.getByRole('switch', { name: 'Show Lib 2' }).click()
for (let i = 0; i < 8; i++) await dialog.getByRole('button', { name: 'Move Lib 8 up' }).click({ trial: false }).catch(() => {})
await page.waitForTimeout(800)
await page.screenshot({ path: `${out}/sidebar-settings-${name}.png` })
await page.keyboard.press('Escape')
await dialog.waitFor({ state: 'hidden' })
// Read once it's closed: the open dialog hides the page from assistive tech.
let shown = await libraries(page)
if (shown.includes('Lib 2') || !shown[0]?.startsWith('Lib 8')) throw new Error(`sidebar: ${shown.join(', ')}`)

step('Settings → Appearance: the Sidebar card opens the same dialog')
await page.goto(`${base}/settings/appearance`)
await page.getByRole('button', { name: /^Sidebar/ }).click()
await dialog.getByRole('switch', { name: 'Show Lib 2' }).waitFor()
await page.keyboard.press('Escape')
await dialog.waitFor({ state: 'hidden' })

step('folding Playlists is kept')
await page.getByRole('group', { name: 'Playlists' }).getByRole('button', { name: 'Playlists' }).click()
await page.waitForTimeout(800)

step('the same on another device, after a reload')
const other = await open()
await other.waitForTimeout(800)
shown = await libraries(other)
if (shown.includes('Lib 2') || !shown[0]?.startsWith('Lib 8')) throw new Error(`other device: ${shown.join(', ')}`)
if ((await other.getByRole('group', { name: 'Playlists' }).getByRole('button', { name: 'Playlists' }).getAttribute('aria-expanded')) !== 'false') throw new Error('Playlists not folded elsewhere')

if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log(`✓ [${name}] sidebar`)
await browser.close()
