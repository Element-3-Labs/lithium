// Your settings: Account (name and email, photo, sharing, profile PIN, password change, then signing
// in with the new one), Appearance (Floating UI makes the phone tab bar a floating rounded bar;
// artwork colors off keeps the default theme on a focused tile; navigation sound, rating icons, the
// rating sort's source) and Devices (this one listed, renamed; another session signed out; casting
// to this screen and agents); each choice saves and survives a reload.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/your-settings.mjs
// The server has an `alex` / "a long password" owner, matched movies (with scores: a TMDB key) and
// albums with covers.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const errors = []
  const open = async (viewport = { width: 1440, height: 900 }) => {
    const page = await (await browser.newContext({ viewport })).newPage()
    // WebKit reports a cross-site request the page drops (Home's release calendar) as an error.
    page.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))
    return page
  }
  const signIn = async (page, password = 'a long password') => {
    await page.goto(`${base}/login`)
    await page.getByLabel('Username').fill('alex')
    await page.getByLabel('Password').fill(password)
    await page.getByRole('button', { name: 'Sign in' }).click()
  }
  /** Opens a settings card by its name (its button reads the name, then the status). */
  const card = async (page, title) => {
    const button = page.locator('main').getByRole('button', { name: new RegExp(`^${title}`) }).first()
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
    return button
  }
  const checked = (control) => control.getAttribute('aria-checked').then((v) => v === 'true')
  const page = await open()
  await signIn(page)
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('only running text and fields are selectable, not buttons or headings')
  await page.goto(`${base}/settings`)
  await card(page, 'Profile')
  /** What a triple-click on the element selects, as a person would. */
  const tripleClick = async (locator) => {
    await locator.click({ clickCount: 3 })
    return page.evaluate(() => window.getSelection().toString().trim())
  }
  const main = page.locator('main')
  if (await tripleClick(main.locator('h1').first())) throw new Error('a heading is selectable')
  if (await tripleClick(main.getByRole('button', { name: /^Profile/ }))) throw new Error('a button is selectable')
  if (!(await tripleClick(main.locator('p:visible').first()))) throw new Error('running text is not selectable')
  await card(page, 'Profile') // the triple-click toggled it

  step('Account: name and email are saved and come back after a reload')
  await page.getByLabel('Name').fill('Alex Tester')
  await page.getByLabel(/^Email/).fill('alex@example.com')
  await page.locator('main').getByRole('button', { name: 'Save', exact: true }).click()
  await page.locator('main').getByRole('button', { name: /^Profile.*Alex Tester · alex@example\.com/ }).waitFor()
  await page.reload()
  await card(page, 'Profile')
  if ((await page.getByLabel('Name').inputValue()) !== 'Alex Tester') throw new Error('the name didn’t survive a reload')
  if ((await page.getByLabel(/^Email/).inputValue()) !== 'alex@example.com') throw new Error('the email didn’t survive a reload')
  const me = await page.evaluate(async () => (await fetch('/api/v1/me')).json())
  if (me.display_name !== 'Alex Tester') throw new Error(`the server has the name ${me.display_name}`)

  step('Account: a photo is added, survives a reload, and is removed')
  const png = Buffer.from(
    (await page.evaluate(() => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 128 })
      const g = canvas.getContext('2d')
      g.fillStyle = '#2a8f5f'
      g.fillRect(0, 0, 128, 128)
      return canvas.toDataURL('image/png')
    })).split(',')[1],
    'base64',
  )
  await page.locator('main input[type=file]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png })
  await page.getByRole('button', { name: 'Change photo' }).waitFor()
  await page.reload()
  await card(page, 'Profile')
  await page.getByRole('button', { name: 'Change photo' }).waitFor()
  const photo = page.locator('section[aria-labelledby="photo-heading"] img')
  await photo.waitFor()
  await page.waitForFunction(() => document.querySelector('section[aria-labelledby="photo-heading"] img')?.naturalWidth > 0, null, { timeout: 10000 }).catch(() => {
    throw new Error('the photo doesn’t load')
  })
  await page.getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('button', { name: 'Add a photo' }).waitFor()
  await page.reload()
  await card(page, 'Profile')
  await page.getByRole('button', { name: 'Add a photo' }).waitFor()

  step('Account: sharing what I watch, off, survives a reload')
  await card(page, 'Privacy')
  const share = page.getByRole('switch', { name: 'Show what I watch to others' })
  const shared = await checked(share)
  await share.click()
  await page.waitForFunction((was) => document.querySelector('[role=switch][aria-labelledby=sharing-heading]')?.getAttribute('aria-checked') === String(!was), shared)
  await page.reload()
  await card(page, 'Privacy')
  if ((await checked(share)) === shared) throw new Error('sharing didn’t survive a reload')
  await share.click()

  step('Account: a profile PIN is set (a wrong password is refused), then removed')
  await card(page, 'Sign-in')
  await page.getByRole('button', { name: 'Set a PIN' }).click()
  await page.getByLabel('PIN', { exact: true }).fill('4321')
  await page.getByLabel('Your password').fill('not my password')
  await page.getByRole('button', { name: 'Save PIN' }).click()
  await page.getByRole('alert').filter({ hasText: 'Your password isn’t right.' }).waitFor()
  await page.getByLabel('Your password').fill('a long password')
  await page.getByRole('button', { name: 'Save PIN' }).click()
  await page.getByRole('button', { name: 'Change or remove PIN' }).waitFor()
  await page.reload()
  await page.locator('main').getByRole('button', { name: /^Sign-in.*PIN on/ }).waitFor()
  await card(page, 'Sign-in')
  await page.getByRole('button', { name: 'Change or remove PIN' }).click()
  await page.getByLabel('Your password').fill('a long password')
  await page.getByRole('button', { name: 'Remove PIN' }).click()
  await page.getByRole('button', { name: 'Set a PIN' }).waitFor()
  await page.reload()
  await page.locator('main').getByRole('button', { name: /^Sign-in.*No PIN/ }).waitFor()
  await page.screenshot({ path: `${out}/your-settings-${name}-account.png` })

  step('Appearance: every switch and the rating source survive a reload')
  await page.goto(`${base}/settings/appearance`)
  await card(page, 'Look and feel')
  await card(page, 'Ratings')
  const switches = ['Floating UI', 'Colors from the artwork', 'Navigation sound', 'Rating icons']
  const was = {}
  for (const label of switches) {
    const control = page.getByRole('switch', { name: label, exact: true })
    was[label] = await checked(control)
    if (!was[label]) throw new Error(`${label} isn’t on by default`)
    await control.click()
    if (await checked(control)) throw new Error(`${label} didn’t turn off`)
  }
  await page.getByRole('combobox', { name: 'Sort by rating uses' }).click()
  await page.getByRole('option', { name: 'IMDb' }).click()
  await page.reload()
  await card(page, 'Look and feel')
  await card(page, 'Ratings')
  for (const label of switches) if (await checked(page.getByRole('switch', { name: label, exact: true }))) throw new Error(`${label} came back on after a reload`)
  if ((await page.getByRole('combobox', { name: 'Sort by rating uses' }).innerText()).trim() !== 'IMDb') throw new Error('the rating source didn’t survive a reload')
  await page.locator('main').getByRole('button', { name: /^Look and feel.*All off/ }).waitFor()
  await page.screenshot({ path: `${out}/your-settings-${name}-appearance.png` })

  step('Appearance: rating icons off shows the scores’ names')
  await page.goto(`${base}/`)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Movies', exact: true }).click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await page.locator('main a[data-media]:not([inert] a)', { hasText: 'Night Sky' }).first().click()
  await page.waitForURL(/\/title\//)
  await shown(page)
  const scores = page.getByRole('list', { name: 'Scores' })
  await scores.waitFor()
  const nameShown = () => scores.locator('li > span:not(.font-semibold)').first().evaluate((s) => !s.classList.contains('sr-only'))
  if (!(await nameShown())) throw new Error('rating icons off still hides the score names')
  const title = page.url()

  step('Appearance: artwork colors off keeps the default theme on a focused tile; on, the tile tints the page')
  const tint = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--art-bg'))
  /** Focuses each Home tile in turn (keys), until one tints the page; returns its index or -1. */
  const tinted = async () => {
    await page.goto(`${base}/`)
    await page.locator('main [data-media]').first().waitFor()
    await page.waitForTimeout(1000)
    const count = await page.locator('main [data-media]').count()
    for (let i = 0; i < count; i++) {
      await page.locator('main [data-media]').nth(i).focus()
      await page.waitForTimeout(400)
      if (await tint()) return i
    }
    return -1
  }
  if ((await tinted()) >= 0) throw new Error('a focused tile tinted the page with artwork colors off')
  await page.goto(title)
  await scores.waitFor()
  await page.waitForTimeout(500)
  if (await tint()) throw new Error('the title page took its artwork colors with them off')

  step('Appearance: all back on: the icons hide the names, a tile tints the page')
  await page.goto(`${base}/settings/appearance`)
  await card(page, 'Look and feel')
  await card(page, 'Ratings')
  for (const label of switches) await page.getByRole('switch', { name: label, exact: true }).click()
  await page.goto(title)
  await scores.waitFor()
  if (await nameShown()) throw new Error('rating icons on still shows the score names')
  if ((await tinted()) < 0) throw new Error('no tile tints the page with artwork colors on')

  step('Appearance: Floating UI on a phone: the tab bar floats with rounded corners; off, it spans the screen')
  const phone = await open({ width: 390, height: 844 })
  await signIn(phone)
  await phone.waitForURL(`${base}/`)
  await shown(phone)
  const tabs = phone.getByRole('navigation', { name: 'Main' }).filter({ hasText: 'You' })
  const bar = () =>
    tabs.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { left: r.left, right: innerWidth - r.right, bottom: innerHeight - r.bottom, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius), floating: document.documentElement.classList.contains('floating') }
    })
  let b = await bar()
  if (!b.floating || b.left < 8 || b.right < 8 || b.bottom < 8 || b.radius < 8) throw new Error(`the tab bar doesn’t float by default: ${JSON.stringify(b)}`)
  await phone.screenshot({ path: `${out}/your-settings-${name}-floating.png` })
  await phone.goto(`${base}/settings/appearance`)
  await card(phone, 'Look and feel')
  await phone.getByRole('switch', { name: 'Floating UI', exact: true }).click()
  await phone.reload()
  await tabs.waitFor()
  b = await bar()
  if (b.floating || b.left !== 0 || b.right !== 0 || b.bottom !== 0 || b.radius !== 0) throw new Error(`the tab bar still floats with Floating UI off: ${JSON.stringify(b)}`)
  await phone.screenshot({ path: `${out}/your-settings-${name}-docked.png` })
  await phone.close()

  step('Appearance: Floating UI on a TV too: the sidebar floats, and the switch is there')
  const tv = await open({ width: 1920, height: 1080 })
  await signIn(tv)
  await tv.waitForURL(`${base}/`)
  await shown(tv)
  await tv.goto(`${base}/?tv=1`)
  const side = tv.locator('[data-nav-side]')
  await side.waitFor()
  const s = await side.evaluate((el) => ({ left: el.getBoundingClientRect().left, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius), tv: document.documentElement.classList.contains('tv') }))
  if (!s.tv || s.left < 8 || s.radius < 8) throw new Error(`the TV sidebar doesn’t float: ${JSON.stringify(s)}`)
  await tv.goto(`${base}/settings/appearance`)
  await card(tv, 'Look and feel')
  await tv.getByRole('switch', { name: 'Floating UI', exact: true }).waitFor()
  await tv.close()

  step('Devices: this device is listed and renamed (survives a reload); another one is signed out')
  const other = await open()
  await signIn(other)
  await other.waitForURL(`${base}/`)
  await shown(other)
  // The other session names itself, to be told apart from the fixture's own sessions.
  const renamed = await other.evaluate(async () => (await fetch('/api/v1/me/device', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Other laptop' }) })).ok)
  if (!renamed) throw new Error('the other session couldn’t name itself')
  await page.goto(`${base}/settings/devices`)
  const list = page.locator('main ul').first()
  const rows = list.locator('li')
  const otherRow = rows.filter({ hasText: 'Other laptop' })
  await otherRow.waitFor()
  await rows.filter({ hasText: '(this one)' }).waitFor()
  const before = await rows.count()
  await page.getByLabel('This device’s name').fill('Test bench')
  await page.locator('main form').first().getByRole('button', { name: 'Save' }).click()
  await rows.filter({ hasText: 'Test bench (this one)' }).waitFor()
  await page.reload()
  await rows.filter({ hasText: 'Test bench (this one)' }).waitFor()
  if ((await page.getByLabel('This device’s name').inputValue()) !== 'Test bench') throw new Error('the device name didn’t survive a reload')
  if (await rows.filter({ hasText: '(this one)' }).getByRole('button', { name: 'Sign out' }).count()) throw new Error('this device offers to sign itself out')
  await otherRow.getByRole('button', { name: 'Sign out' }).click()
  await otherRow.waitFor({ state: 'detached' })
  if ((await rows.count()) !== before - 1) throw new Error(`${await rows.count()} devices left, not ${before - 1}`)
  const kicked = await other.evaluate(async () => (await fetch('/api/v1/me')).status)
  if (kicked !== 401) throw new Error(`the signed-out device still gets ${kicked} from the server`)
  if ((await page.evaluate(async () => (await fetch('/api/v1/me')).status)) !== 200) throw new Error('this device was signed out too')
  await page.reload()
  await rows.filter({ hasText: '(this one)' }).waitFor()
  if (await otherRow.count()) throw new Error('the signed-out device came back after a reload')
  await other.close()

  step('Devices: casting to this screen (with its name) and agents survive a reload')
  await card(page, 'Casting to this screen')
  await card(page, 'Agents')
  const cast = page.getByRole('switch', { name: 'Allow casting to this screen' })
  const agents = page.getByRole('switch', { name: 'Let agents control this app' })
  const castWas = await checked(cast)
  const agentsWas = await checked(agents)
  if (!castWas) await cast.click()
  await page.getByLabel('Screen name').fill('Bench screen')
  await page.getByLabel('Screen name').press('Enter')
  await agents.click()
  await page.reload()
  await card(page, 'Casting to this screen')
  await card(page, 'Agents')
  if (!(await checked(cast))) throw new Error('casting to this screen didn’t survive a reload')
  if ((await page.getByLabel('Screen name').inputValue()) !== 'Bench screen') throw new Error('the screen name didn’t survive a reload')
  if ((await checked(agents)) === agentsWas) throw new Error('the agents switch didn’t survive a reload')
  await page.screenshot({ path: `${out}/your-settings-${name}-devices.png` })

  step('Account: a password change (the wrong current one is refused); signing in takes the new one only')
  await page.goto(`${base}/settings`)
  await card(page, 'Sign-in')
  await page.getByLabel('Current password').fill('not my password')
  await page.getByLabel('New password').fill('a newer password')
  await page.getByRole('button', { name: 'Change password' }).click()
  await page.getByRole('alert').filter({ hasText: 'Your current password isn’t right.' }).waitFor()
  await page.getByLabel('Current password').fill('a long password')
  await page.getByRole('button', { name: 'Change password' }).click()
  await page.waitForFunction(() => document.querySelector('#current-password')?.value === '' && !document.querySelector('main [role=alert]'))
  await card(page, 'Sign out')
  await page.locator('main').getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.waitForURL(`${base}/login`)
  await shown(page)
  await signIn(page, 'a long password')
  await page.getByRole('alert').waitFor()
  if (page.url() !== `${base}/login`) throw new Error('the old password still signs in')
  await signIn(page, 'a newer password')
  await page.waitForURL(`${base}/`)
  await shown(page)

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] your settings test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
