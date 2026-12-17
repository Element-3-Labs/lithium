// Profiles of an account: Alex, signed in to two servers, adds a kid with a PIN, an age limit of 12 and
// one library on A; the kid enters with the PIN on both servers with their own state, Alex comes back,
// a second device signed in to B finds the kid, A's admin sees "Profile of Alex", and Alex removes the kid
// after typing their password and confirming in the app's own dialog (the desktop app shows no browser boxes).
// Usage (through the runner): A_URL (the golden fixture), B_URL (a blank server with the `alex` owner),
// OUT_DIR. Both owners are `alex` / "a long password".
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const A = process.env.A_URL
const B = process.env.B_URL
const out = process.env.OUT_DIR ?? '.'
const password = 'a long password'
const step = (text) => console.log(`• ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
const open = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => (errors.push(`a browser box: ${d.message()}`), void d.dismiss()))
  return page
}
const signIn = async (page) => {
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}
/** Who each server's session on this device is: `{ [server url]: /me }`. */
// The page's own server (A) has no stored entry with a token: its session is the page's cookie.
const whoIsIn = (page) =>
  page.evaluate(async () => {
    const found = { [location.origin]: await (await fetch('/api/v1/me')).json() }
    for (const server of JSON.parse(localStorage.getItem('lithium-servers') ?? '[]')) {
      if (!server.url || !server.token) continue
      const me = await fetch(`${server.url}/api/v1/me`, { headers: { authorization: `Bearer ${server.token}` } })
      found[new URL(server.url).origin] = me.ok ? await me.json() : null
    }
    return found
  })
const enter = async (page, who, pin) => {
  await page.goto(`${A}/profiles`)
  await page.getByRole('button', { name: who }).click()
  if (pin) {
    await page.getByRole('heading', { name: `Enter ${who}’s PIN` }).waitFor()
    for (const digit of pin) await page.keyboard.press(digit)
    await page.keyboard.press('Enter')
  }
}

try {
  step('Alex is signed in to both servers')
  const page = await open()
  await page.goto(`${A}/login`)
  await signIn(page)
  await page.waitForURL(`${A}/`)
  await shown(page)
  await page.goto(`${A}/connect`)
  await page.getByLabel('Server address').fill(new URL(B).host)
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByLabel('Username').waitFor()
  await signIn(page)
  await page.waitForURL(`${A}/`)
  await shown(page)

  step('no profiles yet: Who’s watching? says where to add them')
  await page.goto(`${A}/profiles`)
  await page.getByText('No profiles yet.', { exact: false }).waitFor()
  await page.getByRole('link', { name: 'Settings → Profiles' }).click()
  await page.waitForURL(`${A}/settings/profiles`)
  await shown(page)

  step('Add a PIN opens Alex’s PIN form, ready to type')
  await page.getByRole('link', { name: 'Add a PIN' }).click()
  await page.waitForURL(/\/settings\?pin/)
  await shown(page)
  await page.locator('#pin-new:focus').waitFor()

  step('Profiles is a section of Settings')
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'Profiles' }).click()
  await page.waitForURL(`${A}/settings/profiles`)
  await shown(page)

  step('a kid: a PIN, up to 12, one library on A, nothing on B')
  await page.getByRole('button', { name: 'Add a profile' }).click()
  await page.getByLabel('Name').fill('Kid')
  await page.getByLabel('PIN', { exact: false }).first().fill('1234')
  await page.getByRole('combobox', { name: 'Age limit' }).click()
  await page.getByRole('option', { name: 'Up to 12' }).click()
  const servers = page.locator('fieldset > div')
  await servers.nth(0).getByRole('checkbox').first().waitFor()
  const libraryName = (await servers.nth(0).locator('label').first().innerText()).trim()
  const boxes = await servers.nth(0).getByRole('checkbox').all()
  await boxes[0].check()
  for (const box of boxes.slice(1)) await box.uncheck()
  if (await page.getByLabel(/Your password/).count()) throw new Error('saving a profile asks for the password')
  await page.screenshot({ path: `${out}/profiles-editor.png` })
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByText('PIN · Up to 12 · 1 library').waitFor()
  await page.screenshot({ path: `${out}/profiles-family.png` })

  step('the kid enters with the PIN, on both servers, and sees one library')
  await enter(page, 'Kid', '0000')
  await page.getByText('That PIN isn’t right.').waitFor()
  for (const digit of '1234') await page.keyboard.press(digit)
  await page.keyboard.press('Enter')
  await page.waitForURL(`${A}/`)
  await shown(page)
  await page.locator('nav a[href^="/libraries/"]').first().waitFor()
  const libraries = await page.locator('nav a[href^="/libraries/"]').allInnerTexts()
  if (libraries.length !== 1 || !libraries[0].includes(libraryName)) throw new Error(`the kid sees ${JSON.stringify(libraries)}, not only ${libraryName}`)
  const asKid = await whoIsIn(page)
  for (const url of [A, B]) {
    const me = asKid[new URL(url).origin]
    if (me?.display_name !== 'Kid' || me.max_age !== 12) throw new Error(`on ${url} the device is ${JSON.stringify(me)}, not the kid up to 12`)
  }
  if (asKid[new URL(A).origin].uid !== asKid[new URL(B).origin].uid) throw new Error('the kid has two uids')

  step('the kid’s own state: a language set as the kid stays the kid’s')
  const patched = await page.evaluate(async () => (await fetch('/api/v1/me', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ audio_language: 'fre' }) })).status)
  if (patched >= 300) throw new Error(`the kid's language: ${patched}`)
  await page.goto(`${A}/settings/profiles`)
  await page.getByText('Profiles are managed by the account holder', { exact: false }).waitFor()

  step('back to Alex, who has no PIN')
  await enter(page, 'Alex')
  await page.waitForURL(`${A}/`)
  await shown(page)
  const asAlex = await whoIsIn(page)
  for (const url of [A, B]) if (asAlex[new URL(url).origin]?.display_name !== 'Alex') throw new Error(`on ${url} the device is not Alex's again`)
  if (asAlex[new URL(A).origin].audio_language === 'fre') throw new Error('the kid’s language reached Alex')

  step('a second device, signed in to B only, finds the kid')
  const second = await open()
  await second.goto(`${B}/login`)
  await signIn(second)
  await second.waitForURL(`${B}/`)
  await shown(second)
  await second.goto(`${B}/profiles`)
  await second.getByRole('button', { name: 'Kid' }).waitFor()
  await second.screenshot({ path: `${out}/profiles-second-device.png` })

  step('A’s admin sees the kid as a profile of Alex, with no Edit of its own')
  const key = (await (await fetch(`${A}/api/v1/health`)).json()).public_key
  await page.goto(`${A}/server/${encodeURIComponent(key)}/users`)
  await page.getByText('Profile of Alex').waitFor()
  await page.screenshot({ path: `${out}/profiles-users.png` })

  step('Alex removes the kid: the password, then the app’s own confirmation')
  await page.goto(`${A}/settings/profiles`)
  await page.locator('li').filter({ hasText: 'Kid' }).getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('button', { name: 'Remove Kid' }).click()
  await page.getByLabel(/Your password, to remove Kid/).fill(password)
  await page.getByRole('button', { name: 'Remove Kid' }).click()
  const confirmRemove = page.getByRole('alertdialog', { name: 'Remove Kid?' })
  await confirmRemove.getByRole('button', { name: 'Keep Kid' }).click()
  await confirmRemove.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Remove Kid' }).click()
  await confirmRemove.getByRole('button', { name: 'Remove', exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.locator('li').filter({ hasText: 'Kid' }).waitFor({ state: 'detached', timeout: 30_000 })

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  console.log('✓ profiles')
} finally {
  await browser.close()
}
