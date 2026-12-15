// Finer parental controls: an admin tags a film "Scary", then, in Sam's Edit dialog, hides titles
// tagged scary and sets viewing hours that leave out today. Sam's Movies no longer list the film, and pressing Play on another film says watching isn't allowed right now.
// Usage: BASE_URL=http://localhost:18880 ITEM=<a film's id> OUT_DIR=… node tests/e2e/parental-controls.mjs
// The server has an `alex` owner and `sam` who watches (both "a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const item = Number(process.env.ITEM)
const password = 'a long password'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const key = encodeURIComponent((await (await fetch(`${base}/api/v1/health`)).json()).public_key)
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const errors = []
  const signIn = async (username) => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${base}/login`)
    await page.getByLabel('Username').fill(username)
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL(`${base}/`)
    await shown(page)
    return page
  }
  const admin = await signIn('alex')
  const call = (page, method, path, body) =>
    page.evaluate(
      async ([method, path, body]) => {
        const r = await fetch(`/api/v1${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
        return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : null }
      },
      [method, path, body],
    )

  step('the film gets the tag "Scary"')
  const tagged = await call(admin, 'PATCH', `/items/${item}/metadata`, { tags: ['Scary'] })
  if (tagged.status !== 200) fail(`tagging answers ${tagged.status}`)
  const film = (await call(admin, 'GET', `/items/${item}`)).body.title

  step('Sam’s Edit dialog: hide titles tagged scary, and viewing hours without today')
  await admin.goto(`${base}/server/${key}/users`)
  const row = admin.getByRole('listitem').filter({ has: admin.getByText('signs in as sam') })
  await row.getByRole('button', { name: 'Edit' }).click()
  const dialog = admin.getByRole('dialog', { name: 'Edit Sam' })
  await dialog.getByLabel('Hide titles tagged').fill('scary')
  const setHours = dialog.getByRole('switch', { name: 'Only at set hours' })
  await setHours.click()
  if ((await setHours.getAttribute('aria-checked')) !== 'true') fail(`the hours switch reads ${await setHours.getAttribute('aria-checked')} once on`)
  const today = DAYS[(new Date().getDay() + 6) % 7]
  const days = dialog.getByRole('group', { name: 'Days of period 1' })
  for (const day of DAYS) {
    if ((await days.getByRole('button', { name: day, exact: true }).getAttribute('aria-pressed')) !== 'true') fail(`${day} isn’t on by default`)
  }
  // From the keyboard: the day buttons toggle with Space.
  await days.getByRole('button', { name: today, exact: true }).focus()
  await admin.keyboard.press('Space')
  if ((await days.getByRole('button', { name: today, exact: true }).getAttribute('aria-pressed')) !== 'false') fail(`${today} stays on`)
  await dialog.getByText('Outside these hours').scrollIntoViewIfNeeded()
  await admin.waitForTimeout(400) // transitions settle
  await admin.screenshot({ path: `${out}/parental-controls.png` })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
  const sam = (await call(admin, 'GET', '/users')).body.find((u) => u.username === 'sam')
  if (sam.blocked_tags.join() !== 'scary') fail(`Sam's blocked tags are ${JSON.stringify(sam.blocked_tags)}`)
  if (sam.schedule?.[0]?.days.length !== 6) fail(`Sam's hours are ${JSON.stringify(sam.schedule)}`)

  step('Sam no longer finds the tagged film')
  const kid = await signIn('sam')
  await kid.locator('nav a[href^="/libraries/"]', { hasText: 'Movies' }).click()
  await kid.locator('main [data-media]').first().waitFor()
  if (await kid.locator('main').getByText(film, { exact: true }).count()) fail(`${film} is still in Sam's Movies`)
  const movies = (await call(kid, 'GET', '/libraries')).body.find((l) => l.name === 'Movies')
  const list = (await call(kid, 'GET', `/libraries/${movies.id}/items`)).body.items
  if (list.some((i) => i.title === film)) fail(`${film} is still listed for Sam`)
  const other = list.find((i) => i.kind === 'movie')
  if (!other) fail('Sam sees no other film')

  step(`Play on ${other.title}: watching isn’t allowed right now`)
  await kid.goto(`${base}/title/s-${key}-${other.id}`)
  await shown(kid)
  await kid.getByRole('main').getByRole('button', { name: 'Play', exact: true }).first().click()
  await kid.getByText('Watching isn’t allowed right now', { exact: false }).first().waitFor().catch(async (e) => {
    await kid.screenshot({ path: `${out}/parental-controls-failed.png` })
    throw e
  })
  await kid.screenshot({ path: `${out}/parental-controls-refused.png` })

  step('lifting the hours lets Sam play again (as the API says)')
  await call(admin, 'PATCH', `/users/${sam.id}`, { schedule: null, blocked_tags: [] })
  const files = (await call(kid, 'GET', `/items/${other.id}`)).body.files
  const start = await call(kid, 'POST', `/files/${files[0].id}/playback`, { capabilities: {} })
  if (start.status === 403) fail('still refused once the hours are lifted')

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  step('done')
} finally {
  await browser.close()
}
