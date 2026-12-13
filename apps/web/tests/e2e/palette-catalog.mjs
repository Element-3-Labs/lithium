// The command catalog in the Actions palette (shared with Raycast): each server's lists entered
// with Enter, live stats, a run going back to its list, a confirmation, Esc going back.
// Usage: BASE_URL=http://localhost:18831 BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/palette-catalog.mjs
// The server has a library named "Movies" and the owner `alex` ("a long password").
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18831'
const name = process.env.BROWSER ?? 'chrome'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [${name}] ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)
const mod = (await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform))) ? 'Meta' : 'Control'
const input = page.getByRole('combobox', { name: 'Actions' })
const option = (label) => page.getByRole('option', { name: label })
const enter = async (text, row) => {
  await input.fill(text)
  await option(row).first().waitFor()
  await input.press('Enter')
}

step("the Actions palette lists the server's jobs")
// Right after signing in the app may still be wiring its shortcuts: press again until the palette opens.
for (let i = 0; i < 5 && !(await input.isVisible()); i++) {
  await page.keyboard.press(`${mod}+Shift+P`)
  await input.waitFor({ timeout: 3_000 }).catch(() => {})
}
await input.waitFor()
for (const label of ['Downloads', 'Requests', 'Jobs', 'Server stats', 'Libraries', 'Wanted']) await option(new RegExp(`^${label}`)).first().waitFor()

step('Server stats: live gauges, Esc goes back with the text typed')
await enter('stats', /^Server stats/)
await option(/^CPU/).waitFor()
await page.screenshot({ path: `${out}/palette-catalog-stats-${name}.png` })
await page.waitForTimeout(3500)
await option(/^Memory/).waitFor()
await page.keyboard.press('Escape')
if ((await input.inputValue()) !== 'stats') fail('the text typed before entering is gone')

step('Libraries › Movies › Scan: it runs, then back to the libraries')
await enter('libraries', /^Libraries/)
await enter('movies', /^Movies/)
await enter('scan', 'Scan for new files')
await page.getByText('Scanning Movies').waitFor()
await page.getByRole('button', { name: 'Back from Libraries' }).waitFor()
await option(/^Movies/).waitFor()

step('Replace all info asks first: Enter again to confirm')
await enter('movies', /^Movies/)
await enter('replace', 'Replace all info')
await page.getByText('Enter to confirm').waitFor()
await page.screenshot({ path: `${out}/palette-catalog-confirm-${name}.png` })
await input.press('Enter')
await page.getByText('Refreshing Movies').waitFor()

step('← at the start of the text leaves a list; Esc twice closes')
await input.fill('')
await input.press('ArrowLeft')
await option(/^Libraries/).first().waitFor()
if ((await input.inputValue()) !== 'libraries') fail('leaving the list lost the text typed before')
await page.keyboard.press('Escape')
await input.waitFor({ state: 'hidden' })

step('Find offers Continue watching')
await page.keyboard.press(`${mod}+P`)
const find = page.getByRole('combobox', { name: 'Search or jump to' })
await find.waitFor()
await option('Continue watching').waitFor()

if (errors.length) fail(`page errors: ${errors.join('\n')}`)
await browser.close()
step('done')
