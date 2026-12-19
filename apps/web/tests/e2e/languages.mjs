// Languages on a blank server: the wizard asks the owner's spoken and content languages (saved on the profile,
// the content one as the server's metadata language); a voice command is heard in the spoken language, and its
// reply shows on screen, never said aloud; Settings → Languages changes it. Speech recognition and text-to-speech are faked.
// Usage: LITHIUM_URL=http://localhost:18895 BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/languages.mjs
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.LITHIUM_URL ?? 'http://localhost:18895'
const name = process.env.BROWSER ?? 'chrome'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [${name}] ${text}`)
const fail = (text) => {
  throw new Error(text)
}

const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US' })).newPage()
  page.on('pageerror', (e) => console.error(e.message))
  await page.addInitScript(() => {
    window.__heardIn = []
    window.__spoken = []
    class FakeRecognition {
      start() {
        window.__heardIn.push(this.lang)
        setTimeout(() => this.onresult?.({ results: [[{ transcript: window.__words ?? 'next' }]] }), 50)
      }
      stop() {
        setTimeout(() => this.onend?.(), 10)
      }
      abort() {
        this.onend?.()
      }
    }
    window.SpeechRecognition = FakeRecognition
    window.webkitSpeechRecognition = FakeRecognition
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => [], cancel() {}, speak: (u) => window.__spoken.push({ text: u.text, lang: u.lang }) } })
    if (!window.SpeechSynthesisUtterance) window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
  })

  const choose = async (label, option) => {
    await page.getByLabel(label, { exact: true }).click()
    await page.getByRole('option', typeof option === 'string' ? { name: option, exact: true } : { name: option }).click()
  }
  /** Says `words` (by default "next", with nothing playing: it can't act): the reply shows, nothing is said. */
  async function command(expectText, words = 'next') {
    await page.locator('body').click({ position: { x: 600, y: 10 } })
    await page.evaluate((w) => ((window.__spoken = []), (window.__words = w)), words)
    await page.keyboard.down('Alt')
    await page.keyboard.down('Space')
    await page.waitForTimeout(300)
    await page.keyboard.up('Space')
    await page.keyboard.up('Alt')
    await page.getByText(expectText, { exact: true }).first().waitFor({ timeout: 5000 }).catch(() => fail(`“${expectText}” didn’t show`))
    await page.waitForTimeout(500)
    if ((await page.evaluate(() => window.__spoken.length)) !== 0) fail(`it spoke: ${JSON.stringify(await page.evaluate(() => window.__spoken))}`)
  }

  step('the wizard asks both languages, preset to the device’s')
  await page.goto(base)
  await page.waitForURL('**/setup')
  await shown(page)
  await page.getByLabel('Your name').fill('Alex')
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  const preset = await page.getByLabel('Language you speak', { exact: true }).textContent()
  if (!/English \((United States|US)\)/.test(preset ?? '')) fail(`preset spoken language: ${preset}`)
  await choose('Language you speak', 'Français (France)')
  await choose('Language of descriptions', 'Deutsch (Deutschland)')
  await page.screenshot({ path: `${out}/languages-wizard-${name}.png` })
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { name: 'Add your first library' }).waitFor()

  step('saved on the profile, and as the server’s metadata language')
  const { token } = await (await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password', device_name: 'e2e' }) })).json()
  const get = async (path) => (await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } })).json()
  const me = await get('/api/v1/me')
  if (me.spoken_language !== 'fr-FR' || me.content_language !== 'de-DE') fail(`profile: ${me.spoken_language} / ${me.content_language}`)
  const metadata = await get('/api/v1/settings/metadata')
  if (metadata.language !== 'de-DE') fail(`metadata language: ${metadata.language}`)

  step('a voice command is heard in French, and its reply shows without a word said')
  await page.goto(base)
  await page.waitForURL(`${base}/`)
  await shown(page)
  await command('Nothing after this one', 'suivant')
  if ((await page.evaluate(() => window.__heardIn.at(-1))) !== 'fr-FR') fail('not recognized in French')

  step('Settings → Languages: back to English')
  await page.goto(`${base}/settings/languages`)
  await choose('Language you speak', /^English \((United States|US)\)$/)
  await page.getByRole('button', { name: 'Save languages' }).click()
  await page.waitForFunction(async () => true)
  await page.getByRole('button', { name: 'Saved', exact: true }).waitFor({ timeout: 5000 }).catch(() => fail('the new language was not saved'))
  await page.screenshot({ path: `${out}/languages-settings-${name}.png` })
  await command('Nothing after this one')

  step('a command that did what was asked shows it, without saying it aloud')
  await page.locator('body').click({ position: { x: 600, y: 10 } })
  await page.evaluate(() => ((window.__spoken = []), (window.__words = 'pause')))
  await page.keyboard.down('Alt')
  await page.keyboard.down('Space')
  await page.waitForTimeout(300)
  await page.keyboard.up('Space')
  await page.keyboard.up('Alt')
  await page.getByText('Paused', { exact: true }).first().waitFor({ timeout: 5000 })
  await page.waitForTimeout(500)
  if ((await page.evaluate(() => window.__spoken.length)) !== 0) fail('it said aloud what it did')

  console.log(`✓ [${name}] languages`)
} finally {
  await browser.close()
}
