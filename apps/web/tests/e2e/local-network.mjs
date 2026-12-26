// Android 17's local network permission, in the Android TV app: a fake `window.lithiumShell` (as
// MainActivity sets it) with a stand-in for LocalNetworkPlugin and NearbyPlugin, in Chrome, driven
// with the keys a remote sends. The server is at `localhost` (a home address); the same server under a
// made-up name (Chrome maps it to 127.0.0.1) stands for one on the internet.
// Usage: SERVER=localhost:18802 APP_URL=http://localhost:4173 USER_NAME=… USER_PASSWORD=… node tests/e2e/local-network.mjs
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const server = process.env.SERVER ?? 'localhost:18802'
const app = process.env.APP_URL ?? 'http://localhost:4173'
const port = server.split(':')[1]
const remote = `http://lithium.remote.test:${port}`
const health = await (await fetch(`http://${server}/api/v1/health`)).json()
const login = await (await fetch(`http://${server}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: process.env.USER_NAME, password: process.env.USER_PASSWORD }) })).json()
const step = (s) => console.log('•', s)
const fail = (m) => {
  throw new Error(m)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--host-resolver-rules=MAP lithium.remote.test 127.0.0.1'] })

/** A TV (or a phone) with the fake Android shell; `state` is the permission's, `servers` what's stored already. */
async function tv(state, servers = [], phone = false) {
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1920, height: 1080 }, hasTouch: phone })
  await context.addInitScript(
    ([state, servers, found, phone]) => {
      if (servers.length && !localStorage.getItem('lithium-servers')) localStorage.setItem('lithium-servers', JSON.stringify(servers))
      const listeners = []
      // What LocalNetworkPlugin answers; `picks` is what the person chooses in Android's dialog. Kept
      // across reloads, as the app keeps its permission.
      const ln = (window.__ln = JSON.parse(sessionStorage.getItem('ln') ?? 'null') ?? { state, picks: 'granted', requests: 0, settings: 0, started: false })
      ln.started = false
      const save = () => sessionStorage.setItem('ln', JSON.stringify(ln))
      window.__lnSet = (change) => save(Object.assign(ln, change))
      window.__lnChange = (next) => {
        window.__lnSet({ state: next })
        listeners.forEach((l) => l(next))
      }
      window.lithiumShell = {
        platform: 'android',
        tv: !phone,
        form: phone ? 'phone' : 'tv',
        localNetwork: {
          state: async () => ln.state,
          request: async () => {
            window.__lnSet({ requests: ln.requests + 1, state: ln.picks })
            return ln.state
          },
          openSettings: async () => window.__lnSet({ settings: ln.settings + 1 }),
          onChange: (l) => listeners.push(l),
        },
        nearby: {
          start: async () => void (ln.started = true),
          // Found only once looking started: the home server.
          state: async () => ({ device: 'Living room TV', apps: [], servers: ln.started ? [found] : [] }),
          setOffer: async () => {},
          answer: async () => false,
          onRequest: async () => () => {},
          onExpired: async () => () => {},
        },
      }
    },
    [state, servers, { name: health.server_name, url: `http://${server}`, key: health.public_key }, phone],
  )
  const page = await context.newPage()
  const errors = []
  // The app's other plugins (media session, back button) aren't in this stand-in.
  page.on('pageerror', (e) => !/plugin is not implemented on web/.test(e.message) && errors.push(e.message))
  return { context, page, errors, ln: () => page.evaluate(() => window.__ln) }
}

const explanation = (page) => page.getByRole('dialog', { name: 'Find your servers on this network' })
const focusedText = (page) => page.evaluate(() => document.activeElement?.textContent?.trim())

