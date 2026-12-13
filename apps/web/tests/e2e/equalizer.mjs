// Equalizer: turned on in Settings with a preset, kept in the account (a reload keeps it), a style
// added from the library's genres; music still plays, through the equalizer's filters.
// Usage: BASE_URL=http://localhost:18802 LIBRARY=Music BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/equalizer.mjs
// The server has `alex` / "a long password" and a music library (LIBRARY) whose songs have genre tags.
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const library = process.env.LIBRARY ?? 'Music'
const out = process.env.OUT_DIR ?? '.'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  // Counts the elements routed into Web Audio (what the equalizer does).
  await context.addInitScript(() => {
    window.__routed = 0
    const create = AudioContext.prototype.createMediaElementSource
    AudioContext.prototype.createMediaElementSource = function (element) {
      window.__routed++
      return create.call(this, element)
    }
  })
  const page = await context.newPage()
  const errors = []
  // WebKit reports requests cut off by this test's page loads as errors ("access control checks",
  // "Load failed", then the app's "could not be reached"): network, not the equalizer.
  page.on('pageerror', (e) => !/access control checks|Load failed|could not be reached/.test(e.message) && errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  await page.request.put(`${base}/api/v1/me/equalizer`, { data: { enabled: false, preset: 'flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0 } })

  const openCard = async () => {
    await page.goto(`${base}/settings/playback`)
    await page.getByRole('button', { name: /^Equalizer/ }).click()
  }

  step('on, with Rock for all music: kept after a reload')
  await openCard()
  await page.getByRole('switch', { name: 'Equalizer' }).click()
  await page.getByRole('combobox', { name: 'Preset for all music' }).click()
  await page.getByRole('option', { name: 'Rock', exact: true }).click()
  await page.waitForTimeout(1000)
  await openCard()
  if ((await page.getByRole('switch', { name: 'Equalizer' }).getAttribute('aria-checked')) !== 'true') throw new Error('the equalizer came back off')
  if (!(await page.getByRole('combobox', { name: 'Preset for all music' }).textContent())?.includes('Rock')) throw new Error('the preset wasn’t kept')

  step('a style from the library’s genres, with Bass boost')
  await page.getByRole('button', { name: 'Add a style' }).click()
  const genre = await page.getByRole('combobox', { name: 'Style 1', exact: true }).inputValue()
  if (!genre) throw new Error('no genre offered from the library')
  await page.getByRole('combobox', { name: 'Preset for style 1' }).click()
  await page.getByRole('option', { name: 'Bass boost' }).click()
  await page.waitForTimeout(1000)
  const saved = await (await page.request.get(`${base}/api/v1/me/equalizer`)).json()
  if (saved.styles?.[0]?.genre !== genre || saved.styles[0].preset !== 'bass-boost') throw new Error(`style not saved: ${JSON.stringify(saved.styles)}`)

  step('the genre presets, ticked, are kept')
  await page.getByRole('switch', { name: 'Use the genre presets' }).click()
  await page.waitForTimeout(1000)
  if ((await (await page.request.get(`${base}/api/v1/me/equalizer`)).json()).genre_presets !== true) throw new Error('genre presets not saved')
  await openCard()
  if ((await page.getByRole('switch', { name: 'Use the genre presets' }).getAttribute('aria-checked')) !== 'true') throw new Error('genre presets came back off')
  await page.screenshot({ path: `${out}/equalizer-${name}.png`, fullPage: true })

  step('music plays through the equalizer')
  await page.getByRole('link', { name: library, exact: true }).first().click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
  await page.waitForURL(/\/title\//)
  await shown(page)
  await page.getByRole('button', { name: 'Play', exact: true }).first().click()
  await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 1.5, null, { timeout: 20000 })
  if ((await page.evaluate(() => window.__routed)) < 1) throw new Error('the song didn’t go through the equalizer')

  step('the song’s card: on hover, and on keyboard focus')
  const bar = page.getByRole('region', { name: /Now playing/ })
  const card = bar.getByRole('tooltip')
  await bar.locator('[aria-describedby]').first().hover()
  await card.waitFor({ state: 'visible', timeout: 3000 })
  const text = await card.textContent()
  for (const expected of ['Genres', 'The original file', `Bass boost, from your style “${genre}”`, 'MP3'])
    if (!text.includes(expected)) throw new Error(`the card lacks “${expected}”: ${text}`)
  await page.screenshot({ path: `${out}/song-card-${name}.png` })
  await page.mouse.move(700, 100)
  await card.waitFor({ state: 'hidden', timeout: 3000 })
  // From Play (Previous is off on the first song), back one: the song.
  await bar.getByRole('button', { name: /^(Play|Pause) / }).focus()
  await page.keyboard.press('Shift+Tab')
  await card.waitFor({ state: 'visible', timeout: 3000 })

  step('the bar’s title opens the full player; the album and the artist their pages')
  await bar.locator('button[aria-describedby]').click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  // Under the title: artist · album.
  const links = bar.locator('a:not([aria-hidden])')
  const [artist, album] = [await links.nth(0).getAttribute('href'), await links.nth(1).getAttribute('href')]
  if (!/^\/title\/s-/.test(album ?? '')) throw new Error(`no link to the album: ${album}`)
  if (!artist || artist === album) throw new Error(`the artist doesn’t link to its own page: ${artist}`)
  await links.nth(1).click()
  await page.waitForURL((url) => url.pathname === album)
  await shown(page)
  await links.nth(0).click()
  await page.waitForURL((url) => url.pathname === artist)
  await shown(page)

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  console.log(`✓ [${name}] equalizer`)
  await browser.close()
}

for (const name of browsers) await run(name)
