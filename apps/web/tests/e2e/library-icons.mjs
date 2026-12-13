// Library icons: an admin picks one in the library's dialog (keys alone work); the sidebar shows it;
// Automatic goes back to the kind's icon.
// Usage: BASE_URL=http://localhost:18802 LIBRARY=Movies OUT_DIR=… node tests/e2e/library-icons.mjs
// The server has an `alex` / "a long password" owner and a folder library named LIBRARY.
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const library = process.env.LIBRARY ?? 'Movies'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [chrome] ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)
// The server's pages: its link in the sidebar.
await page.getByRole('button', { name: /profile, settings and servers/ }).click()
const serverPage = await page.locator('[role=menu] a[href^="/server/"]').first().getAttribute('href')
await page.keyboard.press('Escape')
// The sidebar link's icon, by its lucide class.
const sidebarIcon = () =>
  page.locator('nav a[href^="/libraries/"]', { hasText: library }).first().locator('svg').first().getAttribute('class')
const edit = async () => {
  await page.goto(`${base}${serverPage}/libraries`)
  await page.getByRole('button', { name: `Options for ${library}` }).click()
  await page.getByRole('menuitem', { name: /^Edit/ }).click()
  return page.getByRole('dialog')
}

step('an icon picked with the keys shows in the sidebar')
let dialog = await edit()
const group = dialog.getByRole('radiogroup', { name: 'Icon' })
await group.getByRole('radio', { name: /^Automatic/ }).focus()
// Right moves to the next icon (Film), then to TV, Music, Clapperboard, Popcorn.
for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
await page.keyboard.press('Enter')
if ((await group.getByRole('radio', { name: 'Popcorn' }).getAttribute('aria-checked')) !== 'true') throw new Error('Popcorn was not chosen by keys')
await page.waitForTimeout(300)
await page.screenshot({ path: `${out}/library-icons-dialog.png` })
await dialog.getByRole('button', { name: 'Save' }).click()
await dialog.waitFor({ state: 'detached' })
// The sidebar reloads its libraries after the save: give it a moment.
for (let i = 0; i < 20 && !(await sidebarIcon())?.includes('popcorn'); i++) await page.waitForTimeout(250)
if (!(await sidebarIcon())?.includes('popcorn')) throw new Error(`sidebar icon: ${await sidebarIcon()}`)

step('Automatic goes back to the kind’s icon')
dialog = await edit()
await dialog.getByRole('radio', { name: /^Automatic/ }).click()
await dialog.getByRole('button', { name: 'Save' }).click()
await dialog.waitFor({ state: 'detached' })
await page.waitForTimeout(500)
for (let i = 0; i < 20 && (await sidebarIcon())?.includes('popcorn'); i++) await page.waitForTimeout(250)
if ((await sidebarIcon())?.includes('popcorn')) throw new Error('the chosen icon stayed')

if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log('✓ [chrome] library icons')
await browser.close()
