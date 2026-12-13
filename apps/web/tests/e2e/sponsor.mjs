// Sponsor Lithium from the app: the profile menu and the About page open the dialog (keyboard only), it
// builds GitHub Sponsors' checkout like the website's Donate page, refuses bad amounts, and TVs don't offer it.
// github.com is intercepted: nothing is really opened there.
// Usage: BASE_URL=http://localhost:18891 OUT_DIR=… node tests/e2e/sponsor.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const checkout = 'https://github.com/sponsors/Element-3-Labs/sponsorships'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.route('https://github.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>GitHub Sponsors</title>' }))
  const page = await context.newPage()
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('the profile menu offers Sponsor Lithium; it opens the dialog by keyboard')
  const menu = page.getByRole('button', { name: /profile, settings and servers/ })
  await menu.focus()
  await page.keyboard.press('Enter')
  const item = page.getByRole('menuitem', { name: 'Sponsor Lithium' })
  await item.waitFor()
  // Down from About, like a remote, waiting for each move.
  const focusOn = (name) => page.waitForFunction((n) => document.activeElement?.textContent?.startsWith(n), name)
  await focusOn('About ')
  for (const name of ['Request a feature', 'Declare an issue', 'Sponsor Lithium']) {
    await page.keyboard.press('ArrowDown')
    await focusOn(name)
  }
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Sponsor Lithium' })
  await dialog.waitFor()
  const go = dialog.getByRole('link', { name: 'Continue on GitHub Sponsors' })
  if ((await go.getAttribute('href')) !== `${checkout}?frequency=one-time&amount=25`) throw new Error(`default checkout: ${await go.getAttribute('href')}`)

  step('Monthly and 10: the checkout says so, and that it repeats')
  await dialog.getByText('Monthly', { exact: true }).click()
  await dialog.getByText('10', { exact: true }).click()
  await dialog.getByText('Charged every month', { exact: false }).waitFor()
  if ((await go.getAttribute('href')) !== `${checkout}?frequency=recurring&amount=10`) throw new Error(`monthly checkout: ${await go.getAttribute('href')}`)

  step('another amount: 0 and 2.5 are refused, 12 goes')
  const other = dialog.getByLabel('Other amount, in US dollars')
  await other.fill('0')
  await go.click()
  await dialog.getByRole('alert').filter({ hasText: 'The minimum donation is 1 dollar.' }).waitFor()
  await other.fill('2.5')
  await go.click()
  await dialog.getByRole('alert').filter({ hasText: 'Enter a whole amount in dollars, like 15.' }).waitFor()
  await other.fill('12')
  if (await dialog.getByRole('alert').count()) throw new Error('the error stays after a new amount')
  await page.screenshot({ path: `${out}/sponsor.png` })
  const [tab] = await Promise.all([context.waitForEvent('page'), go.click()])
  await tab.waitForLoadState()
  if (tab.url() !== `${checkout}?frequency=recurring&amount=12`) throw new Error(`opened ${tab.url()}`)
  await tab.close()
  await dialog.waitFor({ state: 'hidden' })
  if (!(await menu.evaluate((el) => el === document.activeElement))) throw new Error('focus did not come back to the profile menu')

  step('the About page has a Sponsor Lithium button')
  await page.goto(`${base}/about`)
  await page.getByRole('button', { name: 'Sponsor Lithium' }).click()
  await dialog.waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  step('in TV mode, nothing offers it')
  await page.goto(`${base}/about?tv=1`)
  await page.getByRole('heading', { name: /^Lithium / }).waitFor()
  if (await page.getByRole('button', { name: 'Sponsor Lithium' }).count()) throw new Error('TV mode offers Sponsor Lithium')
  step('passed')
} finally {
  await browser.close()
}
