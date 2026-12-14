// Feedback from the app: the profile menu and the palette open it, issue fields are prefilled, keyboard only,
// errors keep the text, focus comes back. lithium.stream is intercepted: nothing is really sent.
// Usage: BASE_URL=http://localhost:18891 BROWSER=chrome|webkit OUT_DIR=… node tests/e2e/feedback.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const engine = process.env.BROWSER === 'webkit' ? 'webkit' : 'chrome'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• [${engine}] ${text}`)
const fail = (text) => {
  throw new Error(text)
}

const browser = engine === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.error(e.message))
  const sent = []
  let answer = { status: 200, body: { ok: true } }
  await page.route('https://lithium.stream/api/app-feedback', async (route) => {
    sent.push(JSON.parse(route.request().postData() ?? '{}'))
    await route.fulfill({ status: answer.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer.body) })
  })

  // One failed call, as a broken server would answer, for the report's failed calls.
  await page.route('**/api/v1/me/continue*', (route) => route.fulfill({ status: 500, contentType: 'application/json', headers: { 'x-request-id': 'req-e2e-500', 'access-control-expose-headers': 'x-request-id' }, body: '{"title":"boom"}' }))

  // The profile has an email, whatever the server says, for the prefilled email field.
  const withEmail = (user) => user && { ...user, email: 'alex@example.com' }
  await page.route('**/api/v1/me', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    await route.fulfill({ response, json: withEmail(await response.json()) })
  })
  await page.route('**/api/v1/auth/login', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    await route.fulfill({ response, json: { ...body, user: withEmail(body.user) } })
  })

  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  const menu = page.getByRole('button', { name: /profile, settings and servers/ })
  const dialog = page.getByRole('dialog')

  step('the profile menu opens "Request a feature" by keyboard; focus lands on the title')
  await menu.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Request a feature' }).waitFor()
  // Arrow to the item, then Enter, like a remote.
  for (let i = 0; i < 10 && !(await page.getByRole('menuitem', { name: 'Request a feature' }).evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await dialog.getByRole('heading', { name: 'Request a feature' }).waitFor()
  const title = dialog.getByLabel('Title')
  await page.waitForFunction(() => document.activeElement?.id === 'fb-title', null, { timeout: 2000 }).catch(() => fail('the title is not focused'))
  await page.screenshot({ path: `${out}/feedback-${engine}-feature.png` })

  step('a refusal keeps what was typed and says why')
  await page.keyboard.type('Lyrics while a song plays')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Show the words.')
  answer = { status: 429, body: { error: 'You sent several messages in a short time. Please try again later.' } }
  await dialog.getByRole('button', { name: 'Send' }).click()
  await dialog.getByRole('alert').filter({ hasText: 'try again later' }).waitFor()
  if ((await title.inputValue()) !== 'Lyrics while a song plays') fail('the title was lost')

  step('"Post it on GitHub" is on; sending reaches the endpoint and links to the issue it became')
  if (!(await dialog.getByRole('switch', { name: 'Post it on GitHub' }).isChecked())) fail('"Post it on GitHub" is not on by default')
  const issueUrl = 'https://github.com/Element-3-Labs/lithium/issues/42'
  answer = { status: 200, body: { ok: true, issue: { number: 42, url: issueUrl } } }
  await dialog.getByRole('button', { name: 'Send' }).click()
  await dialog.getByText('Thanks, it reached the team').waitFor()
  const last = sent.at(-1)
  if (last.kind !== 'feature' || last.title !== 'Lyrics while a song plays' || last.description !== 'Show the words.' || last.github !== true) fail(`unexpected message ${JSON.stringify(last)}`)
  if ((await dialog.getByRole('link', { name: 'Follow it on GitHub: #42' }).getAttribute('href')) !== issueUrl) fail('no link to the issue')
  await page.screenshot({ path: `${out}/feedback-${engine}-github.png` })

  step('Escape closes and focus returns to the menu button')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label')?.includes('profile, settings'), null, { timeout: 2000 }).catch(() => fail('focus did not return to the menu button'))

  step('the palette opens "Declare an issue", which asks neither where nor which version')
  const mod = await page.evaluate(() => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? 'Meta' : 'Control'))
  await page.keyboard.press(`${mod}+Shift+p`)
  const palette = page.getByRole('dialog', { name: 'Actions' })
  await palette.getByRole('combobox').fill('declare')
  await palette.getByRole('option', { name: /Declare an issue/ }).waitFor()
  await page.keyboard.press('Enter')
  await dialog.getByRole('heading', { name: 'Declare an issue' }).waitFor()
  await page.waitForFunction(() => document.activeElement?.id === 'fb-what', null, { timeout: 2000 }).catch(() => fail('"What happened?" is not focused'))
  if (await dialog.getByLabel('Where?').count()) fail('the dialog still asks where it happened')
  if (!(await dialog.getByText('No private data is published online.').isVisible())) fail('no notice that nothing private is published')
  if (!(await dialog.getByText(/the diagnostics are stored securely/).isVisible())) fail('the notice does not say the diagnostics are stored securely')
  if ((await dialog.locator('#fb-email').inputValue()) !== 'alex@example.com') fail('the email is not the profile’s')
  if (await dialog.getByLabel(/Version/).count()) fail('the dialog still asks for the version')
  await page.screenshot({ path: `${out}/feedback-${engine}-issue.png` })

  step('"See what\u2019s sent" shows the report, focusable, with the server\u2019s answer')
  await page.keyboard.type('Playback stops after a minute')
  await dialog.getByRole('button', { name: 'See what’s sent' }).click()
  const preview = dialog.getByLabel('Diagnostic report')
  await preview.focus()
  if (!(await preview.evaluate((el) => el === document.activeElement))) fail('the report is not focusable')
  await page.waitForFunction(() => document.getElementById('fb-report')?.textContent?.includes('"ffmpeg"'), null, { timeout: 10000 }).catch(() => fail('the server diagnostics never arrived'))
  await page.screenshot({ path: `${out}/feedback-${engine}-report.png` })

  step('an issue is sent with its platform, version and diagnostics')
  await dialog.getByRole('button', { name: 'Send' }).click()
  await dialog.getByText('Thanks, it reached the team').waitFor()
  const issue = sent.at(-1)
  if (issue.kind !== 'issue' || issue.platform !== 'Web browser' || !/^\d+\.\d+\.\d+/.test(issue.version) || issue.what !== 'Playback stops after a minute') fail(`unexpected issue ${JSON.stringify(issue)}`)
  const d = issue.diagnostics
  if (!d) fail('no diagnostics sent')
  if (d.app.version !== issue.version || d.app.platform !== 'Web browser') fail(`app: ${JSON.stringify(d.app)}`)
  const server = d.servers[0]
  if (!server?.diagnostics?.version || !Array.isArray(server.diagnostics.admin?.logs)) fail(`server: ${JSON.stringify(server)}`)
  if (JSON.stringify(d).includes('token')) fail('the report mentions a token')
  if (!d.timeline.some((e) => e.type === 'click' && e.name === 'Request a feature')) fail('the menu click is not in the timeline')
  if (!d.timeline.some((e) => e.type === 'page')) fail('no page in the timeline')
  const failed = d.errors.requests.find((r) => r.path === '/api/v1/me/continue')
  if (failed?.status !== 500 || failed.requestId !== 'req-e2e-500') fail(`failed call: ${JSON.stringify(d.errors.requests)}`)
  if (!d.toasts || !d.device?.capabilities) fail('no toasts or capabilities')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })

  step('with "Include diagnostics" and "Post it on GitHub" off (Space), only the text is sent, to the team alone')
  answer = { status: 200, body: { ok: true } }
  await page.keyboard.press(`${mod}+Shift+p`)
  await palette.getByRole('combobox').fill('declare')
  // Clicked: Enter can come before the list has picked the option (seen on slow CI runners).
  await palette.getByRole('option', { name: /Declare an issue/ }).click()
  await dialog.getByRole('heading', { name: 'Declare an issue' }).waitFor()
  await page.keyboard.type('Second issue')
  await dialog.getByRole('switch', { name: 'Include diagnostics' }).click()
  const github = dialog.getByRole('switch', { name: 'Post it on GitHub' })
  if (!(await github.isChecked())) fail('"Post it on GitHub" is not back on when the dialog reopens')
  await github.focus()
  await page.keyboard.press('Space')
  if (await github.isChecked()) fail('Space did not switch "Post it on GitHub" off')
  await dialog.getByText('Only the team will see it.').waitFor()
  await dialog.getByRole('button', { name: 'Send' }).click()
  await dialog.getByText('Thanks, it reached the team').waitFor()
  if ('diagnostics' in sent.at(-1)) fail('diagnostics sent although switched off')
  if (sent.at(-1).github !== false) fail('github not false although switched off')
  if (await dialog.getByRole('link', { name: /Follow it on GitHub/ }).count()) fail('a GitHub link shown without an issue')
  if (sent.at(-1).platform !== 'Web browser' || !sent.at(-1).version) fail('platform and version not sent without diagnostics')

  console.log(`✓ [${engine}] feedback`)
} finally {
  await browser.close()
}
