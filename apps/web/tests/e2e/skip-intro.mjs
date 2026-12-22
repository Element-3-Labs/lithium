// Skip intro and Skip credits: two episodes of a show share an intro and credits (made by the
// runner); the server finds them by sound, then the player offers "Skip intro" inside the intro,
// which jumps past it, and "Skip credits" in the last episode's credits.
// Usage: BASE_URL=http://localhost:18880 SHOW=<the show's library id> OUT_DIR=… node tests/e2e/skip-intro.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'
import { resumeAt as keepAt } from './lib/resume.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const library = process.env.SHOW
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

const login = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password' }) })
const { token } = await login.json()
const get = async (path) => (await fetch(`${base}/api/v1${path}`, { headers: { authorization: `Bearer ${token}` } })).json()
const show = (await get(`/libraries/${library}/items`)).items[0]
const season = (await get(`/items/${show.id}/children`))[0]
const [first, last] = await get(`/items/${season.id}/children`)

step('the server finds the intro and the credits')
const capabilities = { containers: ['mp4'], video_codecs: ['h264'], audio_codecs: ['aac'], hls: true, max_height: 1080, max_audio_channels: 2 }
const until = Date.now() + 120_000
for (;;) {
  const file = (await get(`/items/${first.id}`)).files[0].id
  const session = await (await fetch(`${base}/api/v1/files/${file}/playback`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ capabilities }) })).json()
  if (session.markers?.intro) break
  if (Date.now() > until) throw new Error(`no markers: ${JSON.stringify(session.markers)}`)
  await new Promise((r) => setTimeout(r, 2000))
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  /** The controls faded out (they stay in the page, transparent). */
  const controlsHidden = () => page.locator('[data-controls]').first().evaluate((el) => el.classList.contains('opacity-0'))
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = encodeURIComponent((await (await fetch(`${base}/api/v1/health`)).json()).public_key)
  const time = () => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0)
  const resumeAt = async (episode, position) => {
    // Written directly: 22 s of a 140 s episode is under the 2 minutes a title needs to resume.
    keepAt(episode.id, position, 140)
    await page.goto(`${base}/title/s-${key}-${episode.id}`)
    await shown(page)
    await page.getByRole('main').getByRole('button', { name: /^Resume from/ }).first().click()
    await page.waitForFunction((at) => (document.querySelector('video')?.currentTime ?? 0) >= at, position, { timeout: 30_000 })
  }

  step('inside the intro, "Skip intro" jumps past it, and the controls stay out of the picture')
  await resumeAt(first, 22)
  const skip = page.getByRole('button', { name: 'Skip intro' })
  await skip.waitFor({ timeout: 15_000 })
  await page.screenshot({ path: `${out}/skip-intro.png` })
  await skip.click()
  await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) >= 44, null, { timeout: 15_000 })
  if ((await time()) > 60) throw new Error(`skipped too far: ${await time()}`)
  await skip.waitFor({ state: 'detached' })
  if (!(await controlsHidden())) throw new Error('Skip intro brought up the controls')
  await page.waitForTimeout(1_500)
  if (!(await controlsHidden())) throw new Error('the controls came up after Skip intro')

  step('in the last episode’s credits, "Skip credits"')
  await page.keyboard.press('Escape')
  await resumeAt(last, 122)
  const credits = page.getByRole('button', { name: 'Skip credits' })
  await credits.waitFor({ timeout: 15_000 })

  step('OK on "Skip credits" (keys), after the last episode, closes the player')
  await credits.focus()
  await page.keyboard.press('Enter')
  await page.locator('[data-controls]').first().waitFor({ state: 'detached', timeout: 15_000 })

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  step('done')
} finally {
  await browser.close()
}
