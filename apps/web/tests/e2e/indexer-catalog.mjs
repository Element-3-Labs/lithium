// Sites from definitions: Alex opens Add a site, is asked for a definitions link first, pastes the
// one this script serves, finds the synthetic HTML site, sees its settings (a select and a note),
// adds and tests it, then finds its release with Try a search. An unsupported site (a captcha at
// sign-in) is listed but can't be chosen. Then the sources themselves: a second one added (the same
// link twice is refused), changed, one that can't be read says so, and both removed; the added site stays. Everything is synthetic, from crates/lithium-server/tests/fixtures/cardigann.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/indexer-catalog.mjs
// The server has an `alex` / "a long password" owner.
import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

const fixtures = new URL('../../../../crates/lithium-server/tests/fixtures/cardigann/', import.meta.url)
const html = readFileSync(new URL('html-site.yml', fixtures), 'utf8')
const captcha = readFileSync(new URL('signin-site.yml', fixtures), 'utf8')
  .replace('id: examplesignin', 'id: examplecaptcha')
  .replace('name: Example Sign-in', 'name: Example Captcha')
  .replace('  method: form\n', '  method: form\n  captcha:\n    type: image\n')
const FILES = { 'html-site.yml': html, 'captcha.yml': captcha }

const RESULTS = `<table class="results"><tr><th>Name</th></tr>
<tr><td><a href="/browse?cat=2">HD</a></td><td><a class="title" href="/t/1">The.Matrix.1999.1080p.BluRay.x264-E2E</a></td>
<td><a href="magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&amp;dn=m">m</a></td><td class="size">8 GB</td>
<td class="seeders">42</td><td class="leechers">3</td><td class="added">2024-03-05 07:08</td></tr></table>`

/** The definitions folder (GitHub's listing format) and the synthetic site, on a free port. */
// `limits` makes the site answer 429, as a site that rations its traffic; `asked` counts its searches.
const stub = { limits: false, asked: 0 }
function mock() {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://x')
    const origin = `http://127.0.0.1:${server.address().port}`
    if (pathname === '/defs/') {
      response.setHeader('content-type', 'application/json')
      return response.end(JSON.stringify(Object.keys(FILES).map((name) => ({ name, sha: name, download_url: `${origin}/defs/${name}` }))))
    }
    // A second folder, with one site of its own.
    if (pathname === '/more/') {
      response.setHeader('content-type', 'application/json')
      return response.end(JSON.stringify([{ name: 'other.yml', sha: 'other', download_url: `${origin}/more/other.yml` }]))
    }
    if (pathname === '/more/other.yml') return response.end(html.replace('id: examplehtml', 'id: exampleother').replace('name: Example HTML', 'name: Example Other'))
    if (pathname.startsWith('/defs/')) return response.end(FILES[pathname.slice(6)] ?? '')
    if (pathname === '/search.php') {
      stub.asked++
      if (stub.limits) response.statusCode = 429
      return response.end(stub.limits ? 'Too many requests' : RESULTS)
    }
    response.statusCode = 404
    response.end()
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })))
}

async function api(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  })
  if (!response.ok && response.status !== 404) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
  return response.status === 204 ? null : response.json().catch(() => null)
}

