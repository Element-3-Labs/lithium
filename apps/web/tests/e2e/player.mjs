// The player, Plex-style: controls, settings, pause screen, shortcuts, episodes and Up next.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/player.mjs
// The server has "Breaking Bad" season 1 (three short sample episodes) and an `alex` / "a long password" account.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })

const accent = (page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--art-accent').trim())
const currentTime = (page) => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0)
const playingPast = (page, seconds) =>
  page.waitForFunction((s) => {
    const v = document.querySelector('video')
    return v && !v.paused && v.currentTime > s
  }, seconds, { timeout: 30_000 })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))

  step('sign in')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  // WebKit reports the home page's requests cut short by leaving it as page errors.
  await page.waitForLoadState('networkidle')

  step('play the first episode: title, episode, time left and end time')
  await page.goto(`${base}/title/thetvdb-81189~1e1`)
  await page.getByRole('button', { name: /^(Resume|Play|From the start)/ }).first().click()
  const player = page.getByRole('dialog', { name: /^Playing / })
  await playingPast(page, 0.5)
  await player.getByText('Breaking Bad', { exact: true }).waitFor()
  await player.getByText('S01E01 · Pilot').waitFor()
  const left = await player.getByLabel('Time left').textContent()
  if (!/^−\d+:\d\d$/.test(left)) throw new Error(`time left reads "${left}"`)
  await player.getByText(/^Ends at \d/).waitFor()
  await page.mouse.move(700, 450)
  await page.screenshot({ path: `${out}/player-${name}-controls.png` })

  step('hovering the seek bar shows the time and the preview frame')
  const bar = await player.getByLabel('Position').boundingBox()
  await page.mouse.move(bar.x + bar.width * 0.6, bar.y + bar.height / 2)
  await page.locator('[data-testid=scrub-tip] div[style*="background-image"]').waitFor({ timeout: 10_000 })
  await page.screenshot({ path: `${out}/player-${name}-preview.png` })

  step('with a keyboard, Right on the focused seek bar seeks and keeps focus there')
  const seek = player.getByLabel('Position')
  await seek.focus()
  const at = Number(await seek.inputValue())
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(([t]) => Number(document.querySelector('[aria-label="Position"]')?.value) > t, [at], { timeout: 5000 })
  if (!(await seek.evaluate((el) => el === document.activeElement))) throw new Error('Right moved focus off the seek bar with a keyboard')

  step('on a TV arrows pass the seek bar; OK adjusts it, and Back stops adjusting without closing the player')
  await page.evaluate(() => document.documentElement.classList.add('tv'))
  await seek.focus()
  await page.keyboard.press('ArrowRight')
  if (await seek.evaluate((el) => el === document.activeElement)) throw new Error('Right stayed on the seek bar')
  if (!(await player.evaluate((p) => p.contains(document.activeElement)))) throw new Error('Right from the seek bar left the player')
  await seek.focus()
  await page.keyboard.press('Enter')
  if ((await seek.getAttribute('data-adjusting')) === null) throw new Error('OK did not start adjusting the seek bar')
  await page.screenshot({ path: `${out}/player-${name}-adjusting.png` })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  if ((await player.count()) !== 1) throw new Error('Back while adjusting closed the player')
  if (!(await seek.evaluate((el) => el === document.activeElement && !el.hasAttribute('data-adjusting')))) throw new Error('Back should stop adjusting and keep focus on the seek bar')
  await page.evaluate(() => document.documentElement.classList.remove('tv'))

  step('K pauses; the pause screen shows once the controls hide')
  await page.keyboard.press('k')
  await page.waitForFunction(() => document.querySelector('video')?.paused)
  await player.getByText('Paused', { exact: true }).waitFor({ timeout: 8_000 })
  await page.screenshot({ path: `${out}/player-${name}-paused.png` })

  step('settings: subtitles off')
  await page.mouse.move(600, 400)
  await player.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const subtitles = settings.getByRole('radiogroup', { name: 'Subtitles' })
  const tracks = subtitles.getByRole('radio')
  if ((await tracks.count()) > 1) {
    await tracks.nth(1).click()
    if ((await tracks.nth(1).getAttribute('aria-checked')) !== 'true') throw new Error('subtitle track not chosen')
  }
  await subtitles.getByRole('radio', { name: 'Off' }).click()
  if ((await subtitles.getByRole('radio', { name: 'Off' }).getAttribute('aria-checked')) !== 'true') throw new Error('subtitles not off')
  await settings.getByRole('radio', { name: 'Large' }).click()
  await page.screenshot({ path: `${out}/player-${name}-settings.png` })
  await page.keyboard.press('Escape')
  await settings.waitFor({ state: 'detached' })
  // Radix gives focus back just after the panel leaves the page.
  await page.waitForFunction(() => document.activeElement !== document.body)
  if ((await player.count()) !== 1) throw new Error('Escape closed the player instead of the panel')
  const showing = await page.evaluate(() => [...document.querySelector('video').textTracks].filter((t) => t.mode === 'showing').length)
  if (showing) throw new Error('a subtitle track still shows')

  step('M mutes, and it is remembered')
  await page.keyboard.press('m')
  await page.waitForFunction(() => document.querySelector('video')?.muted)
  if ((await page.evaluate(() => localStorage.getItem('lithium-muted'))) !== 'true') throw new Error('mute not remembered')
  await page.keyboard.press('m')
  await page.waitForFunction(() => !document.querySelector('video')?.muted)

  step('stream info')
  await page.keyboard.press('i')
  const info = page.getByRole('dialog', { name: 'Stream info' })
  await info.getByText(/^(Direct play|Direct stream|Converting)$/).waitFor()
  await info.getByText('Container').waitFor()
  await page.keyboard.press('Escape')
  await info.waitFor({ state: 'detached' })

  step('episode list: play the second episode, in its own colours')
  const pageAccent = await accent(page)
  await player.getByRole('button', { name: 'Episodes' }).click()
  const list = page.getByRole('dialog', { name: 'Episodes' })
  const current = list.locator('[aria-current="true"]')
  await current.getByText('Pilot').waitFor()
  if (!(await current.evaluate((el) => el === document.activeElement))) throw new Error('the playing episode is not focused')
  await page.screenshot({ path: `${out}/player-${name}-episodes.png` })
  await list.getByRole('button', { name: /Cat's in the Bag/ }).click()
  await player.getByText("S01E02 · Cat's in the Bag...").waitFor({ timeout: 20_000 })
  await playingPast(page, 0.5)
  const episodeAccent = await accent(page)
  if (!episodeAccent || episodeAccent === pageAccent) throw new Error(`accent stayed ${pageAccent} for another episode`)

  step('Up next shows near the end, then plays the next episode')
  const upNext = page.getByRole('region', { name: 'Up next' })
  await upNext.waitFor({ timeout: 30_000 })
  await upNext.getByText('Up next · S01E03').waitFor()
  await upNext.getByRole('button', { name: 'Play now' }).waitFor()
  await page.screenshot({ path: `${out}/player-${name}-upnext.png` })
  await player.getByText("S01E03 · ...and the Bag's in the River").waitFor({ timeout: 30_000 })
  await playingPast(page, 0.5)

  step('→ with the controls hidden jumps forward')
  await page.waitForTimeout(3_500)
  const before = await currentTime(page)
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction((t) => (document.querySelector('video')?.currentTime ?? 0) > t + 5 || document.querySelector('video')?.ended, before, { timeout: 20_000 })
  if (await upNext.count()) throw new Error('Up next shown after the last episode')

  step('Escape closes the player')
  await page.keyboard.press('Escape')
  await player.waitFor({ state: 'detached' })
  if ((await accent(page)) !== pageAccent) throw new Error(`the page kept the player's accent ${await accent(page)}`)

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] player test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
