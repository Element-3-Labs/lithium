// Language of descriptions, per person: Sam chooses French in Settings → Languages, and Heat's summary
// shows in French for Sam (fetched by the server in the background) while Alex keeps the English one.
// Usage: BASE_URL=http://localhost:18850 MOVIE=<Heat's id> BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/description-language.mjs
// The server has a TMDB key, Heat matched, and the accounts `alex` and `sam` ("a long password") seeing it.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18850'
const movie = process.env.MOVIE ?? '1'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const fail = (text) => {
  throw new Error(text)
}

async function signIn(browser, username) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.on('pageerror', (e) => console.error(`[${username}] ${e.message}`))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const { token } = await (await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: 'a long password', device_name: 'e2e' }) })).json()
  const overview = async () => (await (await fetch(`${base}/api/v1/items/${movie}`, { headers: { authorization: `Bearer ${token}` } })).json()).overview
  return { page, overview }
}
const serverKey = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const titlePage = `${base}/title/s-${encodeURIComponent(serverKey)}-${movie}`
const start = (text) => text.slice(0, 40)

const browser = process.env.BROWSER === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
try {
  const alex = await signIn(browser, 'alex')
  const sam = await signIn(browser, 'sam')
  const english = await alex.overview()
  if (!english) fail('Heat has no summary')

  step('Sam chooses French for descriptions')
  await sam.page.goto(`${base}/settings/languages`)
  await shown(sam.page)
  await sam.page.getByLabel('Language of descriptions', { exact: true }).click()
  await sam.page.getByRole('option', { name: 'Français (France)', exact: true }).click()
  await sam.page.getByRole('button', { name: 'Save languages' }).click()
  await sam.page.getByRole('button', { name: 'Saved', exact: true }).waitFor({ timeout: 5000 }).catch(() => fail('the language was not saved'))

  step('the server fetches the French summary; Sam’s title page shows it')
  let french
  for (let i = 0; i < 60 && !french; i++) {
    const now = await sam.overview()
    if (now && now !== english) french = now
    else await new Promise((r) => setTimeout(r, 500))
  }
  if (!french) fail('no French summary after 30 s')
  await sam.page.goto(titlePage)
  await shown(sam.page)
  await sam.page.getByText(start(french)).first().waitFor({ timeout: 10_000 }).catch(() => fail('the title page shows no French summary'))
  await sam.page.screenshot({ path: `${out}/description-language-sam.png` })

  step('Alex still reads it in English')
  if ((await alex.overview()) !== english) fail('Alex’s summary changed')
  await alex.page.goto(titlePage)
  await shown(alex.page)
  await alex.page.getByText(start(english)).first().waitFor({ timeout: 10_000 }).catch(() => fail('Alex’s title page lost the English summary'))
  step('done')
} finally {
  await browser.close()
}
