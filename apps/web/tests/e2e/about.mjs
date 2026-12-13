// The profile menu (About first, then the servers; Switch profile last) and the About page it opens: the app's version,
// commit and build time, each signed-in server’s version, and Check for updates (GitHub stubbed). Keyboard only.
// Usage: BASE_URL=http://localhost:18891 OUT_DIR=… node tests/e2e/about.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const version = /^version\s*=\s*"([^"]+)"/m.exec(readFileSync(new URL('../../../../Cargo.toml', import.meta.url), 'utf8'))[1]

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('the profile menu starts with About, then the managed server (no other profiles: no Switch profile)')
  const menu = page.getByRole('button', { name: /profile, settings and servers/ })
  await menu.focus()
  await page.keyboard.press('Enter')
  const items = page.getByRole('menuitem')
  await items.first().waitFor()
  const names = (await items.allInnerTexts()).map((t) => t.trim())
  if (names[0] !== `About ${version}`) throw new Error(`About ${version} is not first: ${names.join(' | ')}`)
  if (names.indexOf('Settings') < 2) throw new Error(`no server between About and Settings: ${names.join(' | ')}`)
  if (names.includes('Switch profile')) throw new Error('Switch profile offered with nobody to switch to')

  step('closing the menu leaves the page where it was (no scroll)')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  const before = await page.evaluate(() => scrollY)
  const box = await menu.boundingBox()
  for (let i = 0; i < 2; i++) {
    // Real clicks at the button, open then closed: Playwright's own click could scroll it into view.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(400)
  }
  const scrolled = (await page.evaluate(() => scrollY)) - before
  if (scrolled !== 0) throw new Error(`the page scrolled ${scrolled}px when the menu closed`)
  await menu.focus()
  await page.keyboard.press('Enter')
  await items.first().waitFor()

  step('About opens with the keyboard; its first link has focus')
  // Opened from the keyboard, the menu puts focus on its first item, About; arrows down and back, like a
  // remote, waiting for each move.
  const focusOn = (name) => page.waitForFunction((n) => document.activeElement?.textContent === n, name)
  await focusOn(`About ${version}`)
  await page.keyboard.press('ArrowDown')
  await focusOn('Request a feature')
  await page.keyboard.press('ArrowUp')
  await focusOn(`About ${version}`)
  await page.keyboard.press('Enter')
  await page.waitForURL(`${base}/about`)
  await shown(page)
  await page.getByRole('heading', { name: `Lithium ${version}` }).waitFor()
  await page.waitForFunction(() => document.activeElement?.textContent?.startsWith('What’s new'), null, { timeout: 5000 }).catch(async (e) => {
    console.error('focused:', await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200)))
    throw e
  })

  step('it shows the commit, the build time and the server’s version')
  const main = page.locator('main')
  for (const term of ['Commit', 'Built', 'Runs on']) await main.getByText(term, { exact: true }).waitFor()
  const commit = await main.locator('dt:text-is("Commit") + dd').innerText()
  if (!/^[0-9a-f]{7,}$|^unknown$/.test(commit)) throw new Error(`odd commit: ${commit}`)
  const servers = page.getByRole('region', { name: 'Your servers' })
  await servers.locator('dd').filter({ hasText: / · / }).first().waitFor({ timeout: 5000 })

  step('Check for updates asks GitHub: a newer release, up to date, and a refusal')
  // GitHub stands in: what the next check answers.
  let releases = { status: 200, body: [] }
  await page.route('https://api.github.com/repos/Element-3-Labs/lithium/releases*', (route) =>
    route.fulfill({ status: releases.status, contentType: 'application/json', body: JSON.stringify(releases.body) }),
  )
  const [major, minor] = version.split('.').map(Number)
  const newer = `${major}.${minor + 1}.0`
  releases.body = [
    { tag_name: `v${major + 1}.0.0`, draft: true, prerelease: false },
    { tag_name: 'ffmpeg-9.1-2', draft: false, prerelease: false },
    { tag_name: `v${newer}`, draft: false, prerelease: false },
    { tag_name: `v${version}`, draft: false, prerelease: false },
  ]
  const check = page.getByRole('button', { name: 'Check for updates' })
  const status = main.getByRole('status').filter({ hasText: /Lithium .* (available|up to date)|check for updates/ })
  await check.focus()
  await page.keyboard.press('Enter')
  await status.filter({ hasText: `Lithium ${newer} is available. This page comes with your server` }).waitFor({ timeout: 5000 })
  const whatsNew = main.getByRole('link', { name: `What’s new in ${newer}` })
  if ((await whatsNew.getAttribute('href')) !== `https://lithium.stream/changelog/#v${newer}`) throw new Error('the new version’s link is wrong')
  await page.screenshot({ path: `${out}/about-update.png` })

  releases.body = [{ tag_name: `v${version}`, draft: false, prerelease: false }]
  await check.click()
  await status.filter({ hasText: 'Lithium is up to date.' }).waitFor({ timeout: 5000 })

  releases = { status: 403, body: { message: 'rate limited' } }
  await check.click()
  await status.filter({ hasText: 'Couldn’t check for updates: too many checks, try again later' }).waitFor({ timeout: 5000 })
  await page.screenshot({ path: `${out}/about.png` })
  step('passed')
} finally {
  await browser.close()
}
