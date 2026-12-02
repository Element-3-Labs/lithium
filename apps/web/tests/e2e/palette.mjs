// The command palette: Cmd/Ctrl+P, titles, places, keyboard, Recent, the Search row, TV mode.
// Usage: BASE_URL=http://localhost:18880 TITLE="Test Pattern" BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/palette.mjs
// The server has a movie titled TITLE and the owner `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const title = process.env.TITLE ?? 'Test Pattern'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const engine = process.env.BROWSER === 'webkit' ? 'webkit' : 'chrome'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• [${engine}] ${text}`)

const browser = engine === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  const mod = await page.evaluate(() => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? 'Meta' : 'Control'))
  const palette = page.getByRole('dialog', { name: 'Search or jump to' })
  const input = palette.getByRole('combobox')
  const open = async () => {
    // The layout (and the shortcut) is there once the sidebar's entry is.
    await page.getByRole('button', { name: 'Search or jump to' }).waitFor()
    await page.keyboard.press(`${mod}+p`)
    await input.waitFor()
  }

  step('Cmd/Ctrl+P opens it from a text field; Esc closes it and gives focus back')
  await page.goto(`${base}/search`)
  const field = page.getByRole('searchbox').or(page.getByPlaceholder(/search/i)).first()
  await field.click()
  await open()
  if (!(await input.evaluate((el) => el === document.activeElement))) throw new Error('the input is not focused')
  await page.screenshot({ path: `${out}/palette-${engine}-empty.png` })
  await page.keyboard.press('Escape')
  await palette.waitFor({ state: 'detached' })
  // The dialog gives focus back just after it leaves the page.
  await (await field.elementHandle()).waitForElementState('stable')
  await page.waitForFunction((el) => el === document.activeElement, await field.elementHandle(), { timeout: 2000 }).catch(() => {
    throw new Error('focus did not come back to the field')
  })

  step('a title by name, Enter opens it')
  await page.goto(`${base}/`)
  await open()
  await input.fill(title.slice(0, 4).toLowerCase())
  const titleRow = palette.getByRole('option', { name: new RegExp(title) })
  await titleRow.waitFor()
  await page.screenshot({ path: `${out}/palette-${engine}-titles.png` })
  // The first row is the title (Titles come first).
  if ((await palette.getByRole('option').first().getAttribute('aria-selected')) !== 'true') throw new Error('the first row is not selected')
  await page.keyboard.press('Enter')
  await page.getByRole('heading', { name: title }).waitFor()

  step('Recent lists it, a place opens by a few letters, arrows wrap')
  await open()
  await palette.getByRole('group', { name: 'Recent' }).getByRole('option', { name: new RegExp(title) }).waitFor()
  await input.fill('dl set')
  await palette.getByRole('option', { name: /Download settings/ }).waitFor()
  const rows = await palette.getByRole('option').count()
  await page.keyboard.press('ArrowUp')
  if ((await palette.getByRole('option').nth(rows - 1).getAttribute('aria-selected')) !== 'true') throw new Error('Up from the first row did not wrap to the last')
  await page.keyboard.press('ArrowDown')
  await palette.getByRole('option', { name: /Download settings/ }).click()
  await page.waitForURL(/\/settings\/downloads$/)

  step('the last row opens the Search page with the text')
  await open()
  await input.fill('zzz nothing')
  await palette.getByRole('option', { name: 'Search for “zzz nothing”' }).click()
  await page.waitForURL(/\/search\?q=zzz(\+|%20)nothing/)

  step('no palette in TV mode')
  await page.evaluate(() => document.documentElement.classList.add('tv'))
  await page.keyboard.press(`${mod}+p`)
  await page.waitForTimeout(300)
  if (await palette.count()) throw new Error('the palette opened in TV mode')
  console.log(`palette (${engine}): all passed`)
} finally {
  await browser.close()
}
