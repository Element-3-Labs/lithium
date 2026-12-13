// Phones stack their pages: a page opened from another slides in from the right on top of it, which
// stays alive; Back slides it away and shows the page underneath at once, as it was left (the same
// elements, nothing loaded again). In the home-screen app, a drag from the left edge goes back (a
// short one springs back). A tab starts a new stack. Wider windows stack too (beside the sidebar), and no page fades.
// Chrome only (real touches through the DevTools protocol).
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/phone-page-stack.mjs
// The server has an `alex` owner account and a Music library with an album.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const check = (ok, what) => {
  if (!ok) throw new Error(what)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
// An iPhone XR, short enough for the library to scroll.
const context = await browser.newContext({ viewport: { width: 414, height: 500 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
const page = await context.newPage()
const cdp = await context.newCDPSession(page)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const reads = []
page.on('request', (r) => r.url().includes('/api/') && reads.push(new URL(r.url()).pathname))

async function drag(from, to, { steps = 12, hold = 150 } = {}) {
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  await touch('touchStart', from.x, from.y)
  for (let i = 1; i <= steps; i++) {
    await touch('touchMove', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps)
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(hold)
  await touch('touchEnd')
}
const layers = () => page.locator('[data-page]').count()
const top = page.locator('[data-page-top]')
// The pages' slides (not the spinners and skeletons inside them).
const settled = () => page.waitForFunction(() => [...document.querySelectorAll('[data-page]')].every((el) => el.getAnimations().every((a) => a.playState !== 'running')))

await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

step('the Music tab starts a stack; a library opened from it slides in on top')
await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Music' }).click()
await page.waitForURL(`${base}/music`)
await shown(page)
check((await layers()) === 1, 'a tab page starts a new stack')
await top.getByRole('link', { name: /^Music/ }).first().click()
await page.waitForFunction(() => document.querySelectorAll('[data-page]').length === 2)
const sliding = await top.evaluate((el) => el.getAnimations().length > 0)
check(sliding, 'the library slides in')
await settled()
await page.screenshot({ path: `${out}/phone-page-stack-library.png` })

step('an album opened from the library slides in; the library stays, hidden, where it was scrolled')
await top.locator('[data-media]').first().waitFor()
await page.evaluate(() => scrollTo(0, 120))
// Where the tap leaves it (a click first brings its tile into view).
await top.locator('[data-media]').first().scrollIntoViewIfNeeded()
const libraryY = await page.evaluate(() => scrollY)
check(libraryY > 0, 'the library scrolled')
// A mark on the library's own elements: Back must show these, not new ones.
await top.evaluate((el) => (el.dataset.mark = 'library'))
await top.locator('[data-media]').first().click()
await page.waitForFunction(() => document.querySelectorAll('[data-page]').length === 3)
// While they slide, both pages are cut to the screen: a whole tall page moving is a layer iOS can't paint in time (flashes).
const slidingHeight = await page.evaluate(() => Math.max(...[...document.querySelectorAll('[data-page]')].filter((el) => el.getAnimations().length).map((el) => el.getBoundingClientRect().height)))
check(slidingHeight > 0 && slidingHeight <= (await page.evaluate(() => innerHeight)), `a sliding page ${slidingHeight}px tall, more than the screen`)
await settled()
check((await page.locator('[data-mark="library"]').isVisible()) === false, 'the library is hidden under the next page')
check((await page.evaluate(() => scrollY)) === 0, 'the next page starts at the top')

step('Back slides the page away and shows the library at once, as it was, without loading it again')
const before = reads.length
await page.goBack()
await settled()
check((await top.getAttribute('data-mark')) === 'library', 'the same library page, kept alive')
check((await layers()) === 2, 'the page left is gone')
// Its scroll comes back as the slide ends (both pages are pinned while they slide).
await page.waitForFunction((y) => Math.abs(scrollY - y) <= 2, libraryY, { timeout: 2000 }).catch(() => {})
const backY = await page.evaluate(() => [scrollY, document.documentElement.scrollHeight, innerHeight]); check(Math.abs(backY[0] - libraryY) <= 2, `the library at its scroll (${libraryY}): ${backY}`)
// Kept running under the album, it loads nothing again (not even its pictures' details or its lists).
const again = reads.slice(before).filter((path) => !/\/images\//.test(path))
check(again.length === 0, `the library loaded again: ${again.join(', ')}`)

step('in the home-screen app, a short drag from the left edge springs back; a long one goes back')
// Chrome can't emulate `display-mode`: the page is told it runs from the home screen.
await page.evaluate(() => {
  const real = matchMedia.bind(window)
  window.matchMedia = (query) => (query.includes('display-mode: standalone') ? { matches: true, media: query, addEventListener() {}, removeEventListener() {} } : real(query))
})
await top.locator('[data-media]').first().click()
await page.waitForFunction(() => document.querySelectorAll('[data-page]').length === 3)
await settled()
const album = page.url()
await drag({ x: 5, y: 300 }, { x: 60, y: 300 })
await settled()
check(page.url() === album, 'a short drag stays on the page')
check((await layers()) === 3 && !(await page.locator('[data-mark="library"]').isVisible()), 'the library is covered again')
await drag({ x: 5, y: 300 }, { x: 300, y: 300 })
await page.waitForFunction((was) => location.href !== was, album)
await settled()
check((await top.getAttribute('data-mark')) === 'library', 'the swipe went back to the library')

step('a tab starts a new stack')
await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Search' }).click()
await page.waitForURL(`${base}/search`)
await shown(page)
await settled()
check((await layers()) === 1, 'one page after opening a tab')

step('wider windows keep the stack, and their pages cross-fade quickly instead of sliding')
await page.setViewportSize({ width: 1280, height: 800 })
check((await layers()) >= 1, 'the stack on a wide window')
const fades = await page.evaluate(() =>
  [...document.styleSheets].flatMap((s) => [...s.cssRules]).filter((r) => r.selectorText?.includes('::view-transition-new(root)')).map((r) => r.style.animationDuration),
)
check(fades.some((d) => d === '150ms' || d === '0.15s'), `a 150 ms page cross-fade: ${fades}`)

check(errors.length === 0, `page errors: ${errors.join(' | ')}`)
await browser.close()
console.log('passed')
