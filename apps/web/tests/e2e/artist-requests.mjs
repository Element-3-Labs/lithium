// Artist requests: someone asks for an artist from Requests; their page says it's asked for; the admin
// accepts it for new albums only, and the artist is followed.
// Usage: BASE_URL=http://localhost:18802 MUSICBRAINZ_PORT=<the server's MusicBrainz> OUT_DIR=… node tests/e2e/artist-requests.mjs
// The server has an `alex` owner and a Music library. MusicBrainz is a stand-in, served here for the
// server and routed in the browser for the artist's page. Chrome only.
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

// Justice, found by name and by id (a real MusicBrainz-shaped id: the artist page checks it); no albums.
const JUSTICE = { id: 'e2e0e2e0-0000-4000-8000-000000000001', name: 'Justice', score: 100, disambiguation: 'French electronic duo', 'life-span': { begin: '2003' } }
/** MusicBrainz's answer to `url`, the server's and the browser's alike. */
function musicbrainzAnswer(url) {
  const path = url.pathname.replace(/^\/ws\/2/, '')
  if (path === '/artist') return [200, { artists: (url.searchParams.get('query') ?? '').includes('Justice') ? [JUSTICE] : [] }]
  if (path === `/artist/${JUSTICE.id}`) return [200, JUSTICE]
  if (path === '/release-group') return [200, { 'release-groups': [] }]
  return [404, {}]
}
const musicbrainz = createServer((request, response) => {
  const [status, body] = musicbrainzAnswer(new URL(request.url, 'http://musicbrainz'))
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
})
await new Promise((ok) => musicbrainz.listen(Number(process.env.MUSICBRAINZ_PORT), '127.0.0.1', ok))

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []

async function signIn(context, username) {
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  return page
}

try {
  const admin = await signIn(await browser.newContext({ viewport: { width: 1440, height: 900 } }), 'alex')
  const created = await admin.request.post(`${base}/api/v1/users`, { data: { username: 'remi', display_name: 'Rémi', password: 'a long password', role: 'user' } })
  if (!created.ok()) throw new Error(`user not created: ${created.status()}`)

  const remiContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await remiContext.route('https://musicbrainz.org/ws/2/**', (route) => {
    const [status, body] = musicbrainzAnswer(new URL(route.request().url()))
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await remiContext.route('https://coverartarchive.org/**', (route) => route.fulfill({ status: 404, body: '' }))
  const remi = await signIn(remiContext, 'remi')

  step('Rémi looks for an artist on Requests')
  await remi.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Requests' }).click()
  await remi.getByRole('navigation', { name: 'Kind' }).getByRole('button', { name: 'Artists' }).click()
  await remi.getByLabel('Artist’s name').fill('Justice')
  await remi.getByRole('button', { name: 'Search', exact: true }).click()
  const result = remi.getByRole('button', { name: /^Justice/ }).first()
  await result.waitFor({ timeout: 20_000 })
  await remi.getByText('French electronic duo').waitFor()
  await remi.screenshot({ path: `${out}/artist-requests-search.png` })

  step('he asks for them')
  await result.click()
  await remi.getByRole('dialog').getByRole('heading', { name: 'Request to add Justice' }).waitFor()
  await remi.getByLabel(/Message/).fill('All their albums, please')
  await remi.getByRole('button', { name: 'Send my request' }).click()
  await remi.getByText('Waiting for an answer').waitFor()
  await remi.screenshot({ path: `${out}/artist-requests-mine.png` })

  step("the artist's page says it's asked for")
  await remi.goto(`${base}/title/mb-${JUSTICE.id}`)
  await remi.getByRole('heading', { name: 'Justice', level: 1 }).waitFor({ timeout: 20_000 })
  await remi.getByText('Waiting for an answer').waitFor()
  if (await remi.getByRole('button', { name: 'Request to add' }).count()) throw new Error('asked twice is offered')

  step('the admin accepts it, for new albums only')
  await admin.getByRole('button', { name: /profile, settings and servers/ }).click()
  await admin.getByRole('menuitem').and(admin.locator('[href^="/server/"]')).first().click()
  const sections = admin.getByRole('navigation', { name: 'Server sections' })
  await sections.getByRole('link', { name: /Requests\s*1 waiting/ }).click()
  await admin.getByText('“All their albums, please”').waitFor()
  await admin.getByText(/^Artist/).first().waitFor()
  await admin.getByRole('button', { name: 'Accept…' }).click()
  const dialog = admin.getByRole('dialog')
  await dialog.getByText(/Their albums go on the wanted list for Rémi/).waitFor()
  await dialog.getByLabel('Albums to get').click()
  await admin.getByRole('option', { name: 'Only new albums, from now on' }).click()
  await admin.screenshot({ path: `${out}/artist-requests-accept.png` })
  await dialog.getByRole('button', { name: 'Accept' }).click()
  await admin.getByRole('heading', { name: 'Answered' }).waitFor()
  const followed = await (await admin.request.get(`${base}/api/v1/monitored-artists`)).json()
  const justice = followed.find((a) => a.mbid === JUSTICE.id)
  if (justice?.monitor !== 'future') throw new Error(`followed: ${JSON.stringify(followed)}`)

  step('Rémi sees it accepted (live)')
  await remi.goto(`${base}/requests`)
  await remi.getByText('Accepted, looking for it').waitFor()

  if (errors.length) throw new Error(errors.join('\n'))
  console.log('✓ artist-requests')
} finally {
  await browser.close()
  musicbrainz.close()
}
