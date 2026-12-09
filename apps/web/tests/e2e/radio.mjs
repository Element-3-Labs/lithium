// Web radio: the owner adds a Radio library, finds a station in the station directory and adds it,
// adds another by its address, plays one (live, in the bar: no time, no scrubber) and moves to the
// next, edits and removes one; a user with the library listens but can't add or change stations.
// Usage: BASE_URL=http://localhost:18802 E2E_RADIO_URL=<fake directory and station> BROWSER=chrome OUT_DIR=… node tests/e2e/radio.mjs
// The server has an `alex` / "a long password" owner and reads the fake directory (LITHIUM_RADIO_BROWSER_URL).
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const radio = process.env.E2E_RADIO_URL
if (!radio) throw new Error('E2E_RADIO_URL: the fake station directory (the runner starts one)')
const out = process.env.OUT_DIR ?? '.impeccable/review'
const name = process.env.BROWSER ?? 'chrome'
const step = (text) => console.log(`• [${name}] ${text}`)
mkdirSync(out, { recursive: true })

async function as(username, password) {
  const login = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
  if (!login.ok) throw new Error(`login ${username}: ${login.status}`)
  const { token } = await login.json()
  return async (method, path, body) => {
    const r = await fetch(`${base}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
    return r.status === 204 ? null : r.json()
  }
}

const owner = await as('alex', 'a long password')
const robin = await owner('POST', '/users', { username: 'robin', display_name: 'Robin', password: 'a long password', role: 'user' })
const { public_key: key } = await (await fetch(`${base}/api/v1/health`)).json()

const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const errors = []
async function signIn(username) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  return page
}

step('the owner adds a Radio library: no folders to choose')
const page = await signIn('alex')
await page.goto(`${base}/server/${encodeURIComponent(key)}/libraries`)
await page.getByRole('button', { name: 'Add library' }).first().click()
const dialog = page.getByRole('dialog')
await dialog.locator('button[aria-pressed]', { hasText: 'Radio' }).click()
if (await dialog.getByText('Folders', { exact: true }).count()) throw new Error('a radio library asks for folders')
await dialog.getByRole('button', { name: 'Add library' }).click()
await dialog.waitFor({ state: 'hidden' })
const library = (await owner('GET', '/libraries')).find((l) => l.kind === 'radio')
if (!library) throw new Error('no radio library')
await owner('PUT', `/users/${robin.id}/libraries`, { library_ids: [library.id] })

step('it opens empty, with Add stations')
await page.goto(`${base}/libraries/${encodeURIComponent(key)}/${library.id}`)
await page.getByText('No stations yet.', { exact: false }).waitFor()
await page.getByRole('button', { name: 'Add stations' }).click()

step('a station found in the directory is added, and shows as added')
const add = page.getByRole('dialog')
await add.getByPlaceholder('Station name').fill('jazz')
await add.getByRole('button', { name: 'Search', exact: true }).click()
await add.getByRole('button', { name: 'Add E2E Jazz' }).click()
await add.getByRole('button', { name: 'E2E Jazz added' }).waitFor()

step('another, entered by its address')
await add.getByRole('tab', { name: 'Enter it yourself' }).click()
await add.getByLabel('Name').fill('Talk Live')
await add.getByLabel('Stream address').fill(`${radio}/live?talk`)
await add.getByLabel('Genres (optional)').fill('talk, news')
await add.getByRole('button', { name: 'Add station' }).click()
await add.waitFor({ state: 'hidden' })
await page.getByRole('button', { name: 'Play Talk Live' }).waitFor()
await page.screenshot({ path: `${out}/radio-library-${name}.png` })

step('its card on the server’s libraries says it is ready, with no scan and no size')
// In a tab of its own: the library page stays as the steps below expect it.
const cards = await page.context().newPage()
await cards.goto(`${base}/server/${encodeURIComponent(key)}/libraries`)
const card = cards.locator('article').filter({ has: cards.getByRole('heading', { name: library.name }) })
await card.getByText('Ready to listen').waitFor()
if (await card.getByText(/first scan|0 B/).count()) throw new Error('the radio card talks of scans or sizes')
await cards.close()

step('a station plays live in the bar: no time, scrubber, shuffle, repeat or queue, and Next goes to the other station')
await page.getByRole('button', { name: 'Play E2E Jazz' }).click()
const bar = page.getByRole('region', { name: 'Now playing: E2E Jazz (live radio)' })
await bar.waitFor()
await bar.getByText('Live', { exact: true }).waitFor()
await page.waitForFunction(() => [...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 0.5), null, { timeout: 15000 })
if (await bar.getByRole('slider').count()) throw new Error('a live station shows a scrubber')
for (const label of [/shuffle/i, /repeat/i, /queue/i]) if (await bar.getByRole('button', { name: label }).count()) throw new Error(`a live station shows ${label}`)
await page.screenshot({ path: `${out}/radio-playing-${name}.png` })
await bar.getByRole('button', { name: 'Next station' }).click()
await page.getByRole('region', { name: 'Now playing: Talk Live (live radio)' }).waitFor()
await page.getByRole('button', { name: 'Stop and close the player' }).click()

step('a station is edited from its right-click menu (a logo uploaded, square only; its country), then removed with a long press (no ⋯ button)')
if (await page.getByRole('button', { name: /^More for Talk Live/ }).count()) throw new Error('a station still has a ⋯ button')
await page.getByRole('button', { name: 'Play Talk Live' }).click({ button: 'right' })
await page.getByRole('menuitem', { name: 'Edit' }).click()
const edit = page.getByRole('dialog')
await edit.getByLabel('Name').fill('Talk Radio')
await edit.getByLabel('Country (optional)').fill('Switzerland')
// A logo uploaded from the device: square only.
const png = async (width, height) =>
  Buffer.from(
    await page.evaluate(([w, h]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
      const draw = canvas.getContext('2d')
      draw.fillStyle = '#c33'
      draw.fillRect(0, 0, w, h)
      return canvas.toDataURL('image/png').split(',')[1]
    }, [width, height]),
    'base64',
  )
const picker = edit.locator('input[type="file"]')
await picker.setInputFiles({ name: 'wide.png', mimeType: 'image/png', buffer: await png(300, 200) })
await edit.getByRole('alert').filter({ hasText: 'The logo must be square: this one is 300 × 200 pixels' }).waitFor()
await picker.setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await png(300, 300) })
await edit.getByRole('img', { name: 'The logo to upload' }).waitFor()
await edit.getByRole('button', { name: 'Save' }).click()
await edit.waitFor({ state: 'hidden' })
await page.getByRole('button', { name: 'Play Talk Radio' }).getByText(/^Switzerland/).waitFor()
await page.waitForFunction(() => {
  const img = document.querySelector('button[aria-label="Play Talk Radio"] img')
  return img?.complete && img.naturalWidth > 0
}, null, { timeout: 10000 })
// Enter held, as a remote's OK: the menu opens and the station doesn't play.
await page.getByRole('button', { name: 'Play Talk Radio' }).focus()
await page.keyboard.down('Enter')
await page.getByRole('menuitem', { name: 'Remove' }).waitFor()
await page.keyboard.up('Enter')
await page.getByRole('menuitem', { name: 'Remove' }).click()
await page.getByRole('button', { name: 'Play Talk Radio' }).waitFor({ state: 'detached' })

step('a user with the library listens, but adds and changes nothing')
const user = await signIn('robin')
await user.goto(`${base}/libraries/${encodeURIComponent(key)}/${library.id}`)
await user.getByRole('button', { name: 'Play E2E Jazz' }).waitFor()
if (await user.getByRole('button', { name: 'Add stations' }).count()) throw new Error('a user can add stations')
if (await user.getByRole('button', { name: 'More for E2E Jazz' }).count()) throw new Error('a user can edit stations')
await user.getByRole('button', { name: 'Play E2E Jazz' }).click()
await user.getByRole('region', { name: 'Now playing: E2E Jazz (live radio)' }).waitFor()

await browser.close()
if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log(`✓ [${name}] radio`)
