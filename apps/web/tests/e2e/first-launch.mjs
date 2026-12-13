// First launch on a blank server: the wizard (account, a library, posters skipped, the family: a kid's
// profile with a PIN, the other apps skipped), then Who's watching? and the checklist on Home.
// Usage: LITHIUM_URL=http://localhost:18814 MEDIA_DIR=/folder/holding/TV\ Shows BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/first-launch.mjs
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.LITHIUM_URL ?? 'http://localhost:18814'
const media = process.env.MEDIA_DIR
if (!media) throw new Error('MEDIA_DIR is required')
const name = process.env.BROWSER ?? 'chrome'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [${name}] ${text}`)
const noise = /access control checks|Load failed|could not be reached/

const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
const errors = []
page.on('pageerror', (e) => noise.test(e.message) || errors.push(e.message))

async function pickFolder(path) {
  const current = page.locator('[data-folder-path]')
  const go = async (click) => {
    const before = await current.getAttribute('data-folder-path')
    await click()
    await page.waitForFunction(([el, prev]) => el.getAttribute('data-folder-path') !== prev, [await current.elementHandle(), before])
  }
  await current.waitFor()
  while (await page.getByRole('button', { name: 'Up one folder' }).count()) await go(() => page.getByRole('button', { name: 'Up one folder' }).click())
  const segments = path.split('/').filter(Boolean)
  for (const segment of segments.slice(0, -1)) await go(() => page.getByRole('button', { name: segment, exact: true }).click())
  await page.getByRole('button', { name: `Choose ${segments.at(-1)}`, exact: true }).click()
}

step('you')
await page.goto(base)
await page.waitForURL('**/setup')
await shown(page)
await page.getByLabel('Your name').fill('Alex')
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Continue' }).click()

step('your media')
await page.getByRole('heading', { name: 'Add your first library' }).waitFor()
await page.getByRole('button', { name: 'TV shows' }).click()
await pickFolder(`${media}/TV Shows`)
await page.getByRole('button', { name: 'Add, then another' }).click()

step('another library can follow; Continue goes on without it')
await page.getByRole('list', { name: 'Libraries added' }).getByText('TV Shows').waitFor()
await page.getByRole('heading', { name: 'Add another library, or continue' }).waitFor()
await page.getByRole('button', { name: 'Continue', exact: true }).click()

step('posters, skipped')
await page.getByRole('heading', { name: 'Posters, info and subtitles' }).waitFor()
await page.getByRole('button', { name: 'Skip for now' }).click()

step('the family: a kid’s profile with a PIN, without typing the password again')
await page.getByRole('heading', { name: 'Who watches here?' }).waitFor()
if (await page.getByLabel('Your password').count()) throw new Error('the password was asked again')
await page.getByLabel('Person 1 name').fill('Kid')
await page.getByLabel('Person 1 PIN').fill('1234')
await page.screenshot({ path: `${out}/first-launch-profiles-${name}.png` })
await page.getByRole('button', { name: 'Add profiles' }).click()

step('other apps (Plex, Sonarr, Radarr, Lidarr), skipped; done')
await page.getByRole('heading', { name: 'Bring what your other apps know' }).waitFor()
await page.getByRole('button', { name: 'Sign in with Plex' }).waitFor()
await page.screenshot({ path: `${out}/first-launch-apps-${name}.png`, fullPage: true })
await page.getByRole('button', { name: 'Skip for now' }).click()
await page.getByRole('heading', { name: 'You’re all set' }).waitFor()
await page.screenshot({ path: `${out}/first-launch-done-${name}.png` })
await page.getByRole('link', { name: 'Start watching' }).click()

step('the checklist on Home: the family ticked, the skipped posters key next')
const checklist = page.getByRole('region', { name: 'Setup' })
await checklist.waitFor()
const ticked = async (label) => (await checklist.locator('li', { hasText: label }).locator('svg').count()) > 0
await checklist.getByRole('link', { name: 'Add a TMDB key for posters' }).waitFor()
if (!(await ticked('Add your family’s profiles'))) throw new Error('the profiles step is not ticked')
if (await ticked('Add your other servers')) throw new Error('other servers ticked with one server')
await page.screenshot({ path: `${out}/first-launch-home-${name}.png` })

step('the equalizer by genre: a step of its own, ticked once it follows the genres')
if (await ticked('Try the equalizer by genre')) throw new Error('the equalizer step is ticked before trying it')
await checklist.getByRole('link', { name: 'Try the equalizer by genre' }).click()
await page.waitForURL(/\/settings\/playback\?equalizer/)
await shown(page)
// The Equalizer opens by itself: its switch shows without a click.
const equalizerOn = page.getByRole('switch', { name: 'Equalizer', exact: true })
await equalizerOn.waitFor()
if (!(await equalizerOn.isChecked())) await equalizerOn.click()
const genres = page.getByRole('switch', { name: 'Use the genre presets' })
if (!(await genres.isChecked())) await genres.click()
await page.waitForTimeout(500)
await page.goto(`${base}/`)
await checklist.waitFor()
for (let i = 0; i < 20 && !(await ticked('Try the equalizer by genre')); i++) await page.waitForTimeout(250)
if (!(await ticked('Try the equalizer by genre'))) throw new Error('the equalizer step is not ticked after turning it on')

step('the kid enters with the PIN')
await page.goto(`${base}/profiles`)
await page.getByRole('button', { name: 'Kid' }).click()
for (const digit of '1234') await page.keyboard.press(digit)
await page.keyboard.press('Enter')
await page.waitForURL(`${base}/`)
await shown(page)
await page.locator('nav a[href^="/libraries/"]').first().waitFor()

if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log(`✓ [${name}] first launch`)
await browser.close()
