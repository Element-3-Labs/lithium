// Delete my account: the owner is told their account goes with the server; someone else deletes theirs with
// their password (a wrong one is refused, changing their mind keeps it), is signed out and can't sign in again.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/delete-account.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const password = 'a long password'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const admin = await session(base)
await admin.post('/users', { username: 'leaving', display_name: 'Lee', password })

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const signedIn = async (username) => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
    await page.goto(`${base}/login`)
    await page.getByLabel('Username').fill(username)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL(`${base}/`)
    await shown(page)
    await page.goto(`${base}/settings/account`)
    await page.getByRole('button', { name: /^Delete account/ }).click()
    return page
  }

  step('the owner is told their account goes with the server')
  const owner = await signedIn('alex')
  await owner.getByText(/your account is part of it/).waitFor()
  if (await owner.getByRole('button', { name: 'Delete my account' }).count()) throw new Error('the owner is offered the deletion')

  step('Lee changes their mind: the account stays')
  const lee = await signedIn('leaving')
  await lee.getByRole('button', { name: 'Delete my account' }).click()
  const dialog = lee.getByRole('alertdialog', { name: /^Delete your account on / })
  await lee.screenshot({ path: `${out}/delete-account.png` })
  await dialog.getByRole('button', { name: 'Keep my account' }).click()
  await dialog.waitFor({ state: 'detached' })

  step('a wrong password is refused')
  await lee.getByRole('button', { name: 'Delete my account' }).click()
  await dialog.getByLabel('Your password').fill('not my password')
  await dialog.getByRole('button', { name: 'Delete my account' }).click()
  await dialog.getByRole('alert').filter({ hasText: 'Your password isn’t right.' }).waitFor()

  step('the right one deletes it: signed out, and no way back in')
  await dialog.getByLabel('Your password').fill(password)
  await dialog.getByRole('button', { name: 'Delete my account' }).click()
  await lee.waitForURL(/\/login/)
  await lee.getByLabel('Username').fill('leaving')
  await lee.getByLabel('Password').fill(password)
  await lee.getByRole('button', { name: 'Sign in' }).click()
  await lee.getByRole('alert').filter({ hasText: 'That username and password don’t match.' }).waitFor()
  if ((await admin.get('/users')).some((u) => u.username === 'leaving')) throw new Error('the account is still on the server')
  step('passed')
} finally {
  await browser.close()
}
