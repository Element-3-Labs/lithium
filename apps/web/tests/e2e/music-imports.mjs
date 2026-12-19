// Music imports: an admin adds Jellyfin (address and API key), sees its users mapped to Lithium's
// people, imports, and reads the counts and the track Lithium lacks; importing again adds nothing.
// Override: a favorite removed in Lithium comes back once the admin confirms with Jellyfin's name.
// Then Navidrome: the address, a person's own sign-in there (a wrong password is refused), Import.
// Usage: BASE_URL=http://localhost:18802 JELLYFIN_URL=… NAVIDROME_URL=… BROWSERS=chrome OUT_DIR=… node tests/e2e/music-imports.mjs
// The server is the golden fixture (owner `alex`, Daft Punk's Discovery); the stand-in Jellyfin and
// Navidrome are started by run.mjs.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { PASSWORD } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const jellyfinUrl = process.env.JELLYFIN_URL
const navidromeUrl = process.env.NAVIDROME_URL
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
if (!jellyfinUrl || !navidromeUrl) throw new Error('JELLYFIN_URL and NAVIDROME_URL are needed (run.mjs starts them)')
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  const alex = await page.evaluate(async () => (await (await fetch('/api/v1/users')).json()).find((u) => u.username === 'alex').display_name)
  const playlists = () => page.evaluate(async () => (await (await fetch('/api/v1/playlists')).json()).map((p) => p.name))

  step('Jellyfin: the address and an API key')
  await page.goto(`${base}/server/${encodeURIComponent(key)}/settings/connections`)
  await page.getByRole('button', { name: /^Jellyfin/ }).click()
  await page.locator('#jellyfin-url').fill(jellyfinUrl)
  await page.locator('#jellyfin-key').fill('jf-e2e-key')
  await page.getByRole('button', { name: 'Connect Jellyfin' }).click()
  await page.getByText('Connected: choose the people, then import.').waitFor()

  step('its users: alex mapped by name, Kim not imported')
  const alexChoice = page.getByRole('combobox', { name: 'Lithium account for alex' })
  await alexChoice.waitFor()
  if (!(await alexChoice.textContent()).includes(alex)) throw new Error(`alex isn't mapped to ${alex}`)
  if (!(await page.getByRole('combobox', { name: 'Lithium account for Kim' }).textContent()).includes('Don’t import')) throw new Error('Kim is mapped')

  step('Test, then Import from the keyboard')
  await page.getByRole('button', { name: 'Test' }).first().click()
  await page.getByText('Connected: Jellyfin 10.10.3 · Stand-in').waitFor()
  const importButton = page.getByRole('button', { name: 'Import', exact: true }).first()
  await importButton.focus()
  await page.keyboard.press('Enter')
  await page.getByText(/Imported .*: 1 favorite · 2 tracks played · 2 playlist items · 1 playlist · 1 rating · 1 not in Lithium/).waitFor()
  await page.getByText('Not in Lithium (1)').click()
  await page.getByText('Nobody · Nowhere').waitFor()
  if (!(await playlists()).includes('Road trip')) throw new Error('the Jellyfin playlist was not copied')
  await page.screenshot({ path: `${out}/music-imports-jellyfin-${name}.png`, fullPage: true })

  step('Import again: nothing twice')
  await importButton.click()
  await page.getByText(/^Imported [^·]*: Nothing new · 1 not in Lithium$/).waitFor()
  if ((await playlists()).filter((p) => p === 'Road trip').length !== 1) throw new Error('the playlist was copied twice')

  step('Override from Jellyfin: a favorite removed in Lithium comes back')
  const favoriteTitles = () =>
    page.evaluate(async () => {
      const favorites = (await (await fetch('/api/v1/playlists')).json()).find((p) => p.kind === 'favorites')
      return (await (await fetch(`/api/v1/playlists/${favorites.id}`)).json()).entries.map((e) => e.title)
    })
  await page.evaluate(async () => {
    const favorites = (await (await fetch('/api/v1/playlists')).json()).find((p) => p.kind === 'favorites')
    const entries = (await (await fetch(`/api/v1/playlists/${favorites.id}`)).json()).entries
    await fetch(`/api/v1/playlists/${favorites.id}/items`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ entry_ids: entries.map((e) => e.entry_id) }) })
  })
  if ((await favoriteTitles()).length) throw new Error('the favorite was not removed')
  await page.getByRole('button', { name: 'Override from Jellyfin…' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Replace Lithium’s data with Jellyfin?' })
  await dialog.getByRole('list', { name: 'What is erased' }).getByText(`${alex}: 2 play states, 1 rating, 1 playlist`).waitFor()
  await dialog.getByText('before-override').waitFor()
  const erase = dialog.getByRole('button', { name: 'Erase and import' })
  if (!(await erase.isDisabled())) throw new Error('Erase and import is enabled before the name is typed')
  if ((await page.evaluate(() => document.activeElement?.id)) !== 'override-confirm') throw new Error('the focus is not on the name to type')
  await page.keyboard.type('Jellyfin')
  if (await erase.isDisabled()) throw new Error('Erase and import stays disabled once the name is typed')
  await page.screenshot({ path: `${out}/music-imports-override-${name}.png` })
  await erase.click()
  await page.getByText(/Imported .*: 4 erased first · 1 favorite · 2 tracks played · 2 playlist items · 1 playlist · 1 rating · 1 not in Lithium/).waitFor()
  if (!(await favoriteTitles()).includes('One More Time')) throw new Error('the favorite did not come back')
  if ((await playlists()).filter((p) => p === 'Road trip').length !== 1) throw new Error('the playlist is not there once')

  step('Navidrome: the address, then alex’s own sign-in there')
  await page.getByRole('button', { name: /^Navidrome/ }).click()
  await page.getByRole('button', { name: 'Connect Navidrome' }).waitFor()
  await page.locator('#navidrome-url').fill(navidromeUrl)
  await page.getByRole('button', { name: 'Connect Navidrome' }).click()
  const account = page.getByRole('form', { name: `Navidrome account of ${alex}` })
  await account.waitFor()
  await account.getByLabel('Navidrome username').fill('alex-nd')
  await account.getByLabel('Password').fill('wrong')
  await account.getByRole('button', { name: 'Save' }).click()
  await account.getByText(/Navidrome refused alex-nd.s username or password/).waitFor()
  await account.getByLabel('Password').fill('nd-secret')
  await account.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('form', { name: `Navidrome account of ${alex}` }).getByText(`Saved: Navidrome password of ${alex}`).waitFor()

  step('Navidrome: Import')
  const navidromeImport = page.getByRole('button', { name: 'Import', exact: true }).nth(1)
  await navidromeImport.click()
  await page.getByText(/Imported .*: 1 favorite · 1 track played · 2 playlist items · 1 playlist · 1 not in Lithium/).waitFor()
  if (!(await playlists()).includes('Night drive')) throw new Error('the Navidrome playlist was not copied')
  if ((await page.getByRole('button', { name: /^Navidrome/ }).getAttribute('aria-expanded')) !== 'true') throw new Error('the Navidrome card folded')
  await page.screenshot({ path: `${out}/music-imports-navidrome-${name}.png`, fullPage: true })

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  await browser.close()
}

for (const name of browsers) await run(name)
console.log('music-imports: all passed')
