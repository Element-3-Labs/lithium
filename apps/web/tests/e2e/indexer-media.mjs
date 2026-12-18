// Media types per indexer: "Use for" Movies and Shows is kept after a reload and shown on the
// indexer's row; none checked goes back to everything.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/indexer-media.mjs
// The server has an `alex` / "a long password" owner and an indexer named "Test".
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const check = (ok, message) => {
  if (!ok) throw new Error(message)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const { token } = await (await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password' }) })).json()
const stored = async () => (await (await fetch(`${base}/api/v1/indexers`, { headers: { authorization: `Bearer ${token}` } })).json()).find((i) => i.name === 'Test')

const list = async () => {
  await page.goto(`${base}/server/${encodeURIComponent(key)}/settings/indexers`)
  await shown(page)
}
const open = async () => {
  await list()
  await page.getByRole('button', { name: 'Edit Test' }).click()
  return page.getByRole('dialog')
}
const save = async (dialog) => {
  await dialog.getByRole('button', { name: 'Save and test' }).click()
  await dialog.waitFor({ state: 'hidden' })
}
const useFor = (dialog) => dialog.getByRole('group', { name: /Use for/ })

step('used for everything at first')
let dialog = await open()
for (const type of ['Movies', 'Shows', 'Music']) check(!(await useFor(dialog).getByRole('checkbox', { name: type }).isChecked()), `${type} checked at first`)

step('Movies and Shows, Shows with the keyboard')
await useFor(dialog).getByRole('checkbox', { name: 'Movies' }).click()
await useFor(dialog).getByRole('checkbox', { name: 'Shows' }).focus()
await page.keyboard.press('Space')
await page.screenshot({ path: `${out}/indexer-media.png` })
await save(dialog)
const indexer = await stored()
check(JSON.stringify(indexer.media) === '["movie","show"]', `not saved: ${JSON.stringify(indexer.media)}`)

step('shown on its row and kept after a reload')
await list()
await page.getByText('Used for Movies, Shows').waitFor({ timeout: 5000 })
dialog = await open()
check(await useFor(dialog).getByRole('checkbox', { name: 'Movies' }).isChecked(), 'Movies not kept')
check(await useFor(dialog).getByRole('checkbox', { name: 'Shows' }).isChecked(), 'Shows not kept')
check(!(await useFor(dialog).getByRole('checkbox', { name: 'Music' }).isChecked()), 'Music checked')

step('none checked: everything again')
await useFor(dialog).getByRole('checkbox', { name: 'Movies' }).click()
await useFor(dialog).getByRole('checkbox', { name: 'Shows' }).click()
await save(dialog)
check((await stored()).media.length === 0, 'not cleared')
await list()
check(!(await page.getByText(/^Used for/).count()), 'the row still says what it is used for')

check(!errors.length, `page errors: ${errors.join('; ')}`)
await browser.close()
console.log('indexer-media: all passed')