async function run(name, site) {
  let current = ''
  const step = (text) => console.log(`• [${name}] ${(current = text)}`)
  const { token } = await api('/auth/login', { method: 'POST', body: { username: 'alex', password: 'a long password' } })
  // A clean start: no source and no site from an earlier run.
  for (const indexer of await api('/indexers', { token })) {
    if (indexer.kind === 'cardigann') await api(`/indexers/${indexer.id}`, { method: 'DELETE', token })
  }
  for (const source of (await api('/indexers/sources', { token })).sources) await api(`/indexers/sources/${source.id}`, { method: 'DELETE', token })
  const { public_key: key } = await api('/health')

  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(`${current}: ${e.message}`))
  try {
    step('sign in')
    await page.goto(`${base}/login`)
    await page.getByLabel('Username').fill('alex')
    await page.getByLabel('Password').fill('a long password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL(`${base}/`)
    await shown(page)

    step('Add a site asks for the definitions link first')
    await page.goto(`${base}/server/${key}/settings/indexers`)
    await page.getByRole('button', { name: 'Add a site' }).click()
    const adding = page.getByRole('region', { name: 'Add a site' })
    await adding.getByLabel('Add a source').fill(`${site}/defs/`)
    await adding.getByRole('button', { name: 'Add', exact: true }).click()

    step('the list shows both sites; the unsupported one says why and can’t be chosen')
    const sites = adding.getByRole('list', { name: 'Sites' })
    await sites.waitFor({ timeout: 15_000 })
    const blocked = sites.getByRole('button', { name: /Example Captcha/ })
    await blocked.getByText(/captcha/).waitFor()
    if (!(await blocked.isDisabled())) throw new Error('an unsupported site should not be choosable')
    await page.screenshot({ path: `${out}/indexer-catalog-${name}-list.png` })

    step('the list closes when the focus leaves the picker or on Escape, and opens again with the field')
    await adding.getByText('Add a site').first().click()
    await sites.waitFor({ state: 'detached' })
    await adding.getByLabel('Find a site').focus()
    await sites.waitFor()
    await page.keyboard.press('Escape')
    await sites.waitFor({ state: 'detached' })
    await adding.getByLabel('Find a site').click()
    await sites.waitFor()

    step('find the HTML site and choose it with the keyboard')
    await adding.getByLabel('Find a site').fill('html')
    await sites.getByRole('button', { name: /Example HTML/ }).focus()
    await page.keyboard.press('Enter')
    const form = page.getByRole('region', { name: 'Add Example HTML' })
    await form.getByText('A synthetic site.').waitFor()
    await form.getByLabel('Sort by').waitFor()
    await page.screenshot({ path: `${out}/indexer-catalog-${name}-settings.png` })

    step('add and test it (its address points at this script)')
    // The definition's own link is a made-up host: point the site at the mock through the API, as an admin would pick a mirror.
    await form.getByRole('button', { name: 'Add and test' }).click()
    await page.getByText(/Example HTML/).first().waitFor()
    const [added] = (await api('/indexers', { token })).filter((i) => i.kind === 'cardigann')
    await api(`/indexers/${added.id}`, { method: 'PATCH', token, body: { settings: { sitelink: `${site}/` } } })
    await page.reload()
    const row = page.getByRole('listitem').filter({ hasText: 'Example HTML' })
    await row.getByText('· Site').waitFor()
    await row.getByRole('button', { name: 'Test' }).click()
    await page.getByText('Example HTML works.').waitFor()

    step('Edit opens in a dialog, with its language; Escape closes it')
    await row.getByRole('button', { name: 'Edit Example HTML' }).click()
    const editing = page.getByRole('dialog', { name: 'Edit Example HTML' })
    await editing.getByLabel('Language of untagged releases').waitFor()
    await page.screenshot({ path: `${out}/indexer-catalog-${name}-edit.png` })
    await page.keyboard.press('Escape')
    await editing.waitFor({ state: 'detached' })

    step('a search finds its release')
    // The search is in its own card, closed at first.
    await page.getByRole('button', { name: /See what your indexers find/ }).click()
    await page.getByLabel('Try a search').fill('matrix')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByText('The.Matrix.1999.1080p.BluRay.x264-E2E').waitFor()
    await page.screenshot({ path: `${out}/indexer-catalog-${name}-search.png` })

    step('a site that limits its traffic rests from the server, not from a person')
    // Each search has its own words: the same words again aren't asked twice.
    stub.limits = true
    await page.getByLabel('Try a search').fill('the matrix')
    const limited = page.waitForResponse((r) => r.url().includes('/releases/search'))
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await limited
    await page.reload()
    await row.getByText(/Resting: searches by the server resume at .+ Your own searches still go through\./).waitFor()
    const before = stub.asked
    await page.getByRole('button', { name: /See what your indexers find/ }).click()
    await page.getByLabel('Try a search').fill('neo')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    for (let i = 0; stub.asked === before && i < 100; i++) await page.waitForTimeout(100)
    if (stub.asked === before) throw new Error('a person\'s search did not reach the resting site')
    stub.limits = false
    await page.getByLabel('Try a search').fill('trinity')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByText('The.Matrix.1999.1080p.BluRay.x264-E2E').waitFor()
    await page.reload()
    await row.getByText(/Resting:/).waitFor({ state: 'detached' })

    step('the sources: the first one is listed, with its sites')
    await page.getByRole('button', { name: /Site definitions/ }).click()
    const sources = page.getByRole('list', { name: 'Sources' })
    const first = sources.getByRole('listitem').filter({ hasText: `${site}/defs/` })
    await first.getByText(/^2 sites, checked/).waitFor()

    step('something that is not a link, and the same link again, are refused')
    const add = async (url) => {
      await page.getByLabel('Add a source').fill(url)
      await page.getByRole('button', { name: 'Add', exact: true }).click()
    }
    await add('ftp://example.org/defs')
    await page.getByRole('alert').getByText(/Enter a link/).waitFor()
    await add(`${site}/defs/`)
    await page.getByRole('alert').getByText(/already in the list/).waitFor()

    step('a second source that can’t be read says so, and the first keeps its sites')
    await add(`${site}/missing/`)
    const second = sources.getByRole('listitem').nth(1)
    await second.getByText(/Couldn’t refresh/).waitFor({ timeout: 15_000 })
    await first.getByText(/^2 sites, checked/).waitFor()
    await page.screenshot({ path: `${out}/indexer-catalog-${name}-sources.png` })

    step('Edit changes its link, and its site joins the list of sites')
    await second.getByRole('button', { name: /^Edit/ }).click()
    const changing = page.getByRole('dialog', { name: 'Edit the source' })
    await changing.getByLabel('Link or folder').fill(`${site}/more/`)
    await page.screenshot({ path: `${out}/indexer-catalog-${name}-source-edit.png` })
    await changing.getByRole('button', { name: 'Save' }).click()
    await changing.waitFor({ state: 'detached' })
    await second.getByText(/^1 site, checked/).waitFor({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Add a site' }).click()
    await sites.getByRole('button', { name: /Example Other/ }).waitFor()
    await sites.getByRole('button', { name: /Example HTML/ }).waitFor()

    step('Remove asks first; its sites leave the list, the one added stays and works')
    const remove = async (row) => {
      await row.getByRole('button', { name: /^Remove/ }).click()
      await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
    }
    await first.getByRole('button', { name: /^Remove/ }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep it' }).click()
    await first.waitFor()
    await remove(first)
    await first.waitFor({ state: 'detached' })
    await adding.getByLabel('Find a site').click()
    await sites.getByRole('button', { name: /Example HTML/ }).waitFor({ state: 'detached' })
    await sites.getByRole('button', { name: /Example Other/ }).waitFor()
    await remove(sources.getByRole('listitem').first())
    await sources.waitFor({ state: 'detached' })
    await row.getByRole('button', { name: 'Test' }).click()
    await page.getByText('Example HTML works.').last().waitFor()
  } catch (e) {
    await page.screenshot({ path: `${out}/indexer-catalog-${name}-failed-step.png` })
    throw new Error(`[${name}] ${current}: ${e.message}`)
  } finally {
    await browser.close()
  }
  if (errors.length) throw new Error(`[${name}] page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] indexer catalog`)
}

const { server, url } = await mock()
try {
  for (const name of browsers) await run(name, url)
} finally {
  server.close()
}
