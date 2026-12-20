// Server settings: each page (Server, Posters and info, Release rules, Subtitles, Email,
// Connections, Download settings) opens, saves, keeps what it saved after a reload, and refuses
// wrong input with a clear message. Keys are shown as saved, never revealed.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome OUT_DIR=… node tests/e2e/server-settings.mjs
// The server has an `alex` / "a long password" owner and a TMDB key. Nothing reaches the internet
// from the browser: the email test and the Sonarr test are stubbed. Fake keys only.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
mkdirSync(out, { recursive: true })
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`
const fail = (message) => {
  throw new Error(message)
}
/** Waits for a field to hold `expected` (pages fill their fields once the settings load). */
async function holds(field, expected, what) {
  for (let i = 0; i < 50; i++) {
    if ((await field.inputValue()) === expected) return
    await new Promise((r) => setTimeout(r, 100))
  }
  fail(`${what}: “${await field.inputValue()}”, not “${expected}”`)
}

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // The browser must not reach anything but this server.
  await page.route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, (route) => route.abort())
  /** A settings card, opened. */
  const card = async (title) => {
    const region = page.getByRole('region', { name: title, exact: true })
    const toggle = region.locator('button[aria-expanded]').first()
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
    return region
  }
  const api = (method, path, body) =>
    page.evaluate(
      async ([method, path, body]) => {
        const r = await fetch(`/api/v1${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
        return { status: r.status, body: await r.json().catch(() => null) }
      },
      [method, path, body],
    )
  /** Opens or reloads a page, once its settings (GET `read`) are in. */
  const load = async (go, read) => {
    const response = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/v1${read}` && r.request().method() === 'GET')
    await go()
    // A body that never ends must not hang the whole script.
    await Promise.race([(await response).finished(), new Promise((done) => setTimeout(done, 10_000))])
  }
  const alert = (text) => page.getByRole('alert').filter({ hasText: text })

  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  // ── Server ────────────────────────────────────────────────────────────────
  step('Server: renaming shows the new name, and a reload keeps it')
  await load(() => page.goto(server('/settings/server')), '/settings/server')
  const serverName = `Den ${name}`
  let section = await card('Name')
  // The saved name is in the field: it would replace what's typed before it.
  await page.waitForFunction(() => document.querySelector('#server-name')?.value)
  await section.getByLabel('Server name').fill(serverName)
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('heading', { level: 1, name: serverName }).waitFor()
  await load(() => page.reload(), '/settings/server')
  await page.getByRole('heading', { level: 1, name: serverName }).waitFor()
  await holds((await card('Name')).getByLabel('Server name'), serverName, 'the name field lost the new name')

  step('Server: a blank name is refused')
  section = await card('Name')
  await section.getByLabel('Server name').fill('   ')
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await alert('Name must be 1 to 100 characters.').waitFor()
  await load(() => page.reload(), '/settings/server')
  await page.getByRole('heading', { level: 1, name: serverName }).waitFor()

  step('Server: the message when it isn’t answering, its counter and its 280-character limit')
  section = await card('When it isn’t answering')
  const message = section.getByLabel('Message when the server isn’t answering')
  await message.fill('The server sleeps from 1 to 7 am.')
  await section.getByText('33 / 280').waitFor()
  await message.fill('x'.repeat(300))
  if ((await message.inputValue()).length !== 280) fail('the message takes more than 280 characters')
  await section.getByText('280 / 280').waitFor()
  const tooLong = await api('PUT', '/settings/server', { unavailable_message: 'x'.repeat(281) })
  if (tooLong.status !== 400 || !/at most 280 characters/.test(tooLong.body?.detail)) fail(`a 281-character message: ${tooLong.status}`)
  await message.fill('The server sleeps from 1 to 7 am.')
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await section.locator('button[aria-expanded]').getByText('The server sleeps from 1 to 7 am.').waitFor()
  await load(() => page.reload(), '/settings/server')
  section = await card('When it isn’t answering')
  await holds(section.getByLabel('Message when the server isn’t answering'), 'The server sleeps from 1 to 7 am.', 'the message wasn’t kept')

  step('Server: a public name (in Remote access) must be a domain')
  section = (await card('Remote access')).locator('form').filter({ has: page.getByLabel('Public name') })
  await section.getByLabel('Public name').fill('not a domain')
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await alert('Public name must be a domain name such as den.example.com.').waitFor()
  // `.invalid` never resolves (RFC 6761): the DNS check finds no record.
  await section.getByLabel('Public name').fill(`den-${name}.e2e.invalid`)
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  const remote = await card('Remote access')
  await remote.getByRole('status').filter({ hasText: /Not verified yet|couldn’t reach DNS/ }).waitFor({ timeout: 30_000 })
  await remote.getByText('TXT', { exact: true }).waitFor()
  await load(() => page.reload(), '/settings/server')
  section = (await card('Remote access')).locator('form').filter({ has: page.getByLabel('Public name') })
  await holds(section.getByLabel('Public name'), `den-${name}.e2e.invalid`, 'the public name wasn’t kept')
  await section.getByLabel('Public name').fill('')
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await (await card('Remote access')).getByText('TXT', { exact: true }).waitFor({ state: 'detached' })

  step('Server: the downloads switch, both ways, kept after a reload')
  for (let flip = 0; flip < 2; flip++) {
    section = await card('Downloads')
    const was = await section.getByRole('switch').isChecked()
    await section.getByRole('switch').click()
    await section.locator('button[aria-expanded]').getByText(was ? 'Off' : 'People can download media', { exact: true }).waitFor()
    await load(() => page.reload(), '/settings/server')
    section = await card('Downloads')
    if ((await section.getByRole('switch').isChecked()) === was) fail(`downloads went back ${was ? 'on' : 'off'} after a reload`)
    if ((await api('GET', '/settings/server')).body.downloads === was) fail('the server didn’t keep the downloads switch')
  }
  await page.screenshot({ path: `${out}/settings-server-${name}.png`, fullPage: true })

  // ── Posters and info ──────────────────────────────────────────────────────
  step('Posters and info: the TMDB key shows as saved, never revealed')
  await load(() => page.goto(server('/settings/metadata')), '/settings/metadata')
  section = await card('Movies (TMDB)')
  await section.getByText('Saved: TMDB API key').waitFor()
  const metadata = (await api('GET', '/settings/metadata')).body
  if (metadata.tmdb_api_key_set !== true) fail('the TMDB key isn’t set')
  if (Object.entries(metadata).some(([k, v]) => /key|pin/.test(k) && typeof v === 'string')) fail(`the API returns a key: ${Object.keys(metadata).join(', ')}`)
  if (await page.locator('input').evaluateAll((inputs) => inputs.some((i) => i.value.length > 20))) fail('a field shows a key')
  for (const other of ['Scores (OMDb)', 'Shows (TheTVDB)']) {
    const status = await page.getByRole('region', { name: other, exact: true }).locator('button[aria-expanded]').innerText()
    if (!status.includes('Optional')) fail(`${other} reads “${status}”, not Optional`)
  }

  step('Posters and info: a too-long key is refused, the saved one stays')
  await section.getByRole('button', { name: 'Replace the TMDB API key' }).click()
  await section.getByLabel('TMDB API key').fill('k'.repeat(1100))
  await section.getByRole('button', { name: 'Save key' }).click()
  await alert('Keys must be at most 1024 characters.').waitFor()
  await section.getByRole('button', { name: 'Cancel' }).click()
  await section.getByText('Saved: TMDB API key').waitFor()

  step('Posters and info: the language, kept after a reload; a wrong one refused')
  section = await card('Language for movie info')
  const language = section.getByLabel('Language code')
  await language.fill('english')
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  if (!(await language.evaluate((el) => el.validity.patternMismatch))) fail('“english” passes the language check')
  if ((await language.evaluate((el) => el.title)) !== 'Like en or en-US') fail('no hint for the language format')
  const badLanguage = await api('PUT', '/settings/metadata', { language: 'english' })
  if (badLanguage.status !== 400 || badLanguage.body?.detail !== 'language must look like en or en-US') fail(`the server takes “english”: ${badLanguage.status}`)
  await language.fill('fr-FR')
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await section.locator('button[aria-expanded]').getByText('fr-FR').waitFor()
  await load(() => page.reload(), '/settings/metadata')
  await holds((await card('Language for movie info')).getByLabel('Language code'), 'fr-FR', 'the language wasn’t kept')

  step('Posters and info: removing the TMDB key')
  section = await card('Movies (TMDB)')
  await section.getByRole('button', { name: 'Remove key' }).click()
  await section.getByText('No key: movies have no posters').waitFor()
  await load(() => page.reload(), '/settings/metadata')
  section = await card('Movies (TMDB)')
  await section.getByText('No key: movies have no posters').waitFor()
  await section.getByLabel('TMDB API key').waitFor()
  await page.screenshot({ path: `${out}/settings-metadata-${name}.png`, fullPage: true })

  // ── Release rules ─────────────────────────────────────────────────────────
  step('Release rules: a profile whose smallest size beats its largest is refused')
  await load(() => page.goto(server('/settings/quality')), '/quality-profiles')
  section = await card('Profiles')
  await section.getByRole('button', { name: 'New profile' }).click()
  const editor = page.getByRole('dialog', { name: 'New profile', exact: true })
  await editor.getByLabel('Name').fill(`E2E ${name}`)
  await editor.getByLabel('Smallest movie').fill('5')
  await editor.getByLabel('Largest movie').fill('1')
  await editor.getByRole('button', { name: 'Save profile' }).click()
  await editor.getByRole('alert').filter({ hasText: 'The minimum size is larger than the maximum.' }).waitFor()

  step('Release rules: saved, kept after a reload, removed')
  await editor.getByLabel('Largest movie').fill('8')
  await editor.getByLabel('Smallest episode').fill('0.3')
  await editor.getByLabel('Rejected words').fill('HC, Hardcoded')
  await editor.getByLabel('Required words').fill('MULTi, VOSTFR')
  await editor.getByLabel('Blocked release groups').fill('YIFY')
  await editor.getByRole('checkbox', { name: 'AV1', exact: true }).check()
  await editor.getByRole('checkbox', { name: 'Dolby Vision without HDR10', exact: true }).check()
  await editor.getByLabel('Grab on its own from a confidence of').fill('80')
  await editor.getByLabel('Wait for a better release (hours)').fill('6')
  await editor.getByLabel('Skip releases older than (days)').fill('365')
  await page.screenshot({ path: `${out}/settings-quality-${name}.png`, fullPage: true })
  await editor.getByRole('button', { name: 'Save profile' }).click()
  await editor.waitFor({ state: 'detached' })
  await load(() => page.reload(), '/quality-profiles')
  section = await card('Profiles')
  const profile = section.getByRole('listitem').filter({ hasText: `E2E ${name}` })
  await profile.getByText(/stops at/).waitFor()
  const saved = (await api('GET', '/quality-profiles')).body.find((p) => p.name === `E2E ${name}`)
  const expected = { movie_min_mb: 5120, movie_max_mb: 8192, episode_min_mb: 307, episode_max_mb: null, rejected: 'HC,Hardcoded', required: 'MULTi,VOSTFR', groups_blocked: 'YIFY', codecs_blocked: 'av1', hdr_blocked: 'dv-only', min_confidence: 80, delay_hours: 6, max_age_days: 365 }
  for (const [field, value] of Object.entries(expected)) {
    const got = Array.isArray(saved?.[field]) ? saved[field].join() : saved?.[field]
    if (got !== value) fail(`${field} was saved as ${JSON.stringify(got)}, not ${JSON.stringify(value)}`)
  }
  // Opened again, the sizes read back in GB.
  await profile.getByRole('button', { name: 'Edit' }).click()
  const reopened = page.getByRole('dialog', { name: `Edit E2E ${name}`, exact: true })
  if ((await reopened.getByLabel('Largest movie').inputValue()) !== '8') fail('the largest movie size reads back wrong')
  await reopened.getByRole('button', { name: 'Cancel' }).click()
  await reopened.waitFor({ state: 'detached' })
  await profile.getByRole('button', { name: 'Remove', exact: true }).click()
  await profile.waitFor({ state: 'detached' })

  // ── Subtitles ─────────────────────────────────────────────────────────────
  step('Subtitles: languages, an account and a key, kept after a reload')
  await load(() => page.goto(server('/settings/subtitles')), '/settings/subtitles')
  section = await card('Get automatically')
  await section.getByText('French', { exact: true }).click()
  await section.getByText('German', { exact: true }).click()
  await section.getByText('This needs the API key above.').waitFor()
  await section.getByRole('button', { name: 'Save languages' }).click()
  await section.locator('button[aria-expanded]').getByText('French, German').waitFor()
  section = await card('Account')
  await section.getByLabel('OpenSubtitles username').fill('e2e-user')
  await section.getByLabel('OpenSubtitles password').fill('not a real password')
  await section.getByRole('button', { name: 'Save account' }).click()
  await section.locator('button[aria-expanded]').getByText('Signed in as e2e-user').waitFor()
  section = await card('OpenSubtitles')
  await section.getByLabel('OpenSubtitles API key').fill('e2e-fake-opensubtitles-key')
  await section.getByRole('button', { name: 'Save key' }).click()
  await section.getByText('Saved: OpenSubtitles API key').waitFor()
  await load(() => page.reload(), '/settings/subtitles')
  await page.getByRole('region', { name: 'Get automatically', exact: true }).getByText('French, German').waitFor()
  section = await card('Account')
  await holds(section.getByLabel('OpenSubtitles username'), 'e2e-user', 'the OpenSubtitles username wasn’t kept')
  await section.getByText('Saved: OpenSubtitles password').waitFor()
  await (await card('OpenSubtitles')).getByText('Saved: OpenSubtitles API key').waitFor()
  const subtitles = (await api('GET', '/settings/subtitles')).body
  if (Object.values(subtitles).includes('e2e-fake-opensubtitles-key') || Object.values(subtitles).includes('not a real password')) fail('the subtitles settings reveal a secret')
  const badSubtitles = await api('PUT', '/settings/subtitles', { languages: ['zzz'] })
  if (badSubtitles.status !== 400 || badSubtitles.body?.detail !== 'unknown language zzz') fail(`an unknown language: ${badSubtitles.status}`)

  // ── Email ─────────────────────────────────────────────────────────────────
  step('Email: a wrong mail server and sender are refused')
  await load(() => page.goto(server('/settings/email')), '/server/email')
  section = await card('Mail server')
  await section.getByRole('textbox', { name: 'Mail server' }).fill('not a host!')
  await section.getByLabel('Sent from').fill('Lithium <lithium@example.com>')
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('The SMTP server isn’t a host name or address.').or(page.getByText("The SMTP server isn't a host name or address.")).waitFor()
  await section.getByRole('textbox', { name: 'Mail server' }).fill('smtp.e2e.invalid')
  await section.getByLabel('Sent from').fill('nobody')
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText(/The sender address isn.t valid\./).waitFor()

  step('Email: saved, kept after a reload, the password never shown')
  await section.getByLabel('Sent from').fill('Lithium <lithium@example.com>')
  await section.getByLabel('Username').fill('e2e@example.com')
  await section.getByLabel(/^Password/).fill('not a real password')
  await section.getByRole('combobox', { name: 'Security' }).waitFor()
  await section.getByLabel('Port').fill('2525')
  await section.getByRole('button', { name: 'Save', exact: true }).click()
  await section.getByRole('button', { name: 'Saved', exact: true }).waitFor()
  await load(() => page.reload(), '/server/email')
  section = await card('Mail server')
  await holds(section.getByRole('textbox', { name: 'Mail server' }), 'smtp.e2e.invalid', 'the mail server wasn’t kept')
  await holds(section.getByLabel('Port'), '2525', 'the port wasn’t kept')
  await section.getByText('Saved: Mail server password').waitFor()
  if (JSON.stringify((await api('GET', '/server/email')).body).includes('not a real password')) fail('the email settings reveal the password')

  step('Email: a test send (stubbed), sent and failed')
  const tests = []
  let answer = { ok: true, error: null }
  await page.route('**/api/v1/server/email/test', (route) => {
    tests.push(route.request().postDataJSON())
    return route.fulfill({ json: answer })
  })
  section = await card('Send a test')
  await section.getByLabel('Send a test to').fill('you@example.com')
  await section.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByText('Sent to you@example.com').waitFor()
  answer = { ok: false, error: 'connection refused' }
  await section.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByText('It wasn’t sent').waitFor()
  await page.getByText('connection refused').waitFor()
  if (tests.length !== 2 || tests[0].to !== 'you@example.com') fail(`the test sends: ${JSON.stringify(tests)}`)
  await page.screenshot({ path: `${out}/settings-email-${name}.png`, fullPage: true })

  // ── Connections ───────────────────────────────────────────────────────────
  step('Connections: a Sonarr address must be http(s)')
  await load(() => page.goto(server('/settings/connections')), '/integrations')
  section = await card('Sonarr')
  await section.getByLabel('Address').fill('ftp://192.168.1.10:8989')
  await section.getByLabel('API key').fill('e2e-fake-sonarr-key')
  await section.getByRole('button', { name: 'Connect Sonarr' }).click()
  await section.getByText('The address must start with http:// or https://.').waitFor()

  step('Connections: connected, kept after a reload, tested (stubbed), removed')
  await section.getByLabel('Address').fill('http://127.0.0.1:9')
  await section.getByRole('button', { name: 'Connect Sonarr' }).click()
  await page.getByRole('region', { name: 'Sonarr', exact: true }).getByText('Connected: import its titles any time.').waitFor()
  await load(() => page.reload(), '/integrations')
  section = await card('Sonarr')
  await section.getByText('Saved: Sonarr API key').waitFor()
  await holds(section.getByLabel('Address'), 'http://127.0.0.1:9', 'the Sonarr address wasn’t kept')
  await page.route('**/api/v1/integrations/*/test', (route) => route.fulfill({ json: { app: 'Sonarr 4.0.0', error: null } }))
  await section.getByRole('button', { name: 'Test', exact: true }).click()
  await section.getByText('Connected: Sonarr 4.0.0').waitFor()
  step('Connections: Override asks first, and Keep Lithium’s changes nothing')
  let overrides = 0
  page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/override') && overrides++)
  await section.getByRole('button', { name: 'Override from Sonarr…' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Replace Lithium’s data with Sonarr?' })
  await confirm.getByText('0 wanted shows will be replaced.').waitFor()
  if (!(await confirm.getByRole('button', { name: 'Erase and import' }).isDisabled())) fail('Erase and import is enabled before the name is typed')
  await confirm.getByLabel('Type Sonarr to confirm').fill('Sonar')
  if (!(await confirm.getByRole('button', { name: 'Erase and import' }).isDisabled())) fail('a name that differs enables Erase and import')
  await confirm.getByRole('button', { name: 'Keep Lithium’s' }).click()
  await confirm.waitFor({ state: 'detached' })
  if (overrides) fail('Keep Lithium’s sent an override')
  if ((await api('GET', '/integrations')).body.length !== 1) fail('the connection changed')
  await section.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('region', { name: 'Sonarr', exact: true }).getByText('Not connected').waitFor()
  if ((await api('GET', '/integrations')).body.length) fail('the connection is still there')

  // ── Download settings ─────────────────────────────────────────────────────
  step('Download settings: a relative folder and a missing watch folder are refused')
  await load(() => page.goto(server('/settings/downloads')), '/settings/downloads')
  const group = (title) => page.locator('details').filter({ has: page.locator('summary', { hasText: title }) })
  const openGroup = async (title) => {
    const details = group(title)
    if (!(await details.evaluate((d) => d.open))) await details.locator('summary').click()
    return details
  }
  let folders = await openGroup('Folders')
  const folder = await folders.getByLabel('Save downloads to').inputValue()
  if (!folder.startsWith('/')) fail(`the downloads folder is ${folder}`)
  await folders.getByLabel('Save downloads to').fill('relative/downloads')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await alert('The downloads folder must be an absolute path.').waitFor()
  await folders.getByLabel('Save downloads to').fill(folder)
  await folders.getByLabel('Watch folder').fill('/no/such/folder/e2e')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await alert('/no/such/folder/e2e isn’t a folder.').or(alert("/no/such/folder/e2e isn't a folder.")).waitFor()
  await folders.getByLabel('Watch folder').fill('')

  step('Download settings: saved and kept after a reload')
  await folders.getByLabel('Keep free space').fill('7')
  const sharing = await openGroup('Sharing')
  await sharing.getByRole('radio', { name: 'For a day' }).click()
  const speed = await openGroup('Speed and queue')
  await speed.getByLabel('Downloads at once').fill('4')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  // The button itself says it saved, keeps the focus (for a remote), then reads Save again.
  const savedButton = page.getByRole('button', { name: 'Saved', exact: true })
  await savedButton.waitFor()
  if (!(await savedButton.evaluate((b) => b === document.activeElement))) fail('the focus left the Save button')
  await savedButton.screenshot({ path: `${out}/settings-downloads-saved-${name}.png` })
  await page.getByRole('button', { name: 'Save', exact: true }).waitFor()
  await load(() => page.reload(), '/settings/downloads')
  await group('Folders').locator('summary').getByText(/keeps 7 GB free/).waitFor()
  await group('Sharing').locator('summary').getByText('For a day').waitFor()
  await group('Speed and queue').locator('summary').getByText(/^4 at once/).waitFor()
  folders = await openGroup('Folders')
  await holds(folders.getByLabel('Keep free space'), '7', 'the free space wasn’t kept')
  const settings = (await api('GET', '/settings/downloads')).body
  if (settings.max_active !== 4 || settings.seed_minutes !== 1440 || settings.seed_ratio !== 0 || settings.folder !== folder) fail(`downloads saved as ${JSON.stringify(settings)}`)
  await page.screenshot({ path: `${out}/settings-downloads-${name}.png`, fullPage: true })

  if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
  await browser.close()
  console.log(`✓ [${name}] server settings`)
}

for (const name of browsers) await run(name)
