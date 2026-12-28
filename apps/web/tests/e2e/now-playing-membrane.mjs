// The full player's cover moving with the bass ("React to the music"): its switch at the cover's
// bottom right shows on hover and on keyboard focus; on, the cover pushes out with the bass and the
// song plays on without a gap, through Web Audio; paused, the cover rests; kept after a reload; the
// equalizer still applies alongside it. Once nothing plays, the page's audio sleeps (left running in a
// window macOS freezes, it would silence every song after), and Play wakes it.
// Usage: BASE_URL=http://localhost:18802 LIBRARY=Music BROWSERS=chrome OUT_DIR=… node tests/e2e/now-playing-membrane.mjs
// The server has `alex` / "a long password" and a music library (LIBRARY).
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const library = process.env.LIBRARY ?? 'Music'
const out = process.env.OUT_DIR ?? '.'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  // Counts the elements routed into Web Audio.
  await context.addInitScript(() => {
    window.__routed = 0
    window.__contexts = []
    window.AudioContext = class extends AudioContext {
      constructor(...args) {
        super(...args)
        window.__contexts.push(this)
      }
    }
    const create = AudioContext.prototype.createMediaElementSource
    AudioContext.prototype.createMediaElementSource = function (element) {
      window.__routed++
      return create.call(this, element)
    }
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => !/access control checks|Load failed|could not be reached/.test(e.message) && errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  // The equalizer on (Bass boost), to check the two together.
  await page.request.put(`${base}/api/v1/me/equalizer`, { data: { enabled: true, preset: 'bass-boost', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0 } })

  const playSong = async () => {
    await page.getByRole('link', { name: library, exact: true }).first().click()
    await page.waitForURL(/\/libraries\//)
    await shown(page)
    await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
    await page.waitForURL(/\/title\//)
    await shown(page)
    await page.getByRole('button', { name: 'Play', exact: true }).first().click()
    await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.5, null, { timeout: 20000 })
  }
  const bar = page.getByRole('region', { name: /Now playing/ })
  const player = page.getByRole('dialog')
  const openPlayer = async () => {
    await bar.locator('button[aria-describedby]').click()
    await player.waitFor()
  }
  const toggle = player.getByRole('switch', { name: 'React to the music' })
  const pill = player.locator('label[title="React to the music"]')
  const opacity = () => pill.evaluate((el) => getComputedStyle(el).opacity)
  const cover = player.locator('.will-change-transform')
  const scale = () => cover.evaluate((el) => Number(el.style.transform.match(/scale\(([\d.]+)\)/)?.[1] ?? 1))

  step('a song plays; its full player has the switch, hidden until the cover is hovered, off')
  await playSong()
  await openPlayer()
  await page.mouse.move(5, 500)
  await page.waitForTimeout(300)
  if ((await opacity()) !== '0') throw new Error(`the switch shows without hover (opacity ${await opacity()})`)
  if ((await toggle.getAttribute('aria-checked')) !== 'false') throw new Error('the switch starts on')
  await cover.hover()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('label[title="React to the music"]')).opacity === '1')
  await page.screenshot({ path: `${out}/now-playing-membrane-${name}-hover.png` })

  step('on: the cover moves with the bass, the song plays on without a gap')
  const before = await page.evaluate(() => document.querySelector('audio').currentTime)
  await toggle.click()
  const scales = []
  for (let i = 0; i < 20; i++) {
    scales.push(await scale())
    await page.waitForTimeout(100)
  }
  if (Math.max(...scales) <= 1.002) throw new Error(`the cover didn’t move: ${scales.join(', ')}`)
  if (Math.max(...scales) > 1.06 + 1e-6) throw new Error(`the cover moved too far: ${Math.max(...scales)}`)
  const after = await page.evaluate(() => ({ time: document.querySelector('audio').currentTime, paused: document.querySelector('audio').paused }))
  if (after.paused || after.time < before + 1.5) throw new Error(`the song stalled when the cover started listening: ${before} → ${after.time}`)
  if ((await page.evaluate(() => window.__routed)) < 1) throw new Error('the song didn’t go through Web Audio')
  await page.screenshot({ path: `${out}/now-playing-membrane-${name}-on.png` })

  step('paused: the cover eases back to rest')
  await player.getByRole('button', { name: /^Pause / }).click()
  await page.waitForFunction(() => document.querySelector('.will-change-transform')?.style.transform === '', null, { timeout: 3000 })

  step('nothing plays: every audio context sleeps, the navigation tick’s too; Play wakes the song’s, and the cover moves')
  const awake = () => page.evaluate(() => window.__contexts.filter((c) => c.state === 'running').length)
  if ((await awake()) < 1) throw new Error('no audio context was running just after the pause')
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => window.__contexts.every((c) => c.state !== 'running'), null, { timeout: 45000 })
  await player.getByRole('button', { name: /^Play / }).click()
  await page.waitForFunction(() => window.__contexts.some((c) => c.state === 'running'), null, { timeout: 2000 })
  await page.waitForFunction(() => /scale\(/.test(document.querySelector('.will-change-transform')?.style.transform ?? ''), null, { timeout: 5000 })
  await page.waitForTimeout(7000)
  if ((await awake()) < 1) throw new Error('the audio slept while a song plays')
  await player.getByRole('button', { name: /^Pause / }).click()

  step('the keyboard reaches the switch: it shows, and Space turns it off and on')
  await page.mouse.move(5, 500)
  await toggle.focus()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('label[title="React to the music"]')).opacity === '1')
  await page.keyboard.press('Space')
  if ((await toggle.getAttribute('aria-checked')) !== 'false') throw new Error('Space didn’t turn it off')
  await page.keyboard.press('Space')
  if ((await toggle.getAttribute('aria-checked')) !== 'true') throw new Error('Space didn’t turn it on')

  step('kept after a reload')
  // With a 3 s crossfade, for the next step.
  await page.evaluate(() => localStorage.setItem('lithium-crossfade', JSON.stringify({ seconds: 3, albums: false })))
  await page.reload()
  await shown(page)
  await playSong()
  await openPlayer()
  if ((await toggle.getAttribute('aria-checked')) !== 'true') throw new Error('the switch came back off')
  await page.waitForFunction(() => /scale\(/.test(document.querySelector('.will-change-transform')?.style.transform ?? ''), null, { timeout: 5000 })

  step('a crossfade through Web Audio: both songs play together, then the first goes, the cover moving on')
  const playing = () => page.evaluate(() => [...document.querySelectorAll('audio')].filter((a) => !a.paused).length)
  let most = 0
  for (const end = Date.now() + 20000; Date.now() < end && most < 2; ) {
    most = Math.max(most, await playing())
    await page.waitForTimeout(100)
  }
  if (most < 2) throw new Error('the songs never overlapped')
  await page.waitForTimeout(3500)
  if ((await page.evaluate(() => document.querySelectorAll('audio').length)) !== 1) throw new Error('the faded song stayed')
  if ((await playing()) !== 1) throw new Error('the next song isn’t playing after the crossfade')
  await page.waitForFunction(() => /scale\(/.test(document.querySelector('.will-change-transform')?.style.transform ?? ''), null, { timeout: 5000 })

  await page.request.put(`${base}/api/v1/me/equalizer`, { data: { enabled: false, preset: 'flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0 } })
  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  console.log(`✓ [${name}] now-playing-membrane`)
  await browser.close()
}

for (const name of browsers) await run(name)
