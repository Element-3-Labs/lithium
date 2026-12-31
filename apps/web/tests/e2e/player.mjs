// The player, Plex-style: controls, settings, pause screen, shortcuts, the skip bubble, episodes, Up next, post-play and TV keys.
// Usage: BASE_URL=http://localhost:18802 MOVIE=1 BROWSERS=chrome,webkit,firefox OUT_DIR=… node tests/e2e/player.mjs
// The server has "Breaking Bad" season 1 (three short sample episodes), the movie MOVIE with an English text
// subtitle (cues at 1–5 s and 6–10 s), and an `alex` / "a long password" account.
// Firefox is Playwright's: `npx playwright-core install firefox`.
import { mkdirSync } from 'node:fs'
import { chromium, firefox, webkit } from 'playwright-core'
import { shown as pageShown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const movie = process.env.MOVIE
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

/** The controls faded out (they stay in the page, transparent). */
const controlsHidden = (player) => player.locator('[data-controls]').first().evaluate((el) => el.classList.contains('opacity-0'))

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : name === 'firefox' ? await firefox.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))

  step('sign in')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await pageShown(page)
  // WebKit reports the home page's requests cut short by leaving it as page errors.
  await page.waitForLoadState('networkidle')

  step('play the first episode: title, episode, time left and end time')
  await page.goto(`${base}/title/thetvdb-81189~1e1`)
  // In the page: the sidebar's "Playlists" is a button too.
  await page.locator('main').getByRole('button', { name: /^(Resume|Play|From the start)\b/ }).first().click()
  const player = page.getByRole('dialog', { name: /^Playing / })
  await playingPast(page, 0.5)
  // The show and the episode link to their pages (the details card repeats them).
  await player.getByRole('link', { name: 'Breaking Bad', exact: true }).waitFor()
  await player.getByRole('link', { name: 'S01E01 · Pilot', exact: true }).waitFor()
  const left = await player.getByLabel('Time left').textContent()
  if (!/^−\d+:\d\d$/.test(left)) throw new Error(`time left reads "${left}"`)
  await player.getByText(/^Ends at \d/).waitFor()
  await page.mouse.move(700, 450)
  await page.screenshot({ path: `${out}/player-${name}-controls.png` })

  step('hovering the seek bar shows the time and that moment\'s frame, made by the server on demand')
  const frames = []
  page.on('request', (r) => r.url().includes('/frame?') && frames.push(new URL(r.url()).searchParams.get('t')))
  const bar = await player.getByLabel('Position').boundingBox()
  await page.mouse.move(bar.x + bar.width * 0.6, bar.y + bar.height / 2)
  const tip = page.locator('[data-testid=scrub-tip]')
  await tip.waitFor({ timeout: 10_000 })
  if (!/^(\d+:)?\d+:\d\d$/.test((await tip.locator('> span').textContent()).trim())) throw new Error(`the seek bar tip reads "${await tip.textContent()}"`)
  const frame = tip.locator('[data-testid=scrub-frame]')
  await frame.waitFor({ timeout: 10_000 })
  await page.waitForFunction((img) => img.complete && img.naturalWidth === 320, await frame.elementHandle())
  if (!frames.length || frames.some((t) => Number(t) % 10)) throw new Error(`frames asked off the 10 s grid: ${frames.join(', ')}`)
  await page.screenshot({ path: `${out}/player-${name}-scrub.png` })

  step('a quick sweep asks for the frame where the pointer rests, not every one it passed')
  const asked = frames.length
  for (let x = 0.1; x <= 0.9; x += 0.05) await page.mouse.move(bar.x + bar.width * x, bar.y + bar.height / 2, { steps: 1 })
  await page.waitForTimeout(600)
  if (frames.length - asked > 2) throw new Error(`a sweep asked for ${frames.length - asked} frames`)

  step('arrows pass the seek bar; OK adjusts it, and Back stops adjusting without closing the player')
  const seek = player.getByLabel('Position')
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

  if (name === 'chrome') {
    step('settings: a short drag right springs back, a longer one closes it (touch)')
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true })
    /** A finger from `x` to `x + dx`, 16 ms a move, still 150 ms before letting go (no flick). */
    const swipe = async (x, y, dx) => {
      const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: at, y }] })
      await touch('touchStart', x)
      for (let i = 1; i <= 12; i++) (await touch('touchMove', x + (dx * i) / 12), await page.waitForTimeout(16))
      await page.waitForTimeout(150)
      await touch('touchEnd')
    }
    await page.mouse.move(600, 400)
    await player.getByRole('button', { name: 'Settings' }).click()
    // Touched once it has slid in.
    await settings.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
    const box = await settings.boundingBox()
    const [x, y] = [box.x + box.width / 3, box.y + box.height / 2]
    await swipe(x, y, 40)
    await page.waitForTimeout(400)
    if (!(await settings.isVisible())) throw new Error('a short drag closed the settings')
    await swipe(x, y, box.width / 2)
    await settings.waitFor({ state: 'detached' })
    if ((await player.count()) !== 1) throw new Error('the drag closed the player too')
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  }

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

  step('episode list: play the second episode, still in the show’s colours')
  const pageAccent = await accent(page)
  await player.getByRole('button', { name: 'Episodes' }).click()
  const list = page.getByRole('dialog', { name: 'Episodes' })
  const current = list.locator('[aria-current="true"]')
  await current.getByText('Pilot').waitFor()
  if (!(await current.evaluate((el) => el === document.activeElement))) throw new Error('the playing episode is not focused')
  await page.screenshot({ path: `${out}/player-${name}-episodes.png` })
  await list.getByRole('button', { name: /Cat's in the Bag/ }).click()
  await player.getByRole('link', { name: "S01E02 · Cat's in the Bag...", exact: true }).waitFor({ timeout: 20_000 })
  await playingPast(page, 0.5)
  const episodeAccent = await accent(page)
  // Episodes take their season's or show's colours (the server's `colors`): the switch keeps them, never drops them.
  if (!pageAccent || episodeAccent !== pageAccent) throw new Error(`the accent went from ${pageAccent} to ${episodeAccent} for an episode of the same show`)

  step('Up next shows near the end; at the end, the post-play screen counts down and plays the next episode, the controls hidden')
  const upNext = page.getByRole('region', { name: 'Up next' })
  await upNext.waitFor({ timeout: 30_000 })
  await upNext.getByText('Up next · S01E03').waitFor()
  await upNext.getByRole('button', { name: 'Play now' }).waitFor()
  await page.screenshot({ path: `${out}/player-${name}-upnext.png` })
  await page.evaluate(() => {
    const v = document.querySelector('video')
    v.currentTime = Math.max(0, v.duration - 0.5)
  })
  const postPlay = page.getByRole('region', { name: 'Episode finished' })
  await postPlay.waitFor({ timeout: 10_000 })
  const playNext = postPlay.getByRole('button', { name: /^Play S01E03 · / })
  if (!(await playNext.evaluate((el) => el === document.activeElement))) throw new Error('the next episode is not focused after the episode')
  await postPlay.getByText(/^Plays in \d+ s$/).waitFor()
  await postPlay.getByText('Watched').waitFor()
  await page.screenshot({ path: `${out}/player-${name}-post-play.png` })
  await player.getByRole('link', { name: "S01E03 · ...and the Bag's in the River", exact: true }).waitFor({ timeout: 30_000 })
  await playingPast(page, 0.5)
  // The next episode opens as it ends: the controls stay out of the picture.
  if (!(await controlsHidden(player))) throw new Error('the next episode opened with the controls showing')
  await page.waitForTimeout(1_500)
  if (!(await controlsHidden(player))) throw new Error('the controls came up as the next episode started')

  step('a trackpad: two fingers left go back 10 s; a pinch out fills the screen, a pinch in fits the picture again')
  await page.mouse.move(720, 400)
  for (let i = 0; i < 2; i++) await page.mouse.wheel(40, 0)
  await player.getByTestId('skip-bubble').getByText(/^[−-]10 s$/).waitFor({ timeout: 2_000 })
  const fit = () => page.evaluate(() => getComputedStyle(document.querySelector('video')).objectFit)
  await page.waitForTimeout(300)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -60)
  await page.keyboard.up('Control')
  if ((await fit()) !== 'cover') throw new Error(`a pinch out left the picture at ${await fit()}`)
  await page.waitForTimeout(300)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, 60)
  await page.keyboard.up('Control')
  if ((await fit()) !== 'contain') throw new Error(`a pinch in left the picture at ${await fit()}`)

  step('→ with the controls hidden jumps forward, shows "+30 s" and leaves the controls hidden')
  await page.waitForFunction(() => document.querySelector('[data-controls]').classList.contains('opacity-0'))
  const before = await currentTime(page)
  // Looked at as it seeks: the episode is shorter than the skip, and its end shows the controls.
  await page.evaluate(() => document.querySelector('video').addEventListener('seeking', () => (window.hiddenAtSkip = document.querySelector('[data-controls]').classList.contains('opacity-0')), { once: true }))
  await page.keyboard.press('ArrowRight')
  const bubble = player.getByTestId('skip-bubble')
  await bubble.getByText('+30 s', { exact: true }).waitFor({ timeout: 2_000 })
  // The bubble can show a moment before the browser says it seeks.
  await page.waitForFunction(() => window.hiddenAtSkip !== undefined, null, { timeout: 2_000 })
  if (!(await page.evaluate(() => window.hiddenAtSkip))) throw new Error('a skip with the controls hidden showed them')
  await page.screenshot({ path: `${out}/player-${name}-skip.png` })
  await page.waitForFunction((t) => (document.querySelector('video')?.currentTime ?? 0) > t + 5 || document.querySelector('video')?.ended, before, { timeout: 20_000 })
  if (await upNext.count()) throw new Error('Up next shown after the last episode')

  step('Escape closes the player')
  await page.keyboard.press('Escape')
  await player.waitFor({ state: 'detached' })
  if ((await accent(page)) !== pageAccent) throw new Error(`the page kept the player's accent ${await accent(page)}`)

  step('Back once an episode counts as watched offers the next one, without a countdown; Back again closes')
  await page.goto(`${base}/title/thetvdb-81189~1e1`)
  await page.locator('main').getByRole('button', { name: /^(Resume|Play|From the start)\b/ }).first().click()
  await playingPast(page, 0.5)
  await page.evaluate(() => {
    const v = document.querySelector('video')
    v.currentTime = v.duration * 0.9
  })
  await upNext.waitFor({ timeout: 10_000 })
  await page.keyboard.press('Escape')
  await postPlay.waitFor()
  if (!(await postPlay.getByRole('button', { name: /^Play S01E02 · / }).evaluate((el) => el === document.activeElement))) throw new Error('the next episode is not focused after Back')
  if (await postPlay.getByText(/^Plays in/).count()) throw new Error('post-play counts down after Back')
  if (!(await page.evaluate(() => document.querySelector('video')?.paused))) throw new Error('the episode plays on behind post-play')
  await page.screenshot({ path: `${out}/player-${name}-post-play-back.png` })
  await page.keyboard.press('Escape')
  await player.waitFor({ state: 'detached' })

  if (movie) {
    // Firefox applies `default` to the first <track> of a load only: one added later stayed disabled, unloaded.
    step('a text subtitle shows its cue, also when chosen again after Off')
    await page.goto(`${base}/items/${movie}`)
    await page.locator('main').getByRole('button', { name: /^(Resume|Play|From the start)\b/ }).first().click()
    await playingPast(page, 0.5)
    await page.keyboard.press('k')
    await page.waitForFunction(() => document.querySelector('video')?.paused)
    await page.mouse.move(600, 400)
    await player.getByRole('button', { name: 'Settings' }).click()
    const choices = page.getByRole('dialog', { name: 'Settings' }).getByRole('radiogroup', { name: 'Subtitles' })
    const english = choices.getByRole('radio').filter({ hasNotText: 'Off' }).first()
    await english.click()
    await choices.getByRole('radio', { name: 'Off' }).click()
    await english.click()
    await page.keyboard.press('Escape')
    await page.getByRole('dialog', { name: 'Settings' }).waitFor({ state: 'detached' })
    // Inside the first cue (1–5 s).
    await page.evaluate(() => (document.querySelector('video').currentTime = 2))
    const shown = await page
      .waitForFunction(() => {
        const showing = [...document.querySelector('video').textTracks].filter((t) => t.mode === 'showing')
        return showing.length === 1 && showing[0].activeCues?.length === 1 && showing[0].activeCues[0].text
      }, null, { timeout: 15_000 })
      .catch(async () => {
        const tracks = await page.evaluate(() => [...document.querySelector('video').textTracks].map((t) => `${t.kind} ${t.mode} cues:${t.cues?.length ?? 'none'}`))
        throw new Error(`the chosen subtitle does not show its cue: ${tracks.join(', ') || 'no text track'}`)
      })
    if ((await shown.jsonValue()) !== 'Hello from the test') throw new Error(`the subtitle reads "${await shown.jsonValue()}"`)
    await page.mouse.move(5, 5)
    await page.waitForTimeout(3_500)
    await page.screenshot({ path: `${out}/player-${name}-subtitles.png` })
    await page.keyboard.press('Escape')
    await player.waitFor({ state: 'detached' })
  }

  step('TV mode: ← with the controls hidden shows "−10 s", twice "−20 s"; OK pauses and shows the controls')
  await page.goto(`${base}/?tv=1`)
  await page.goto(`${base}/title/thetvdb-81189~1e1`)
  await page.locator('main').getByRole('button', { name: /^(Resume|Play|From the start)\b/ }).first().click()
  await playingPast(page, 0.5)
  await page.waitForFunction(() => document.querySelector('[data-controls]')?.classList.contains('opacity-0'), null, { timeout: 10_000 })
  await page.keyboard.press('ArrowLeft')
  await player.getByTestId('skip-bubble').getByText('−10 s', { exact: true }).waitFor({ timeout: 2_000 })
  await page.keyboard.press('ArrowLeft')
  await player.getByTestId('skip-bubble').getByText('−20 s', { exact: true }).waitFor({ timeout: 2_000 })
  if (!(await controlsHidden(player))) throw new Error('a skip with the controls hidden showed them (TV)')
  await player.getByTestId('skip-bubble').waitFor({ state: 'detached', timeout: 3_000 })
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('video')?.paused, null, { timeout: 5_000 })
  if (await controlsHidden(player)) throw new Error('OK with the controls hidden did not show them')
  await page.keyboard.press('Escape')
  await player.waitFor({ state: 'detached' })

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] player test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
