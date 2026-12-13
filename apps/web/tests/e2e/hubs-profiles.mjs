// Phone hubs (Music: its libraries and playlists; Video: its libraries, Discover and Calendar; You: Settings, servers, feedback, Switch profile; keys land on the first row) and Who's watching? (no one yet, PIN profiles, a wrong PIN, the keypad, Choose someone else, entering with a typed PIN).
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/hubs-profiles.mjs
// The server has Movies (3), TV Shows (3), Music (2 artists) and Clips (1 video), and the `alex` owner ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

/** Adds a profile of Alex's with a PIN through the API (`pin` null: removes it again). */
async function profile(uid, display_name, pin) {
  const login = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password' }) })
  if (!login.ok) throw new Error(`login: ${login.status}`)
  const { token } = await login.json()
  const r = await fetch(`${base}/api/v1/me/profiles/${uid}`, {
    method: pin ? 'PUT' : 'DELETE',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(pin ? { display_name, pin, library_ids: [], password: 'a long password' } : { password: 'a long password' }),
  })
  if (!r.ok) throw new Error(`profile ${display_name}: ${r.status}`)
}
const rita = '00000000-0000-4000-8000-00000000a171'
const sam = '00000000-0000-4000-8000-00000000a5a3'

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const errors = []
  // WebKit reports a cross-site request the page drops (Home's release calendar) as an error.
  page.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))
  const main = page.locator('main')
  const tabs = page.getByRole('navigation', { name: 'Main' }).filter({ hasText: 'You' })
  const libraries = main.getByRole('list', { name: 'Libraries' })
  const hub = async (tab, path) => {
    await tabs.getByRole('link', { name: tab }).click()
    await page.waitForURL(`${base}${path}`)
    await shown(page)
    await main.getByRole('heading', { name: tab, level: 1 }).waitFor()
  }
  const rowNames = async () => (await libraries.getByRole('link').allTextContents()).map((t) => t.trim())

  step('sign in on a phone')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('Music: only the music library, with its count, then the playlists')
  await hub('Music', '/music')
  const music = await rowNames()
  if (music.length !== 1 || !music[0].startsWith('Music') || !music[0].includes('2 artists')) throw new Error(`Music hub libraries: ${music.join(' | ')}`)
  const playlists = main.getByRole('group', { name: 'Playlists' })
  await playlists.getByRole('link', { name: 'New playlist' }).waitFor()
  await page.screenshot({ path: `${out}/hubs-${name}-music.png` })

  step('a Music library row opens the library; All playlists opens the playlists')
  await libraries.getByRole('link').first().click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await page.locator('[data-media]').first().waitFor()
  await page.goBack()
  await page.waitForURL(`${base}/music`)
  await shown(page)
  await playlists.getByRole('link', { name: 'All playlists' }).click()
  await page.waitForURL(`${base}/playlists`)
  await shown(page)

  step('Video: movies, shows and other videos with their counts, no music; Discover and Calendar')
  await hub('Video', '/video')
  const video = (await rowNames()).join(' | ')
  for (const [library, count] of [['Movies', '3 movies'], ['TV Shows', '3 shows'], ['Clips', '1 video']]) {
    if (!new RegExp(`${library}\\s*${count}`).test(video)) throw new Error(`Video hub lacks ${library} (${count}): ${video}`)
  }
  if (/Music/.test(video)) throw new Error('the Video hub lists the music library')
  await page.screenshot({ path: `${out}/hubs-${name}-video.png` })
  const more = main.getByRole('list', { name: 'More' })
  await more.getByRole('link', { name: /^Discover/ }).click()
  await page.waitForURL(`${base}/discover`)
  await shown(page)
  await page.goBack()
  await more.getByRole('link', { name: /^Calendar/ }).click()
  await page.waitForURL(`${base}/calendar`)
  await shown(page)
  await page.goBack()
  await libraries.getByRole('link', { name: /^TV Shows/ }).click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await page.getByRole('link', { name: /Breaking Bad/ }).first().waitFor()

  step('keys land on a hub’s first library')
  await page.keyboard.press('Tab') // keyboard mode
  await tabs.getByRole('link', { name: 'Video' }).focus()
  await page.keyboard.press('Enter')
  await page.waitForURL(`${base}/video`)
  await shown(page)
  await page.waitForFunction(() => document.activeElement && document.activeElement === document.querySelector('main [aria-label="Libraries"] a'), null, { timeout: 5000 })

  step('You: the name, Settings, the managed server, feedback; no Switch profile without PINs')
  await page.mouse.click(5, 5)
  // Its heading is the person's name.
  await tabs.getByRole('link', { name: 'You' }).click()
  await page.waitForURL(`${base}/you`)
  await shown(page)
  await main.getByRole('heading', { name: 'Alex', level: 1 }).waitFor()
  const you = main.getByRole('list', { name: 'You' })
  await you.getByRole('link', { name: 'Settings' }).waitFor()
  if (await main.getByRole('link', { name: 'Switch profile' }).count()) throw new Error('Switch profile shown with nobody to switch to')
  const servers = page.getByRole('region', { name: 'Servers you manage' })
  if ((await servers.getByRole('link').count()) !== 1) throw new Error('the owner’s server is not listed under Servers you manage')
  await page.screenshot({ path: `${out}/hubs-${name}-you.png` })
  await main.getByRole('button', { name: 'Request a feature' }).click()
  const feedback = page.getByRole('dialog', { name: 'Request a feature' })
  await feedback.waitFor()
  await page.keyboard.press('Escape')
  await feedback.waitFor({ state: 'detached' })
  await main.getByRole('button', { name: 'Declare an issue' }).click()
  await page.getByRole('dialog', { name: 'Declare an issue' }).waitFor()
  await page.keyboard.press('Escape')
  await servers.getByRole('link').click()
  await page.waitForURL(/\/server/)
  await shown(page)
  await page.goBack()
  await you.getByRole('link', { name: 'Settings' }).click()
  await page.waitForURL(/\/settings/)
  await shown(page)

  step('Who’s watching? with nobody to switch to says how to add someone, and goes back')
  await page.goto(`${base}/profiles`)
  await page.getByRole('heading', { name: 'Who’s watching?' }).waitFor()
  await page.getByText('No profiles yet.', { exact: false }).waitFor()
  await page.getByRole('link', { name: 'Back to Alex' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('Alex adds Rita and Sam, with PINs: You offers Switch profile, which lists them (not Alex)')
  await profile(rita, 'Rita', '1234')
  await profile(sam, 'Sam', '5678')
  await page.goto(`${base}/you`)
  await main.getByRole('link', { name: 'Switch profile' }).click()
  await page.waitForURL(`${base}/profiles`)
  await shown(page)
  const people = page.locator('li > button > span.text-lg')
  await page.getByRole('button', { name: 'Rita' }).waitFor()
  const names = (await people.allTextContents()).map((t) => t.trim())
  if (names.join() !== 'Rita,Sam') throw new Error(`profiles listed: ${names.join(', ')}`)
  await page.screenshot({ path: `${out}/hubs-${name}-profiles.png` })

  step('a PIN profile asks for its PIN on a keypad: OK waits for 4 digits, Delete takes one back')
  await page.getByRole('button', { name: 'Rita' }).click()
  await page.getByRole('heading', { name: 'Enter Rita’s PIN' }).waitFor()
  if ((await page.evaluate(() => document.activeElement?.getAttribute('data-pin-key'))) !== '1') throw new Error('the keypad’s 1 is not focused')
  const ok = page.getByRole('button', { name: 'OK' })
  for (const key of ['9', '8', '7']) await page.getByRole('button', { name: key, exact: true }).click()
  await page.getByLabel('3 digits entered').waitFor()
  if (!(await ok.isDisabled())) throw new Error('OK is enabled with 3 digits')
  await page.getByRole('button', { name: 'Delete last digit' }).click()
  await page.getByLabel('2 digits entered').waitFor()

  step('a wrong PIN says so and clears the digits')
  for (const key of ['6', '5']) await page.getByRole('button', { name: key, exact: true }).click()
  await ok.click()
  await page.getByText('That PIN isn’t right.').waitFor()
  await page.getByLabel('0 digits entered').waitFor()

  step('Choose someone else goes back to the list')
  await page.getByRole('button', { name: 'Choose someone else' }).click()
  await page.getByRole('heading', { name: 'Who’s watching?' }).waitFor()

  step('Escape on the PIN screen goes back to the list too')
  await page.getByRole('button', { name: 'Rita' }).click()
  await page.getByRole('heading', { name: 'Enter Rita’s PIN' }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('heading', { name: 'Who’s watching?' }).waitFor()
  if (!page.url().endsWith('/profiles')) throw new Error(`Escape left the profiles page: ${page.url()}`)

  step('Rita’s PIN typed on the keyboard and Enter: the app is Rita’s')
  await page.getByRole('button', { name: 'Rita' }).click()
  await page.getByRole('heading', { name: 'Enter Rita’s PIN' }).waitFor()
  await page.keyboard.type('1234')
  await page.getByLabel('4 digits entered').waitFor()
  await page.keyboard.press('Enter')
  await page.waitForURL(`${base}/`)
  await shown(page)
  await page.goto(`${base}/you`)
  await main.getByRole('heading', { name: 'Rita', level: 1 }).waitFor()
  if (await page.getByRole('region', { name: 'Servers you manage' }).count()) throw new Error('Rita sees Servers you manage')

  step('Rita’s Who’s watching? lists Alex and Sam, not herself')
  await main.getByRole('link', { name: 'Switch profile' }).click()
  await page.getByRole('button', { name: 'Sam' }).waitFor()
  const now = (await people.allTextContents()).map((t) => t.trim())
  if (now.join() !== 'Alex,Sam') throw new Error(`Rita’s profiles: ${now.join(', ')}`)
  await page.getByRole('link', { name: 'Back to Rita' }).waitFor()

  // The next browser starts from no profiles again.
  await profile(rita, 'Rita', null)
  await profile(sam, 'Sam', null)
  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] hubs and profiles test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
