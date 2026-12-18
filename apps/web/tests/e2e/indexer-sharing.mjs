// Sharing per tracker: an indexer follows the Downloads settings until given its own sharing
// (a ready choice, or Custom with both or either limit), whether its finished downloads leave
// the list, and an upload cap. All are kept after a reload, and "Same as Downloads settings" clears them.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/indexer-sharing.mjs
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

const open = async () => {
  await page.goto(`${base}/server/${encodeURIComponent(key)}/settings/indexers`)
  await shown(page)
  await page.getByRole('button', { name: 'Edit Test' }).click()
  return page.getByRole('dialog')
}
// The radios are hidden inside their pill: click the pill, as a person does.
const pick = (dialog, name) => dialog.locator('label').filter({ has: page.getByRole('radio', { name, exact: true }) }).click()
const save = async (dialog) => {
  await dialog.getByRole('button', { name: 'Save and test' }).click()
  await dialog.waitFor({ state: 'hidden' })
}

step('a tracker follows the Downloads settings at first')
let dialog = await open()
check(await dialog.getByRole('radio', { name: 'Same as Downloads settings' }).isChecked(), 'not following the Downloads settings at first')
check((await dialog.getByLabel('Upload limit').inputValue()) === '', 'an upload cap was set already')

step('Custom, either limit, leave the list, an upload cap — with the keyboard where it can')
await pick(dialog, 'Custom')
await dialog.getByLabel('Share ratio').fill('2')
await dialog.getByLabel('Seeding hours').fill('48')
await dialog.getByText('and for').waitFor({ timeout: 3000 }) // both needed is the default
await dialog.getByRole('radio', { name: 'Either is enough' }).focus()
await page.keyboard.press('Space')
await dialog.getByText('or for').waitFor()
await dialog.getByRole('combobox', { name: 'Finished downloads' }).click()
await page.getByRole('option', { name: 'Leave the list' }).click()
await dialog.getByLabel('Upload limit').fill('200')
await page.screenshot({ path: `${out}/indexer-sharing.png` })
await save(dialog)
let indexer = await stored()
check(indexer.seed_ratio === 2 && indexer.seed_minutes === 48 * 60 && indexer.seed_both === false, `custom sharing not saved: ${JSON.stringify(indexer)}`)
check(indexer.remove_when_done === true && indexer.upload_limit === 200, `leave the list or the cap not saved: ${JSON.stringify(indexer)}`)

step('kept after a reload')
dialog = await open()
check(await dialog.getByRole('radio', { name: 'Custom' }).isChecked(), 'Custom not kept')
check((await dialog.getByLabel('Share ratio').inputValue()) === '2' && (await dialog.getByLabel('Seeding hours').inputValue()) === '48', 'custom limits not kept')
check(await dialog.getByRole('radio', { name: 'Either is enough' }).isChecked(), 'either not kept')
const finished = (await dialog.getByRole('combobox', { name: 'Finished downloads' }).textContent()) ?? ''
check(finished.includes('Leave the list'), `leave the list not kept: "${finished}"`)
check((await dialog.getByLabel('Upload limit').inputValue()) === '200', 'the cap not kept')

step('a ready choice: For a day')
await pick(dialog, 'For a day')
check(!(await dialog.getByLabel('Share ratio').isVisible()), 'custom fields shown for a ready choice')
await save(dialog)
indexer = await stored()
check(indexer.seed_ratio === 0 && indexer.seed_minutes === 1440, `For a day not saved: ${JSON.stringify(indexer)}`)
dialog = await open()
check(await dialog.getByRole('radio', { name: 'For a day' }).isChecked(), 'For a day not shown again')

step('back to the Downloads settings; no cap')
await pick(dialog, 'Same as Downloads settings')
await dialog.getByRole('combobox', { name: 'Finished downloads' }).click()
await page.getByRole('option', { name: 'Same as Downloads settings' }).click()
await dialog.getByLabel('Upload limit').fill('')
await save(dialog)
indexer = await stored()
check(indexer.seed_ratio == null && indexer.seed_minutes == null && indexer.remove_when_done == null && indexer.upload_limit == null, `not cleared: ${JSON.stringify(indexer)}`)

check(!errors.length, `page errors: ${errors.join('; ')}`)
await browser.close()
console.log('indexer-sharing: all passed')
