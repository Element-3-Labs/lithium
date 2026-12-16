// Linked servers: Den's admin shares its "Films" with Alex's server; Alex shows them in Movies; Sam,
// who has no account on Den, finds Den's film in Movies, plays it, and his progress stays home.
// Usage: HOME_URL=… FRIEND_URL=… OUT_DIR=… node tests/e2e/linked-servers.mjs (run.mjs prepares both).
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const HOME = process.env.HOME_URL ?? 'http://localhost:18802'
const FRIEND = process.env.FRIEND_URL ?? 'http://localhost:18801'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const password = 'a long password'
const step = (name) => console.log(`• ${name}`)
const keyOf = async (url) => (await (await fetch(`${url}/api/v1/health`)).json()).public_key

const tokenOf = async (username) => {
  const login = await fetch(`${HOME}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
  return (await login.json()).token
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
async function signIn(url, username) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${url}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${url}/`)
  await shown(page)
  return page
}

try {
  step('Den’s admin makes a link code for its Films, two streams at once')
  const den = await signIn(FRIEND, 'alex')
  await den.goto(`${FRIEND}/server/${encodeURIComponent(await keyOf(FRIEND))}/settings/linked`)
  await den.getByRole('button', { name: 'Share with a server' }).click()
  if (!(await den.getByRole('checkbox', { name: 'Films' }).isChecked())) throw new Error('Films is not offered checked')
  await den.getByRole('button', { name: 'Make a link code' }).click()
  const codeField = den.getByLabel('Send this code to the other server’s admin')
  await codeField.waitFor()
  const code = await codeField.inputValue()
  if (!code.startsWith('lithium://link/')) throw new Error(`not a link code: ${code}`)
  await den.screenshot({ path: `${out}/linked-code.png` })

  step('Alex pastes it on his server and shows Den’s Films in Movies')
  const alex = await signIn(HOME, 'alex')
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}/settings/linked`)
  await alex.getByLabel('Link code from the other server').fill(code)
  await alex.getByRole('button', { name: 'Link', exact: true }).click()
  // Linking dials Den over the internet's discovery: allow it time.
  const place = alex.getByRole('combobox', { name: 'Where Films shows' })
  await place.waitFor({ timeout: 60_000 })
  await place.click()
  // The copy is held as soon as it runs, so its progress can be looked at.
  const admin = await tokenOf('alex')
  const jobs = async (path = '', method = 'GET') => {
    const answer = await fetch(`${HOME}/api/v1/activity${path}`, { method, headers: { authorization: `Bearer ${admin}` } })
    return method === 'GET' ? answer.json() : answer.ok
  }
  const holding = (async () => {
    for (let i = 0; i < 3000; i++) {
      const job = (await jobs()).jobs.find((j) => j.id.startsWith('linked:'))
      if (job && (await jobs(`/${encodeURIComponent(job.id)}/pause`, 'POST'))) return job
      await new Promise((r) => setTimeout(r, 10))
    }
    throw new Error('no job for the copy')
  })()
  await alex.getByRole('option', { name: 'In Movies' }).click()
  const job = await holding
  if (job.name !== 'Copying from Den') throw new Error(`the job is named ${job.name}`)
  await alex.getByText('61 titles here').waitFor({ timeout: 60_000 })

  step('the library’s tooltip counts the posters left, and from where')
  const row = alex.getByRole('navigation').getByRole('link', { name: /^Movies/ }).first()
  const spinner = row.locator('svg.animate-spin')
  await spinner.waitFor()
  await spinner.locator('..').hover()
  const tooltip = alex.getByRole('tooltip').getByText(/^Getting posters from Den: \d+ titles? left|^Getting posters from Den: \d+ titles? ·/)
  await tooltip.first().waitFor({ state: 'attached' })
  await alex.screenshot({ path: `${out}/linked-tooltip.png` })

  step('resumed from the Jobs page, a pill shows the job until every poster is in')
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}/jobs`)
  await alex.getByText('Copying from Den').first().waitFor()
  const pill = alex.getByRole('link', { name: /^Copying from Den.*: open Jobs$/ })
  const seen = pill.waitFor({ timeout: 30_000 })
  await alex.getByRole('button', { name: /^Resume/ }).first().click()
  await seen
  await alex.screenshot({ path: `${out}/linked-pill.png` })
  await pill.waitFor({ state: 'detached', timeout: 60_000 })
  // Nobody opened Movies: the posters came by themselves.
  const run = (await jobs()).finished.find((j) => j.id === job.id)
  if (run?.outcome !== 'done' || run.left !== 0 || run.done < 61) throw new Error(`the copy ended ${JSON.stringify(run)}`)
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}/settings/linked`)
  await alex.getByText('61 titles here').waitFor()
  await alex.screenshot({ path: `${out}/linked-placed.png` })

  step('Den sees the link, and nothing plays yet')
  await den.reload()
  await den.getByText('Nothing playing').waitFor()

  step('each server’s overview shows the link and its state; a name opens Linked servers')
  await alex.goto(`${HOME}/server/${encodeURIComponent(await keyOf(HOME))}`)
  const alexLinks = alex.getByRole('region', { name: 'Linked servers' })
  await alexLinks.getByText('61 titles from 1 library').waitFor()
  await alexLinks.getByText(/^Linked · checked /).waitFor()
  await alexLinks.screenshot({ path: `${out}/linked-overview.png` })
  await alexLinks.getByRole('link').first().click()
  await alex.waitForURL(/\/settings\/linked$/)
  await den.goto(`${FRIEND}/server/${encodeURIComponent(await keyOf(FRIEND))}`)
  const denLinks = den.getByRole('region', { name: 'Linked servers' })
  await denLinks.getByText('Linked to this server').waitFor()
  await denLinks.getByText('Nothing playing').waitFor()
  await denLinks.getByText('Sees 1 library').waitFor()
  await den.goto(`${FRIEND}/server/${encodeURIComponent(await keyOf(FRIEND))}/settings/linked`)

  step('Sam finds Den’s film in Movies and plays it')
  const sam = await signIn(HOME, 'sam')
  const relayed = []
  sam.on('request', (r) => r.url().includes('/api/v1/linked-servers/') && relayed.push(r.url()))
  await sam.getByRole('link', { name: /^Movies/ }).first().click()
  await sam.getByText(/^\d+ items$/).waitFor()
  await sam.screenshot({ path: `${out}/linked-movies.png` })
  await sam.getByRole('link', { name: /Dusk/ }).filter({ visible: true }).first().click()

  step('Dusk shows Den’s own poster, fetched from Den, with no match on this server')
  const cover = sam.getByRole('main').getByRole('img', { name: 'Dusk' }).first()
  await cover.waitFor()
  await sam.waitForFunction((img) => img.complete && img.naturalWidth > 0, await cover.elementHandle(), { timeout: 30_000 })
  await sam.getByRole('main').getByRole('button', { name: /^Play\b/ }).first().click()
  await sam.locator('video').waitFor({ timeout: 30_000 })
  await sam.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 3, null, { timeout: 60_000 })
  // Den has no direct address: the stream comes through Alex's server.
  if (!relayed.length) throw new Error('the stream did not come through the home server’s relay')
  await sam.screenshot({ path: `${out}/linked-playing.png` })

  step('Den shows one stream playing, and not who plays it')
  await den.reload()
  await den.getByText('1 playing now').waitFor({ timeout: 20_000 })
  if (await den.getByText('Sam').count()) throw new Error('Den sees who plays')
  await sam.keyboard.press('Escape')

  step('Sam’s progress is on his own server')
  const token = await tokenOf('sam')
  let continuing = []
  for (let i = 0; i < 20 && !continuing.some((t) => /Dusk/.test(t.title)); i++) {
    await new Promise((r) => setTimeout(r, 500))
    continuing = await (await fetch(`${HOME}/api/v1/me/continue`, { headers: { authorization: `Bearer ${token}` } })).json()
  }
  if (!continuing.some((t) => /Dusk/.test(t.title))) throw new Error('no progress for Dusk on the home server')

  step('the title says where it plays from')
  await sam.getByRole('button', { name: 'More ways to play' }).click()
  await sam.getByRole('menuitem', { name: /^Play from Den/ }).waitFor()
  await sam.keyboard.press('Escape')

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('linked-servers: ok')
} finally {
  await browser.close()
}
