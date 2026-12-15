// Watch together: Alex starts a group on a film from its "⋯" and gets a code; Sam types it in
// "Join a group" (from the keyboard) and the film plays for them too; Alex pauses and Sam's player
// pauses; Alex invites Rita, whose open app asks her to join; Sam leaves and Alex sees it.
// Usage: BASE_URL=http://localhost:18880 ITEM=<a film's id> OUT_DIR=… node tests/e2e/together.mjs
// Accounts: alex (owner), sam and rita ("a long password"); Sam and Rita see every library.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const item = process.env.ITEM
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const errors = []
async function signIn(username, query = '') {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(`${username}: ${e.message}`))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  if (query) await page.goto(`${base}/${query}`)
  await shown(page)
  return page
}
const videoPaused = (page) => page.evaluate(() => document.querySelector('video')?.paused ?? null)

try {
  const key = encodeURIComponent((await (await fetch(`${base}/api/v1/health`)).json()).public_key)
  const alex = await signIn('alex')
  const sam = await signIn('sam')
  const rita = await signIn('rita')

  step('Alex: "⋯" → Watch together on a film; a code comes, the film plays')
  await alex.goto(`${base}/title/s-${key}-${item}`)
  await shown(alex)
  await alex.getByRole('button', { name: 'More actions' }).click()
  await alex.getByRole('menuitem', { name: 'Watch together' }).click()
  const toast = alex.getByText(/^Watching together: code [A-Z0-9]{6}$/)
  await toast.waitFor()
  const code = (await toast.textContent()).slice(-6)
  await alex.locator('video').waitFor()
  await alex.getByRole('button', { name: 'Watching together with you' }).waitFor()

  step('Sam (keyboard): the palette opens "Join a group", types the code, joins')
  const mod = await sam.evaluate(() => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? 'Meta' : 'Control'))
  await sam.getByRole('button', { name: 'Search or jump to' }).waitFor()
  await sam.keyboard.press(`${mod}+Shift+p`)
  await sam.getByRole('combobox', { name: 'Actions' }).waitFor()
  await sam.keyboard.type('Join a group')
  await sam.getByRole('option', { name: /Join a group watching together/ }).waitFor()
  await sam.keyboard.press('Enter')
  const field = sam.getByLabel('Code')
  await field.waitFor()
  if (!(await field.evaluate((el) => el === document.activeElement))) throw new Error('the code field has no focus')
  await sam.keyboard.type(code.toLowerCase())
  await sam.keyboard.press('Enter')
  await sam.waitForURL(new RegExp(`/title/s-.*-${item}$`))
  await sam.locator('video').waitFor()
  await alex.getByRole('button', { name: 'Watching together with Sam and you' }).waitFor({ timeout: 15_000 })

  step('both play; Alex pauses, Sam’s player pauses')
  await sam.waitForFunction(() => document.querySelector('video')?.paused === false, null, { timeout: 20_000 })
  await alex.locator('video').click()
  await alex.waitForFunction(() => document.querySelector('video')?.paused === true)
  await sam.waitForFunction(() => document.querySelector('video')?.paused === true, null, { timeout: 10_000 })

  step('Alex plays again, from the keyboard on the video; Sam follows')
  await alex.locator('video').click()
  await sam.waitForFunction(() => document.querySelector('video')?.paused === false, null, { timeout: 10_000 })
  const apart = Math.abs((await alex.evaluate(() => document.querySelector('video').currentTime)) - (await sam.evaluate(() => document.querySelector('video').currentTime)))
  if (apart > 3) throw new Error(`the two players are ${apart.toFixed(1)} s apart`)

  step('Alex invites Rita: her open app asks her to join')
  // From the keyboard: the group's button among the player's controls.
  await alex.mouse.move(700, 450)
  await alex.getByRole('button', { name: 'Watching together with Sam and you' }).focus()
  await alex.keyboard.press('Enter')
  await alex.getByText(code, { exact: true }).waitFor()
  await alex.getByRole('menuitem', { name: 'Invite' }).press('ArrowRight')
  await alex.getByRole('menuitem', { name: 'Rita' }).waitFor()
  await alex.keyboard.press('Enter')
  await alex.getByText('Rita is invited.').waitFor()
  await rita.getByText('Alex invites you to watch Night Sky together').waitFor()
  await rita.getByRole('button', { name: 'Join' }).waitFor()
  await alex.screenshot({ path: `${out}/together.png` })

  step('Sam leaves the group: Alex sees it')
  await sam.mouse.move(700, 450)
  await sam.getByRole('button', { name: 'Watching together with Alex and you' }).focus()
  await sam.keyboard.press('Enter')
  await sam.getByRole('menuitem', { name: 'Leave the group' }).click()
  await alex.getByRole('button', { name: 'Watching together with you' }).waitFor({ timeout: 10_000 })
  if ((await videoPaused(sam)) === null) throw new Error('Sam’s player closed on leaving')

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  console.log('✓ watch together')
} finally {
  await browser.close()
}