// ── First launch: nothing asks until the person looks for servers.
{
  const { context, page, errors, ln } = await tv('prompt')
  await page.goto(`${app}/`)
  step('first launch: the welcome screen asks nothing, and offers to look on this network')
  await page.getByRole('heading', { name: 'Welcome to Lithium' }).waitFor()
  await shown(page)
  const find = page.getByRole('button', { name: 'Find servers on this network' })
  await find.waitFor()
  if (await explanation(page).count()) fail('asked at first launch')
  if ((await ln()).started) fail('looked for devices before being allowed')

  step('choosing it explains first, with the focus on Continue')
  await find.focus()
  await page.keyboard.press('Enter')
  await explanation(page).waitFor()
  if ((await focusedText(page)) !== 'Continue') fail(`focus on "${await focusedText(page)}", not Continue`)
  await page.screenshot({ path: `${process.env.OUT ?? '.'}/local-network-explanation.png` })

  step('Back closes it as "Not now": Android isn’t asked, and the offer stays')
  await page.keyboard.press('Escape')
  await explanation(page).waitFor({ state: 'hidden' })
  await find.waitFor()
  if ((await ln()).requests !== 0) fail('Android was asked after Not now')

  step('Continue, then refused in Android’s dialog: the list says why')
  await page.evaluate(() => window.__lnSet({ picks: 'denied' }))
  await find.click()
  await explanation(page).waitFor()
  await page.keyboard.press('Enter')
  await page.getByText('Lithium may not look for servers on this network').waitFor()
  if ((await ln()).requests !== 1) fail('Android wasn’t asked once')

  step('a home address isn’t reached while refused')
  await page.getByRole('button', { name: /Connect to a server/ }).click()
  await page.getByRole('heading', { name: 'Where is your server?' }).waitFor()
  if (await explanation(page).count()) fail('explained again after a refusal')
  await page.getByLabel('Server address').fill(server)
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('alert').filter({ hasText: 'Lithium isn’t allowed to use this network.' }).waitFor()

  step('"Allow local network", allowed this time: the server at home is found, and connects')
  await page.evaluate(() => window.__lnSet({ picks: 'granted' }))
  await page.getByRole('button', { name: 'Allow local network' }).click()
  await page.getByRole('region', { name: 'Nearby' }).getByText(health.server_name).waitFor()
  if (!(await ln()).started) fail('nearby didn’t start once allowed')
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByRole('heading', { name: /^Sign in to / }).waitFor()
  await page.getByLabel('Username').fill(process.env.USER_NAME)
  await page.getByLabel('Password').fill(process.env.USER_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${app}/`)
  await shown(page)

  step('taken back in Android’s settings: Home says why, and asking again brings the server back')
  await page.evaluate(() => {
    window.__lnSet({ picks: 'granted' })
    window.__lnChange('denied')
  })
  await page.reload()
  const notice = page.getByRole('status').getByText(`Lithium isn’t allowed to reach ${health.server_name} on this network`)
  await notice.waitFor({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Allow local network' }).first().click()
  await notice.waitFor({ state: 'hidden', timeout: 20_000 })
  await shown(page)

  step('once Android no longer asks, the button opens its settings')
  await page.evaluate(() => window.__lnChange('blocked'))
  await page.reload()
  await notice.waitFor({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Open Android settings' }).first().click()
  await page.waitForFunction(() => window.__ln.settings === 1)
  if ((await focusedText(page)) !== 'Open Android settings') fail(`focus left the button, on "${await focusedText(page)}"`)
  await page.screenshot({ path: `${process.env.OUT ?? '.'}/local-network-blocked.png` })
  if (errors.length) fail('page errors:\n' + errors.join('\n'))
  await context.close()
}

// ── On a phone: the same explanation fits the screen, its buttons in reach.
{
  const { context, page, errors } = await tv('prompt', [], true)
  step('on a phone: the explanation fits the screen')
  await page.goto(`${app}/`)
  await page.getByRole('heading', { name: 'Welcome to Lithium' }).waitFor()
  await shown(page)
  await page.getByRole('button', { name: 'Find servers on this network' }).tap()
  await explanation(page).waitFor()
  const box = await explanation(page).boundingBox()
  if (!box || box.x < 0 || box.x + box.width > 390 || box.y < 0 || box.y + box.height > 844) fail(`explanation off screen: ${JSON.stringify(box)}`)
  for (const name of ['Continue', 'Not now']) {
    const b = await explanation(page).getByRole('button', { name }).boundingBox()
    if (!b || b.height < 36) fail(`${name} is too small to tap: ${JSON.stringify(b)}`)
  }
  await page.screenshot({ path: `${process.env.OUT ?? '.'}/local-network-explanation-phone.png` })
  if (errors.length) fail('page errors:\n' + errors.join('\n'))
  await context.close()
}

// ── A server on the internet only: nothing ever asks.
{
  const entry = { key: health.public_key, url: remote, name: health.server_name, token: login.token, user: null }
  const { context, page, errors, ln } = await tv('prompt', [entry])
  step('a server on the internet: Home loads, and nothing asks')
  await page.goto(`${app}/`)
  await shown(page)
  await page.waitForTimeout(1500)
  if (await explanation(page).count()) fail('asked for a server on the internet')
  if ((await ln()).requests !== 0) fail('Android was asked for a server on the internet')
  if (errors.length) fail('page errors:\n' + errors.join('\n'))
  await context.close()
}

await browser.close()
console.log('✓ the local network is asked for when needed, and its refusal explained')
