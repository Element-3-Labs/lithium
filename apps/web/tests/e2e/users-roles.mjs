// Users and roles: the admin's users list, an invite link someone joins with in another browser
// (seeing only the invite's library), a role change to Manages, one library for someone who
// watches, a password reset, removing someone; a person who watches can't open the users page.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome OUT_DIR=… node tests/e2e/users-roles.mjs
// The server has an `alex` owner, `rita` and `sam` who watch (all "a long password"), and the
// libraries Movies, TV Shows, Music and Clips.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
const password = 'a long password'
mkdirSync(out, { recursive: true })
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`
const fail = (message) => {
  throw new Error(message)
}

/** Signs in through the API; the status code of a refused sign-in. */
async function login(username, pass) {
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: pass }) })
  return r.ok ? (await r.json()).token : r.status
}

/** Rita and Sam back as they are in the fixture (watch everything, the usual password). */
async function reset(token) {
  const call = (method, path, body) => fetch(`${base}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  const users = await (await call('GET', '/users')).json()
  const libraries = (await (await call('GET', '/libraries')).json()).map((l) => l.id)
  for (const u of users.filter((u) => ['rita', 'sam'].includes(u.username))) {
    await call('PATCH', `/users/${u.id}`, { role: 'user', password })
    await call('PUT', `/users/${u.id}/libraries`, { library_ids: libraries })
  }
}

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const errors = []
  const open = async () => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    return page
  }
  const signIn = async (username, pass = password) => {
    const page = await open()
    await page.goto(`${base}/login`)
    await page.getByLabel('Username').fill(username)
    await page.getByLabel('Password').fill(pass)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL(`${base}/`)
    await shown(page)
    return page
  }
  /** The libraries in the sidebar. */
  const librariesOf = async (page) => {
    await page.locator('nav a[href^="/libraries/"]').first().waitFor()
    return (await page.locator('nav a[href^="/libraries/"]').allInnerTexts()).map((t) => t.trim())
  }
  const joiner = `jo-${name}`
  await reset(await login('alex', password))

  step('the users list: the owner, and the people who watch')
  const admin = await signIn('alex')
  await admin.goto(server('/users'))
  const row = (display) => admin.getByRole('listitem').filter({ has: admin.getByText(display, { exact: true }) })
  await admin.getByText('signs in as rita').waitFor()
  for (const [who, line] of [
    ['Alex', /^Owner · signs in as alex/],
    ['Rita', /^Watches · signs in as rita/],
    ['Sam', /^Watches · signs in as sam/],
  ]) {
    if ((await admin.getByText(line).count()) !== 1) fail(`no row for ${who} reading ${line}`)
  }
  if (await admin.getByRole('listitem').filter({ has: admin.getByText(/signs in as alex/) }).getByRole('button', { name: 'Remove' }).count()) fail('the owner can remove themselves')
  await admin.screenshot({ path: `${out}/users-list-${name}.png`, fullPage: true })

  step('an invite link for Movies only')
  await admin.getByRole('button', { name: 'Invite someone' }).click()
  const invite = admin.getByRole('dialog', { name: 'Invite someone' })
  await invite.getByLabel('Who is it for?').fill('Jo')
  await invite.getByRole('checkbox', { name: 'Movies' }).waitFor()
  for (const library of ['TV Shows', 'Music', 'Clips']) await invite.getByRole('checkbox', { name: library }).uncheck()
  await invite.getByRole('button', { name: 'Create link' }).click()
  const linkField = admin.getByLabel('Invite link')
  await linkField.waitFor()
  const link = await linkField.inputValue()
  if (!link.startsWith(`${base}/join/`)) fail(`the invite link is ${link}`)
  await admin.getByRole('button', { name: 'Done' }).click()
  const pending = admin.getByRole('region', { name: 'Waiting to join' })
  await pending.getByText('Jo', { exact: true }).waitFor()
  await pending.getByText(/^Watches · 1 library · expires in/).waitFor()

  step('Jo joins in another browser; a taken username is refused')
  const jo = await open()
  await jo.goto(link)
  await jo.getByRole('heading', { name: /^Join / }).waitFor()
  await jo.getByText('invited you to watch 1 library').waitFor()
  await jo.getByLabel('Your name').fill('Jo')
  await jo.getByLabel('Username').fill('rita')
  await jo.getByLabel('Password').fill(password)
  await jo.getByRole('button', { name: 'Create account' }).click()
  await jo.getByRole('alert').filter({ hasText: 'Username is already taken.' }).waitFor()
  await jo.getByLabel('Username').fill(joiner)
  await jo.getByRole('button', { name: 'Create account' }).click()
  await jo.waitForURL(`${base}/`)
  await shown(jo)
  const joSees = await librariesOf(jo)
  if (joSees.length !== 1 || joSees[0] !== 'Movies') fail(`Jo sees ${JSON.stringify(joSees)}, not only Movies`)
  await jo.screenshot({ path: `${out}/users-joined-${name}.png` })

  step('the link works once')
  const again = await open()
  await again.goto(link)
  await again.getByRole('heading', { name: 'This invite was already used' }).waitFor()

  step('Jo is listed, the invite is gone')
  await admin.reload()
  await admin.getByText(`signs in as ${joiner}`).waitFor()
  if (await admin.getByRole('region', { name: 'Waiting to join' }).count()) fail('the used invite is still waiting')

  step('a person who watches can’t open the users page')
  const sam = await signIn('sam')
  await sam.goto(server('/users'))
  await sam.waitForURL(`${base}/`)
  await shown(sam)
  if (await sam.getByRole('heading', { name: 'Users' }).count()) fail('Sam sees the users page')
  const refused = await sam.evaluate(async () => (await fetch('/api/v1/users')).status)
  if (refused !== 403) fail(`GET /users answers ${refused} to Sam`)

  step('Rita now manages, and can open the users page')
  await row('Rita').getByRole('button', { name: 'Edit' }).click()
  let dialog = admin.getByRole('dialog', { name: 'Edit Rita' })
  await dialog.getByRole('radio', { name: /^Manage/ }).check()
  if (await dialog.getByText('Libraries they can see').count()) fail('libraries are offered to someone who manages')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await admin.getByText(/^Manages · signs in as rita/).waitFor()
  const rita = await signIn('rita')
  await rita.goto(server('/users'))
  await rita.getByRole('heading', { name: 'Users' }).waitFor()
  await rita.getByText('signs in as sam').waitFor()

  step('Sam watches Music only')
  await row('Sam').getByRole('button', { name: 'Edit' }).click()
  dialog = admin.getByRole('dialog', { name: 'Edit Sam' })
  // The libraries load after the dialog opens: wait until Sam's are checked.
  await dialog.getByRole('checkbox', { name: 'Movies' }).and(dialog.locator(':checked')).waitFor()
  for (const library of ['Movies', 'TV Shows', 'Clips']) await dialog.getByRole('checkbox', { name: library }).uncheck()
  if (!(await dialog.getByRole('checkbox', { name: 'Music' }).isChecked())) fail('Music isn’t checked for Sam')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await sam.goto(`${base}/`)
  const samSees = await librariesOf(sam)
  if (samSees.length !== 1 || samSees[0] !== 'Music') fail(`Sam sees ${JSON.stringify(samSees)}, not only Music`)
  const visible = await sam.evaluate(async () => (await (await fetch('/api/v1/libraries')).json()).map((l) => l.name))
  if (visible.join() !== 'Music') fail(`the server gives Sam ${visible.join(', ')}`)
  await sam.screenshot({ path: `${out}/users-music-only-${name}.png` })

  step('a new password for Sam: the old one stops working')
  await row('Sam').getByRole('button', { name: 'Edit' }).click()
  dialog = admin.getByRole('dialog', { name: 'Edit Sam' })
  await dialog.getByLabel('New password (optional)').fill('short')
  await dialog.getByRole('button', { name: 'Save' }).click()
  // The browser refuses fewer than 8 characters before anything is sent.
  if (await dialog.getByLabel('New password (optional)').evaluate((el) => el.validity.valid)) fail('a 5-character password is accepted')
  await dialog.getByLabel('New password (optional)').fill('a new long password')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
  if ((await login('sam', password)) !== 401) fail('Sam’s old password still works')
  if (typeof (await login('sam', 'a new long password')) !== 'string') fail('Sam’s new password doesn’t work')
  const samAgain = await open()
  await samAgain.goto(`${base}/login`)
  await samAgain.getByLabel('Username').fill('sam')
  await samAgain.getByLabel('Password').fill(password)
  await samAgain.getByRole('button', { name: 'Sign in' }).click()
  await samAgain.getByRole('alert').filter({ hasText: 'That username and password don’t match.' }).waitFor()

  step('removing Jo')
  await row('Jo').getByRole('button', { name: 'Remove' }).click()
  const confirm = admin.getByRole('alertdialog', { name: 'Remove Jo?' })
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await admin.getByText(`signs in as ${joiner}`).waitFor({ state: 'detached' })
  await admin.reload()
  await admin.getByText('signs in as sam').waitFor()
  if (await admin.getByText(`signs in as ${joiner}`).count()) fail('Jo came back after a reload')
  if ((await login(joiner, password)) !== 401) fail('Jo can still sign in')

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  await browser.close()
  console.log(`✓ [${name}] users and roles`)
}

for (const name of browsers) await run(name)
