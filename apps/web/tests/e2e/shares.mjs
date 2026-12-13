// Network shares: an admin adds an SMB share in the server settings, tests it, makes a Music
// library from a folder on it, and a track found there plays.
// Usage: BASE_URL=http://localhost:18802 SMB_URL=smb://127.0.0.1:<port>/media SMB_USER=… SMB_PASSWORD=… \
//   BROWSERS=chrome OUT_DIR=… node tests/e2e/shares.mjs
// The share holds Music/<Artist>/<Album>/<track> audio files; the server has an `alex` owner account.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const share = process.env.SMB_URL
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
if (!share) throw new Error('SMB_URL is required')
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  // Leftovers of an interrupted run: its library, then its share.
  for (const l of await (await page.request.get(`${base}/api/v1/libraries`)).json())
    if (l.name === `Share music ${name}`) await page.request.delete(`${base}/api/v1/libraries/${l.id}`)
  for (const s of await (await page.request.get(`${base}/api/v1/network-shares`)).json())
    if (s.url === share) await page.request.delete(`${base}/api/v1/network-shares/${s.id}`)

  step('Network shares in the server settings')
  await page.getByRole('group', { name: 'Servers you manage' }).getByRole('link').first().click()
  await page.getByRole('navigation', { name: 'Server sections' }).getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('navigation', { name: 'Settings groups' }).getByRole('link', { name: 'Server' }).click()
  await page.getByRole('navigation', { name: 'Server settings' }).getByRole('link', { name: 'Network shares' }).click()
  await page.getByRole('heading', { name: 'Network shares' }).waitFor()
  const key = decodeURIComponent(new URL(page.url()).pathname.split('/')[2])
  await page.getByRole('button', { name: 'Add a network share' }).click()
  await page.getByLabel('Address').fill(share)
  await page.getByLabel('Username').fill(process.env.SMB_USER ?? '')
  await page.getByLabel('Password').fill('wrong password')
  await page.getByRole('button', { name: 'Test connection' }).click()
  await page.getByText(/Can’t connect: the sign-in failed/).waitFor({ timeout: 20000 })
  await page.getByLabel('Password').fill(process.env.SMB_PASSWORD ?? '')
  await page.getByRole('button', { name: 'Test connection' }).click()
  await page.getByText(/^Connected\./).waitFor({ timeout: 20000 })
  await page.screenshot({ path: `${out}/shares-${name}-test.png` })
  await page.getByRole('button', { name: 'Add share' }).click()
  const added = page.getByRole('listitem').filter({ hasText: share })
  await added.waitFor({ timeout: 20000 })
  await page.screenshot({ path: `${out}/shares-${name}-list.png` })

  step('a Music library from a folder on the share')
  await page.getByRole('navigation', { name: 'Server sections' }).getByRole('link', { name: 'Libraries' }).click()
  await page.getByRole('heading', { name: 'Libraries' }).first().waitFor()
  await page.getByRole('button', { name: /Add (your first )?library/ }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  await dialog.getByRole('button', { name: /^Music/ }).first().click()
  await dialog.getByLabel('Name').fill(`Share music ${name}`)
  await dialog.getByRole('combobox', { name: 'Where' }).click()
  await page.getByRole('option', { name: /network share/ }).click()
  await dialog.locator('[data-folder-path^="smb://"]').waitFor({ timeout: 20000 })
  await dialog.getByRole('button', { name: 'Choose Music', exact: true }).click()
  await page.screenshot({ path: `${out}/shares-${name}-dialog.png` })
  await dialog.getByRole('button', { name: 'Add library' }).click()
  await dialog.waitFor({ state: 'detached' })

  step('its album is found, and a track plays from the share')
  const libraries = await (await page.request.get(`${base}/api/v1/libraries`)).json()
  const created = libraries.filter((l) => l.name === `Share music ${name}`).at(-1)
  if (!created) throw new Error('the library wasn’t created')
  let first
  for (let i = 0; i < 60 && !first; i++) {
    const found = await (await page.request.get(`${base}/api/v1/libraries/${created.id}/items?limit=5`)).json()
    first = found.items?.[0]
    if (!first) await page.waitForTimeout(500)
  }
  if (!first) throw new Error('no title found in the share library')
  await page.goto(`${base}/libraries/${encodeURIComponent(key)}/${created.id}`)
  await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
  await page.waitForURL(/\/title\//)
  await shown(page)
  // An artist: open its album.
  await page.waitForLoadState('networkidle')
  if (!(await page.locator('button[aria-pressed]').count())) await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
  const row = page.getByRole('list').last().locator('button[aria-pressed]').first()
  await row.waitFor({ timeout: 20000 })
  await row.click()
  const advanced = await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.3, null, { timeout: 30000 }).then(
    () => true,
    () => false,
  )
  await page.screenshot({ path: `${out}/shares-${name}-playing.png` })
  if (!advanced) throw new Error('the track from the share did not play')

  step('clean up: the library, then the share')
  await page.request.delete(`${base}/api/v1/libraries/${created.id}`)
  const shares = await (await page.request.get(`${base}/api/v1/network-shares`)).json()
  for (const s of shares.filter((s) => s.url === share)) {
    const removed = await page.request.delete(`${base}/api/v1/network-shares/${s.id}`)
    if (removed.status() !== 204) throw new Error(`share not removed: ${removed.status()}`)
  }

  if (errors.length) throw new Error(errors.join('\n'))
  await browser.close()
  console.log(`✓ [${name}] shares`)
}

for (const name of browsers) await run(name)
