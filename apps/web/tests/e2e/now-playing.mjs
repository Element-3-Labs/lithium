// The full-screen music player: opened on a phone by playing a song, and from the music bar; kept open across songs, closed by Back
// (the page stays), a swipe down and Escape; held Up opens it from the page; a trackpad's two fingers open and close it; its sleep timer and details; side by side when wide.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/now-playing.mjs
// The server has an `alex` owner account and a Music library with an album of 2 songs or more,
// its first song with a synced `.lrc` beside it; the runner's fake LRCLIB knows the second one.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown as pageShown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const errors = []
  // WebKit reports a cross-site request the page drops (Home's release calendar) as an error.
  page.on('pageerror', (e) => /access control checks/.test(e.message) || errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await pageShown(page)

  step('an album plays')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Music' }).click()
  await page.waitForURL(`${base}/music`)
  await pageShown(page)
  // On a phone each page slides in over the last: tap the top page's tiles once it has come in.
  const tap = async (target) => {
    // Marks the page under the tap: the next one is the top once it no longer carries the mark.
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
  await page.getByRole('button', { name: /^Play / }).first().waitFor()
  const album = page.url()
  await page.getByRole('button', { name: /^Play / }).first().click()
  // On a phone, playing a song opens the full player straight away.
  const player = page.getByRole('dialog')
  await player.waitFor({ timeout: 15000 })
  await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.3, null, { timeout: 15000 })
  await page.keyboard.press('Escape')
  await player.waitFor({ state: 'detached' })
  const bar = page.getByRole('region', { name: /^Now playing/ })
  await bar.waitFor()

  step('the bar opens the full player, focus on play/pause')
  await bar.locator('button[aria-describedby]').click()
  await player.waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-np') === 'play')
  await page.screenshot({ path: `${out}/now-playing-${name}-phone.png` })

  step('synced lyrics follow the song, and a line plays from there')
  await player.getByRole('button', { name: 'Lyrics' }).click()
  const lyrics = player.getByRole('list', { name: 'Lyrics' })
  await lyrics.locator('[aria-current]').waitFor({ timeout: 10000 })
  await page.screenshot({ path: `${out}/now-playing-${name}-lyrics.png` })
  // The fixture's .lrc has 4 lines, the last at 0:09 (ahead of where the song is).
  await lyrics.getByRole('button').nth(3).click()
  await page.waitForFunction(() => document.querySelectorAll('[aria-label="Lyrics"] button')[3]?.hasAttribute('aria-current'))
  await player.getByRole('button', { name: 'Lyrics' }).click()

  step('details and the sleep timer')
  await player.getByRole('button', { name: 'About this song' }).click()
  await player.getByText('Sound', { exact: true }).waitFor()
  await player.getByRole('button', { name: 'Sleep timer' }).click()
  await page.getByRole('menuitem', { name: 'At the end of this album' }).click()
  await player.getByRole('button', { name: /Stops after this album/ }).waitFor()

  step('next keeps it open; Back closes it and the page stays')
  const first = await player.getByRole('heading').textContent()
  await player.getByRole('button', { name: 'Next track' }).click()
  await page.waitForFunction((title) => document.querySelector('[role="dialog"] h2')?.textContent !== title, first)

  step('a song without lyrics gets them from LRCLIB when Lyrics opens; the next one has none')
  // The runner's fake LRCLIB knows the second song, Aerodynamic.
  await player.getByRole('button', { name: 'Lyrics' }).click()
  await player.getByRole('list', { name: 'Lyrics' }).getByText('Downloaded first line').waitFor({ timeout: 10000 })
  await player.getByRole('button', { name: 'Next track' }).click()
  const note = player.getByRole('status').getByText('No lyrics found for this song.')
  await note.waitFor({ timeout: 10000 })
  // The note is in the middle of a square as large as the cover.
  const spot = await note.evaluate((el) => {
    const words = document.createRange()
    words.selectNodeContents(el)
    const [text, box] = [words.getBoundingClientRect(), el.closest('[data-lyrics]').getBoundingClientRect()]
    return { width: box.width, height: box.height, dx: text.x + text.width / 2 - box.x - box.width / 2, dy: text.y + text.height / 2 - box.y - box.height / 2 }
  })
  await page.screenshot({ path: `${out}/now-playing-${name}-no-lyrics.png` })
  await player.getByRole('button', { name: 'Lyrics' }).click()
  const cover = await player.locator('[data-drag="cover"]').boundingBox()
  if (Math.abs(spot.width - cover.width) > 1 || Math.abs(spot.height - cover.height) > 1 || Math.abs(spot.dx) > 2 || Math.abs(spot.dy) > 2) throw new Error(`the note isn't centred in the cover's square: ${JSON.stringify({ spot, cover })}`)
  await page.goBack()
  await player.waitFor({ state: 'detached' })
  if (page.url() !== album) throw new Error(`Back left the album: ${page.url()}`)

  step('a swipe down closes it, and so does Escape; the page isn’t drawn under it, and is back as it uncovers it')
  const under = (is) => page.waitForFunction((is) => getComputedStyle(document.querySelector('[data-bottom-bar]')).visibility === is, is, { timeout: 5000 })
  await page.keyboard.press('n')
  await player.waitFor()
  await under('hidden')
  await player.locator('.touch-none').first().evaluate((el) => {
    const box = el.getBoundingClientRect()
    const at = (type, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', clientX: box.x + box.width / 2, clientY: y }))
    at('pointerdown', box.y + 20)
    at('pointermove', box.y + 40)
    at('pointermove', box.y + 200)
    window.letGo = () => at('pointerup', box.y + 200)
  })
  await under('visible')
  await page.evaluate(() => window.letGo())
  await player.waitFor({ state: 'detached' })
  await page.keyboard.press('n')
  await player.waitFor()
  await under('hidden')
  await page.keyboard.press('Escape')
  await under('visible')
  await player.waitFor({ state: 'detached' })
  if (page.url() !== album) throw new Error(`Escape left the album: ${page.url()}`)

  step('side by side on a wide window, with the album colours')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.keyboard.press('n')
  await player.waitFor()
  const art = await page.evaluate(() => document.documentElement.style.getPropertyValue('--art-bg'))
  if (!art) throw new Error('the album colours are not applied')
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${out}/now-playing-${name}-wide.png` })
  await page.keyboard.press('Escape')
  await player.waitFor({ state: 'detached' })

  step('holding Up on the page opens the full player; a short Up does not')
  await page.locator('main').getByRole('button', { name: /^Play / }).first().focus()
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(700)
  if (await player.count()) throw new Error('a short Up opened the full player')
  await page.locator('main').getByRole('button', { name: /^Play / }).first().focus()
  // Playwright sends a second keydown of a key still down as a repeat, as a held key does.
  await page.keyboard.down('ArrowUp')
  await page.waitForTimeout(600)
  await page.keyboard.down('ArrowUp')
  await player.waitFor()
  await page.keyboard.up('ArrowUp')

  step('holding Down in the full player closes it; a short Down does not')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(700)
  if (!(await player.count())) throw new Error('a short Down closed the full player')
  await page.keyboard.down('ArrowDown')
  await page.waitForTimeout(600)
  await page.keyboard.down('ArrowDown')
  await player.waitFor({ state: 'detached' })
  await page.keyboard.down('ArrowDown')
  await page.keyboard.up('ArrowDown')
  if (await player.count()) throw new Error('the held Down reopened something')

  step('holding Down in the sidebar jumps to the first playlist, then to the profile menu, never to the bar')
  const holdDown = async () => {
    await page.keyboard.down('ArrowDown')
    await page.waitForTimeout(600)
    await page.keyboard.down('ArrowDown')
    await page.waitForTimeout(100)
    await page.keyboard.up('ArrowDown')
  }
  const focusedName = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
  await page.locator('[data-nav-side] [data-nav-list] a[href="/"]').focus()
  await holdDown()
  if (!(await page.locator('[data-nav-side] [data-nav-playlists] a', { hasText: 'Favorites' }).evaluate((el) => el === document.activeElement)))
    throw new Error(`held Down from Home landed on “${await focusedName()}”, not Favorites`)
  await holdDown()
  if (!(await page.locator('[data-nav-side] [data-nav-profile]').evaluate((el) => el === document.activeElement)))
    throw new Error(`held Down from the playlists landed on “${await focusedName()}”, not the profile menu`)
  await holdDown()
  if (await bar.evaluate((el) => el.contains(document.activeElement))) throw new Error('held Down from the sidebar went to the music bar')

  step('a trackpad: two fingers up on the bar open the full player, down close it, left play the next song')
  // One of the album's first songs, paused: 12 s long, the one playing could end by itself in the middle, and leave none after it.
  await page.locator('main').getByRole('button', { name: /^Play / }).first().press('Enter')
  await page.waitForFunction(() => document.querySelector('audio')?.paused === false)
  await bar.getByRole('button', { name: /^Pause/ }).press('Enter')
  // Each swipe is one event: two of them over 150 ms apart (a slow machine) would be two gestures, each too short.
  const onBar = async () => {
    const box = await bar.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(300)
  }
  await onBar()
  await page.mouse.wheel(0, 80)
  await player.waitFor()
  // In its place first: still sliding up, its header is lower, or not in the window yet.
  await player.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  // Over its header: in the queue or the lyrics, scrolled down, two fingers down scroll back first.
  const close = await player.getByRole('button', { name: 'Close the player' }).first().boundingBox()
  await page.mouse.move(close.x + close.width / 2, close.y + close.height / 2)
  await page.waitForTimeout(300)
  await page.mouse.wheel(0, -80)
  await player.waitFor({ state: 'detached' })
  const song = await bar.getAttribute('aria-label')
  await onBar()
  await page.mouse.wheel(80, 0)
  await page.waitForFunction((was) => document.querySelector('[role="region"][aria-label^="Now playing"]')?.getAttribute('aria-label') !== was, song)

  step('the bar’s cover shows an up arrow while its title has keyboard focus, none otherwise')
  const hint = bar.locator('[data-expand-hint]')
  const shown = () => hint.evaluate((el) => getComputedStyle(el).opacity)
  await bar.locator('[data-expand]').blur()
  await page.waitForTimeout(300)
  if ((await shown()) !== '0') throw new Error(`the arrow shows without focus (opacity ${await shown()})`)
  // After a key press, focus is keyboard focus (focus-visible).
  await bar.locator('[data-expand]').focus()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-expand-hint]')).opacity === '1')
  await page.screenshot({ path: `${out}/now-playing-${name}-cover-hint.png`, clip: { x: 0, y: 780, width: 500, height: 120 } })

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  await browser.close()
}

for (const name of browsers) await run(name)
console.log('now-playing: ok')
