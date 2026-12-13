// Phones: a tab bar (Home, Search, Music, Video, You) instead of the sidebar, the mini player just
// above it, and no page wider than the screen; tablets and desktops keep their navigation.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/phone-shell.mjs
// The server has an `alex` owner account and a Music library with an album.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

async function signIn(page) {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
}

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const errors = []
  // WebKit reports a cross-site request the page drops (Home's release calendar) as an error.
  page.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))
  await signIn(page)
  const tabs = page.getByRole('navigation', { name: 'Main' }).filter({ hasText: 'You' })
  const wider = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)

  step('the tabs open their pages, marked as current, none wider than the screen')
  for (const [label, path] of [['Search', '/search'], ['Music', '/music'], ['Video', '/video'], ['You', '/you'], ['Home', '/']]) {
    await tabs.getByRole('link', { name: label }).click()
    await page.waitForURL(`${base}${path}`)
    await shown(page)
    await tabs.locator('a[aria-current="page"]', { hasText: label }).waitFor({ timeout: 5000 })
    if ((await wider()) > 0) throw new Error(`${path} is wider than the screen`)
    if (path !== '/' && (await page.getByRole('button', { name: 'Back' }).count())) throw new Error(`${path} shows Back on a tab page`)
  }
  await page.screenshot({ path: `${out}/phone-shell-${name}-home.png` })

  step('the calendar keeps its week in its own scroller')
  await page.goto(`${base}/calendar`)
  await page.locator('[data-day]').first().waitFor()
  if ((await wider()) > 0) throw new Error('/calendar is wider than the screen')

  step('a library opened from Music stays under Music, and so does its album')
  await tabs.getByRole('link', { name: 'Music' }).click()
  await page.waitForURL(/\/music$/)
  await shown(page)
  // Each page once it's there: on a phone, the page left stays (hidden) under the next, which slides in.
  const tap = async (target) => {
    await page.evaluate(() => document.querySelector('[data-page-top]')?.setAttribute('data-was', ''))
    await target().click()
    await page.waitForFunction(() => {
      const top = document.querySelector('[data-page-top]')
      return top && !top.hasAttribute('data-was') && top.getAnimations().every((a) => a.playState !== 'running')
    })
  }
  await tap(() => page.locator('main').getByRole('link', { name: /^Music/ }).first())
  await tap(() => page.locator('[data-page-top] [data-media]').first())
  await page.waitForURL(/\/title\//)
  await shown(page)
  await tap(() => page.locator('[data-page-top] [data-media]').first())
  await page.waitForURL(/\/title\//)
  await shown(page)
  await tabs.locator('a[aria-current="page"]', { hasText: 'Music' }).waitFor({ timeout: 5000 })

  step('the mini player sits above the tab bar')
  await page.getByRole('button', { name: /^Play / }).first().click()
  // On a phone, playing a song opens the full player first; Back closes it to the mini player.
  await page.getByRole('dialog').waitFor({ timeout: 20000 })
  await page.goBack()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  const bar = page.getByRole('region', { name: /^Now playing/ })
  await bar.waitFor()
  await page.waitForTimeout(600) // the bar slides in
  const [b, t] = [await bar.boundingBox(), await tabs.boundingBox()]
  if (b.y + b.height > t.y + 1) throw new Error(`the player bar (bottom ${b.y + b.height}) covers the tab bar (top ${t.y})`)
  await page.screenshot({ path: `${out}/phone-shell-${name}-playing.png` })

  step('tablets and desktops keep their own navigation')
  for (const width of [820, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    if (await tabs.isVisible()) throw new Error(`the tab bar shows at ${width} px`)
  }
  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  await browser.close()
}

for (const name of browsers) await run(name)
console.log('phone shell: ok')
