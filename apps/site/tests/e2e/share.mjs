// Share Lithium on the website: the header button (desktop), the phone menu and the footer open the dialog;
// it shares the page it's opened on (no query or hash), its links are each network's share page,
// Copy link copies it, Escape closes it and focus returns. The networks are intercepted.
// Usage: pnpm build, then wrangler pages dev dist --port 8788, then BASE_URL=http://127.0.0.1:8788 node tests/e2e/share.mjs
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8788'
const step = (text) => console.log(`• ${text}`)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })
  await context.route(/^https:\/\/(x\.com|www\.facebook\.com|www\.linkedin\.com|www\.reddit\.com|bsky\.app|wa\.me|t\.me)\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Network</title>' }),
  )
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const dialog = page.getByRole('dialog', { name: 'Share Lithium' })

  step('the header’s Share button, on a docs page, shares that page without its query or hash')
  await page.goto(`${base}/docs/?from=test#top`)
  const button = page.locator('header').getByRole('button', { name: 'Share Lithium' })
  await button.click()
  await dialog.waitFor()
  const here = `${base}/docs/`
  if ((await dialog.getByLabel('This page’s address').inputValue()) !== here) throw new Error('the field doesn’t hold this page')
  const names = await dialog.getByRole('list', { name: 'Share on' }).getByRole('link').allInnerTexts()
  if (names.join() !== 'X,Facebook,LinkedIn,Reddit,Bluesky,WhatsApp,Telegram,Email') throw new Error(`networks: ${names}`)
  const x = new URL(await dialog.getByRole('link', { name: 'X', exact: true }).getAttribute('href'))
  if (x.searchParams.get('url') !== here || !x.searchParams.get('text')?.endsWith('· Lithium')) throw new Error(`X link: ${x}`)
  const [tab] = await Promise.all([context.waitForEvent('page'), dialog.getByRole('link', { name: 'Telegram' }).click()])
  await tab.waitForLoadState()
  if (!tab.url().startsWith('https://t.me/share/url?url=')) throw new Error(`opened ${tab.url()}`)
  await tab.close()

  step('Copy link copies it; Escape closes and focus returns to the button')
  await dialog.getByRole('button', { name: 'Copy link' }).click()
  await dialog.getByRole('button', { name: 'Copied' }).waitFor()
  if ((await page.evaluate(() => navigator.clipboard.readText())) !== here) throw new Error('wrong copy')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  if (!(await button.evaluate((el) => el === document.activeElement))) throw new Error('focus did not come back')

  step('the home page shares lithium’s pitch; the footer link opens it too')
  await page.goto(`${base}/`)
  await page.locator('footer').getByRole('button', { name: 'Share Lithium' }).click()
  await dialog.waitFor()
  const wa = decodeURIComponent(await dialog.getByRole('link', { name: 'WhatsApp' }).getAttribute('href'))
  if (!wa.includes('a free media platform you run yourself') || !wa.endsWith(`${base}/`)) throw new Error(`WhatsApp link: ${wa}`)
  await page.keyboard.press('Escape')

  step('on a phone, the menu offers it')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${base}/download/`)
  // On a phone the cookie banner covers the menu's foot until the visitor answers it.
  const banner = page.getByRole('region', { name: 'Cookie choice' })
  if (await banner.isVisible()) await banner.getByRole('button', { name: 'Decline' }).click()
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.locator('#mobile-nav').getByRole('button', { name: 'Share Lithium' }).click()
  await dialog.waitFor()
  if ((await dialog.getByLabel('This page’s address').inputValue()) !== `${base}/download/`) throw new Error('phone: wrong page')
  if (errors.length) throw new Error(errors.join('; '))
  step('passed')
} finally {
  await browser.close()
}
