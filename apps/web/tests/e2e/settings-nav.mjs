// Settings and server settings with the arrow keys only: their pages are in one list on the left, in
// groups closed at first but for the page shown's. Down walks it, OK opens a page and focus stays in the list, Right enters the page,
// Left comes back to the row of the page shown, then to the sidebar. A page opened from elsewhere
// starts on its content. At 1440 px, in TV mode and at a tablet's width.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/settings-nav.mjs (an `alex` / "a long password" owner)
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

const VIEWS = [
  { view: 'desktop', width: 1440, height: 900, query: '' },
  { view: 'tv', width: 1920, height: 1080, query: '?tv=1' },
  { view: 'small', width: 1024, height: 700, query: '' },
  { view: 'tablet', width: 820, height: 1180, query: '' },
]

async function run(name, { view, width, height, query }) {
  const step = (text) => console.log(`• [${name} ${view}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width, height } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login${query}`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((url) => url.pathname === '/')
  await shown(page)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key

  const focused = () =>
    page.evaluate(() => {
      const a = document.activeElement
      const box = a.getBoundingClientRect()
      return {
        label: (a.getAttribute('aria-label') || a.textContent || '').trim(),
        list: !!a.closest('[data-nav-pages]'),
        side: !!a.closest('[data-nav-side]'),
        page: !!a.closest('[data-nav-pages] + div'),
        seen: box.top >= 0 && box.bottom <= innerHeight,
        // Inside the row: outside, the next row's background covers it.
        ring: getComputedStyle(a).outlineStyle === 'solid' && getComputedStyle(a).outlineOffset === '-3px',
      }
    })
  const expectFocus = async (what, test) => {
    for (let i = 0; i < 50; i++) {
      if (test(await focused())) return
      await page.waitForTimeout(100)
    }
    throw new Error(`${what}: focus is on ${JSON.stringify(await focused())}`)
  }
  const press = async (k) => {
    await page.keyboard.press(k)
    await page.waitForTimeout(120)
  }
  /** Walks the list with `key` to `label`. */
  const walk = async (label, key = 'ArrowDown') => {
    for (let i = 0; i < 40 && (await focused()).label !== label; i++) await press(key)
  }
  /** Walks down the list to `label` (opening its `group` on the way), opens it, and checks focus stays on its row, in view. */
  const open = async (label, path, group) => {
    if (group) {
      await walk(group)
      await expectFocus(`Down reaches ${group}`, (f) => f.list && f.label === group && f.seen)
      if ((await page.evaluate(() => document.activeElement.getAttribute('aria-expanded'))) === 'false') await press('Enter')
    }
    await walk(label)
    await expectFocus(`Down reaches ${label}`, (f) => f.list && f.label === label && f.seen && f.ring)
    await page.screenshot({ path: `${out}/settings-nav-${name}-${view}-ring.png` })
    await press('Enter')
    await page.waitForURL((url) => url.pathname.endsWith(path))
    await shown(page)
    await expectFocus(`${label} opened, its row keeps focus`, (f) => f.list && f.label === label && f.seen)
    await page.locator('[data-nav-pages] [aria-current="page"]', { hasText: label }).waitFor()
  }
  /** Nothing of the page is wider than the window. */
  const fits = async (where) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (over > 0) throw new Error(`${where} is ${over} px wider than the window`)
  }

  step('your settings: a page opened by its address starts on its content')
  await page.goto(`${base}/settings/playback${query}`)
  await shown(page)
  await press('ArrowDown')
  await expectFocus('the page has focus', (f) => f.page)
  await press('ArrowLeft')
  for (let i = 0; i < 5 && !(await focused()).list; i++) await press('ArrowLeft')
  await expectFocus('Left comes to its row', (f) => f.list && f.label === 'Playback')

  step('Down and OK go from page to page; Right enters, Left comes back, then leaves for the sidebar')
  await open('Devices', '/settings/devices')
  await open('Servers', '/settings/servers', 'Connections')
  await walk('You', 'ArrowUp')
  await press('Enter')
  await press('ArrowDown')
  await walk('Watch history')
  await expectFocus('Up walks back to another group, which OK opens', (f) => f.list && f.label === 'Watch history')
  await press('ArrowLeft')
  if (width >= 1024) await expectFocus('Left leaves for the sidebar', (f) => f.side)
  await page.goto(`${base}/settings/appearance${query}`)
  await shown(page)
  await page.screenshot({ path: `${out}/settings-nav-${name}-${view}-appearance.png` })
  await fits('Appearance')

  step('OK on a group’s name closes it; closed after a reload, it stands for its page; OK opens it again')
  const app = page.getByRole('navigation', { name: 'Settings sections' }).getByRole('group', { name: 'App' })
  await app.getByRole('button', { name: 'App' }).focus()
  await press('Enter')
  await app.getByRole('link').first().waitFor({ state: 'detached' })
  await page.reload()
  await shown(page)
  await app.getByRole('button', { name: 'App', expanded: false }).waitFor()
  if (await app.getByRole('link').count()) throw new Error('the closed group shows its pages after a reload')
  await page.screenshot({ path: `${out}/settings-nav-${name}-${view}-closed.png` })
  await press('ArrowDown')
  await expectFocus('the page has focus', (f) => f.page)
  for (let i = 0; i < 5 && !(await focused()).list; i++) await press('ArrowLeft')
  await expectFocus('Left comes to the closed group of the page shown', (f) => f.list && f.label === 'App')
  await press('Enter')
  await app.getByRole('link', { name: 'Appearance' }).waitFor()
  await expectFocus('focus stays on the group', (f) => f.list && f.label === 'App')

  step('the server: the same list, its groups closed, down to its last page')
  await page.goto(`${base}/server/${encodeURIComponent(key)}${query}`)
  await shown(page)
  await page.screenshot({ path: `${out}/settings-nav-${name}-${view}-overview.png` })
  await fits('Overview')
  const server = page.getByRole('navigation', { name: 'Server sections' })
  if ((await server.getByRole('button', { expanded: false }).count()) !== 4) throw new Error('the server’s groups don’t start closed')
  await page.locator('[data-nav-pages] [aria-current="page"]').focus()
  await open('Jobs', '/jobs')
  await press('ArrowRight')
  await expectFocus('Right enters the page', (f) => f.page)
  await press('ArrowLeft')
  await expectFocus('Left comes back to its row', (f) => f.list && f.label === 'Jobs')
  for (const [label, path, group] of [
    ['Posters and info', '/settings/metadata', 'Library settings'],
    ['Optimized versions', '/settings/optimized'],
    ['Users', '/users', 'People'],
    ['Connections', '/settings/connections', 'Server'],
    ['Logs', '/logs'],
  ]) {
    await open(label, path, group)
    await fits(label)
    await page.screenshot({ path: `${out}/settings-nav-${name}-${view}-${path.split('/').at(-1)}.png` })
  }

  step('Back returns to the page before, on its row')
  await page.goBack()
  await page.waitForURL((url) => url.pathname.endsWith('/settings/connections'))
  await page.locator('[data-nav-pages] [aria-current="page"]', { hasText: 'Connections' }).waitFor()

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  await browser.close()
}

for (const name of browsers) for (const view of VIEWS) await run(name, view)
console.log('✓ settings navigation test passed')
