// The full-screen music player on a phone, by touch: a drag down follows the finger and closes past
// a quarter of the screen (a short one springs back); a sideways drag on the cover slides the next
// song's cover in and plays it (a short one snaps back); the lyrics take the cover's place; held
// sideways, the cover sits beside the controls, all on screen and clear of the safe areas.
// Chrome only (real touches through the DevTools protocol).
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/now-playing-gestures.mjs
// The server has an `alex` owner account and a Music library with an album of 3 songs or more, its first with a synced `.lrc`.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
// An iPhone XR.
const context = await browser.newContext({ viewport: { width: 414, height: 896 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
const page = await context.newPage()
const cdp = await context.newCDPSession(page)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

/** A finger from `from` to `to` in `steps` moves 16 ms apart; `hold` ms still before letting go (no flick); `during` runs before it lets go. */
async function drag(from, to, { steps = 12, hold = 150, during } = {}) {
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  await touch('touchStart', from.x, from.y)
  for (let i = 1; i <= steps; i++) {
    await touch('touchMove', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps)
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(hold)
  await during?.()
  await touch('touchEnd')
}
const center = async (locator) => {
  const box = await locator.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}
const translate = (locator) => locator.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform))
const near = (a, b, what) => {
  if (Math.abs(a - b) > 2) throw new Error(`${what}: ${a}, not ${b}`)
}

await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

step('an album plays; on a phone the full player opens')
await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Music' }).click()
await page.waitForURL(`${base}/music`)
await shown(page)
// On a phone each page slides in over the last, which stays (hidden) under it: tap the top page's
// tiles once it has come in (the address changes a moment before the new page is drawn on top).
const tap = async (target) => {
  await page.evaluate(() => document.querySelector('[data-page-top]')?.setAttribute('data-was', ''))
  await target().click()
  await page.waitForFunction(() => {
    const top = document.querySelector('[data-page-top]')
    return top && !top.hasAttribute('data-was') && top.getAnimations().every((a) => a.playState !== 'running')
  })
}
const tile = () => page.locator('[data-page-top] [data-media]').first()
await tap(() => page.locator('main').getByRole('link', { name: /^Music/ }).first())
await tap(tile)
await tap(tile)
await page.getByRole('button', { name: /^Play / }).first().click()
const player = page.getByRole('dialog')
await player.waitFor({ timeout: 15000 })
// Opened with the song it starts, it still slides up from the bottom.
if ((await player.evaluate((el) => getComputedStyle(el).animationName)) !== 'sheet-in') throw new Error('the full player didn’t slide in from the bottom')

step('the cover’s options hide until the player is tapped, and again a while after')
const options = player.locator('[data-np="animation"], label:has([data-np="membrane"])')
const optionsAre = (opacity) => page.waitForFunction((opacity) => {
  const all = [...document.querySelectorAll('[role="dialog"] [data-np="animation"], [role="dialog"] label:has([data-np="membrane"])')]
  return all.length === 2 && all.every((each) => getComputedStyle(each).opacity === opacity)
}, opacity, { timeout: 7000 })
await player.evaluate((el) => Promise.all(el.getAnimations().map((each) => each.finished)))
await optionsAre('0')
const corner = await center(options.last())
const reacts = () => player.locator('[data-np="membrane"]').getAttribute('aria-checked')
const was = await reacts()
// On the switch itself: hidden, it's only shown.
await page.touchscreen.tap(corner.x, corner.y)
await optionsAre('1')
if ((await reacts()) !== was) throw new Error('a hidden switch was pressed')
await page.touchscreen.tap(corner.x, corner.y)
if ((await reacts()) === was) throw new Error('the switch, shown, doesn’t answer a tap')
await page.touchscreen.tap(corner.x, corner.y)
await optionsAre('0')
await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.3, null, { timeout: 15000 })
// The fixture's songs last 12 s: paused, none ends mid-test (a new song plays, so again after each).
const pause = async () => {
  const button = player.getByRole('button', { name: /^Pause / })
  await button.waitFor()
  await button.click()
  await player.getByRole('button', { name: /^Play / }).waitFor()
}
await pause()
await page.waitForTimeout(600)
const title = () => player.getByRole('heading').textContent()
const cover = player.locator('[data-drag="cover"]')
const strip = cover.locator('> div')
await page.screenshot({ path: `${out}/now-playing-gestures-portrait.png` })

step('a short drag down follows the finger and springs back')
let at = await center(cover)
const layer = () => player.evaluate((el) => el.style.willChange)
await drag(at, { x: at.x, y: at.y + 120 }, {
  during: async () => {
    near((await translate(player)).f, 120, 'the sheet under the finger')
    if ((await layer()) !== 'transform') throw new Error('the dragged sheet isn’t on its own layer')
  },
})
await page.waitForTimeout(400)
near((await translate(player)).f, 0, 'the sheet after springing back')
if (await layer()) throw new Error('the sheet kept its drag layer after springing back')
if (!(await player.isVisible())) throw new Error('a short drag closed the player')

step('a drag down past a quarter of the screen closes it')
await drag(at, { x: at.x, y: at.y + 400 })
await player.waitFor({ state: 'detached' })
await page.keyboard.press('n')
await player.waitFor()
await page.waitForTimeout(600)

step('a short sideways drag snaps back, the song unchanged')
const first = await title()
at = await center(cover)
await drag(at, { x: at.x - 60, y: at.y }, { during: async () => near((await translate(strip)).e, -60, 'the cover under the finger') })
await page.waitForTimeout(400)
if ((await title()) !== first) throw new Error('a short drag changed the song')
near((await translate(strip)).e, 0, 'the cover after snapping back')

step('a drag left past a quarter slides the next cover in and plays the next song')
const next = cover.locator('[data-cover=next]')
await drag(at, { x: at.x - 160, y: at.y }, {
  during: async () => {
    // Whole covers slide: the playing one with its frame, the next one 2rem (32 px) behind, shown.
    const [frame, incoming, playing] = [at.box, await next.boundingBox(), await cover.locator('[data-cover=now]').boundingBox()]
    near(playing.x, frame.x - 160, 'the playing cover leaving')
    near(incoming.x, frame.x + frame.width + 32 - 160, 'the next cover sliding in')
    if ((await next.evaluate((el) => getComputedStyle(el).visibility)) !== 'visible') throw new Error('the next cover is hidden while it slides in')
    await page.screenshot({ path: `${out}/now-playing-gestures-cover-drag.png` })
  },
})
await page.waitForFunction((was) => document.querySelector('[role="dialog"] h2')?.textContent !== was, first)
await pause()

// (A flick's speed depends on the machine's load here: the unit tests cover it.)
step('a drag right past a quarter plays the previous song again')
at = await center(cover)
await drag(at, { x: at.x + 160, y: at.y })
await page.waitForFunction((was) => document.querySelector('[role="dialog"] h2')?.textContent === was, first)
await pause()

step('with the lyrics open, the cover hides, and they take its square')
const square = await cover.boundingBox()
await player.getByRole('button', { name: 'Lyrics' }).click()
await player.getByRole('list', { name: 'Lyrics' }).waitFor({ timeout: 10000 })
if (await cover.count()) throw new Error('the cover shows with the lyrics open')
// However long they are, the lyrics keep the cover's square, so nothing moves and the controls stay on screen.
const fit = await page.evaluate(() => {
  const { x, y, width, height } = document.querySelector('[data-lyrics]').getBoundingClientRect()
  const row = document.querySelector('[data-np="lyrics"]').getBoundingClientRect()
  return { box: { x, y, width, height }, bottom: row.bottom, screen: innerHeight }
})
if (Object.keys(fit.box).some((side) => Math.abs(fit.box[side] - square[side]) > 1)) throw new Error(`the lyrics don't take the cover's square: ${JSON.stringify({ square, ...fit })}`)
if (fit.bottom > fit.screen) throw new Error(`the lyrics crowd the controls off screen: ${JSON.stringify(fit)}`)
await page.screenshot({ path: `${out}/now-playing-gestures-lyrics.png` })
await player.getByRole('button', { name: 'Lyrics' }).click()
await cover.waitFor()

step('held sideways: cover beside the controls, on screen, clear of the safe areas')
await page.setViewportSize({ width: 896, height: 414 })
// The XR's notch and home indicator, where Chrome can emulate them.
const insets = await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 44, right: 44, bottom: 21 } }).then(() => ({ left: 44, right: 44, bottom: 21 }), () => ({ left: 0, right: 0, bottom: 0 }))
await page.waitForTimeout(400)
async function fits(what) {
  const scroll = await player.evaluate((el) => el.scrollHeight - el.clientHeight)
  if (scroll > 0) throw new Error(`${what}: the player runs ${scroll} px past the screen`)
  const side = (await cover.count()) ? cover : player.locator('[data-lyrics]')
  const left = await side.boundingBox()
  const controls = await player.getByRole('button', { name: /^(Play|Pause) / }).boundingBox()
  const row = await player.getByRole('button', { name: 'Lyrics' }).boundingBox()
  const heading = await player.getByRole('heading').boundingBox()
  for (const [name, box] of Object.entries({ left, controls, row, heading })) {
    if (box.x < insets.left || box.x + box.width > 896 - insets.right || box.y < 0 || box.y + box.height > 414 - insets.bottom) throw new Error(`${what}: ${name} is off screen or under a safe area (${JSON.stringify(box)})`)
  }
  if (left.x + left.width > Math.min(controls.x, row.x, heading.x)) throw new Error(`${what}: the left side overlaps the controls`)
}
await fits('landscape')
await page.screenshot({ path: `${out}/now-playing-gestures-landscape.png` })
await player.getByRole('button', { name: 'Lyrics' }).click()
await player.getByRole('list', { name: 'Lyrics' }).waitFor({ timeout: 10000 })
await fits('landscape with lyrics')
await page.screenshot({ path: `${out}/now-playing-gestures-landscape-lyrics.png` })
step(`safe areas ${insets.left ? 'emulated' : 'not emulated by this Chrome'}`)

step('keys still work: Escape closes')
await page.keyboard.press('Escape')
await player.waitFor({ state: 'detached' })

if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
await browser.close()
console.log('now-playing-gestures: ok')
