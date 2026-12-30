// The play queue: Shuffle a library, Space plays and pauses from anywhere but a field, Play next / Add to queue from track rows, the queue panel
// (reorder, remove, clear), Repeat one, a restart restores it, videos play full screen and the queue
// goes on, and item menus open by right-click, Shift+F10, a held Enter and a long touch, and the media keys (with their setting).
// The panel opens at the playing entry, the two before it above.
// Play next and Add to queue play before the rest of an album, under their own heading.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db CLIPS=…/clips BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/queue.mjs
// The server has an `alex` owner account and a Music library with an album of 2+ tracks; CLIPS is a
// folder of two short videos, Clip 1 and Clip 2, added as a "Queue clips" library when missing.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const db = process.env.DB
const clips = process.env.CLIPS
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', db, statement]).toString().trim()
const [musicId, albumId] = sql(
  `SELECT a.library_id, a.id FROM items a WHERE a.kind = 'album' AND (SELECT count(*) FROM items t WHERE t.parent_id = a.id) >= 2 LIMIT 1`,
).split('|')
const tracks = sql(`SELECT title FROM items WHERE parent_id = ${albumId} ORDER BY index_number`).split('\n')
const albumTitle = sql(`SELECT title FROM items WHERE id = ${albumId}`)
const firstTrackId = sql(`SELECT id FROM items WHERE parent_id = ${albumId} ORDER BY index_number LIMIT 1`)

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: name !== 'webkit' })
  // Records the media keys' handlers, so the test can press them.
  await context.addInitScript(() => {
    const session = navigator.mediaSession
    if (!session) return
    window.__mediaHandlers = {}
    const set = session.setActionHandler.bind(session)
    session.setActionHandler = (action, handler) => {
      window.__mediaHandlers[action] = handler
      set(action, handler)
    }
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  await page.waitForLoadState('networkidle')
  // The page's own server isn't kept in lithium-servers: its key comes from the server.
  const key = (await (await page.request.get(`${base}/api/v1/health`)).json()).public_key
  let clipsId = sql(`SELECT id FROM libraries WHERE name = 'Queue clips'`)
  if (!clipsId) {
    const made = await page.request.post(`${base}/api/v1/libraries`, { data: { name: 'Queue clips', kind: 'other', folders: [clips] } })
    if (!made.ok()) throw new Error(`clips library: ${made.status()}`)
    clipsId = String((await made.json()).id)
    for (let i = 0; i < 40 && sql(`SELECT count(*) FROM items WHERE library_id = ${clipsId} AND kind = 'video'`) !== '2'; i++) await page.waitForTimeout(500)
  }
  const bar = page.getByRole('region', { name: /Now playing/ })
  const audioTime = () => page.evaluate(() => document.querySelector('audio')?.currentTime ?? -1)
  const panel = page.getByRole('dialog', { name: 'Queue' })
  const queued = () => panel.getByRole('list', { name: 'Queue' }).locator('[data-queue-key]').evaluateAll((rows) => rows.map((r) => r.querySelector('.font-medium')?.textContent))

  // Which file each playback session plays (started when needed, or ahead for the next song).
  const sessionFile = new Map()
  page.on('response', async (r) => {
    const file = /\/files\/(\d+)\/playback/.exec(r.url())
    if (file && r.request().method() === 'POST' && r.ok()) sessionFile.set((await r.json().catch(() => ({}))).session_id, file[1])
  })

  step('Shuffle on the music library plays in the bar')
  await page.goto(`${base}/libraries/${key}/${musicId}`)
  await page.getByRole('button', { name: 'Shuffle', exact: true }).click()
  await bar.waitFor({ timeout: 15000 })
  await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.3, null, { timeout: 15000 })

  // The song shown in the bar plays its own file.
  const playsItsOwnFile = async () => {
    const shownTitle = (await bar.getAttribute('aria-label')).replace(/^Now playing: /, '')
    const fileOf = sql(`SELECT f.id FROM media_files f JOIN items i ON i.id = f.item_id WHERE i.kind = 'track' AND i.title = '${shownTitle.replaceAll("'", "''")}' LIMIT 1`)
    // A song held whole in memory plays from a blob: it is that file when it has its size.
    const held = await page.evaluate(async () => {
      const src = document.querySelector('audio')?.src ?? ''
      return src.startsWith('blob:') ? (await (await fetch(src)).blob()).size : null
    })
    if (held != null) {
      const size = Number(sql(`SELECT size FROM media_files WHERE id = ${fileOf}`))
      if (held !== size) throw new Error(`“${shownTitle}” (file ${fileOf}, ${size} bytes) plays a song held in memory of ${held} bytes`)
      return
    }
    const playingSession = await page.evaluate(() => /\/playback\/([0-9a-f]+)\//.exec(document.querySelector('audio')?.src ?? '')?.[1])
    if (sessionFile.get(playingSession) !== fileOf) throw new Error(`“${shownTitle}” (file ${fileOf}) plays session ${playingSession} of file ${sessionFile.get(playingSession)}`)
  }

  step('Next plays the next song’s own file, not the one before it under the new title')
  await bar.getByRole('button', { name: 'Next track' }).click()
  await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.3, null, { timeout: 15000 })
  await playsItsOwnFile()

  if (name !== 'webkit') {
    // iPhone and iPad, locked, let only the element already playing go on (Chrome can't show that: it checks the element).
    step('at a song’s end, the next one plays on in the same audio element, its own file')
    // The next song is made ready a moment after this one starts.
    await page.waitForTimeout(2500)
    const was = await bar.getAttribute('aria-label')
    await page.evaluate(() => {
      const audio = document.querySelector('audio')
      window.__ended = audio
      audio.currentTime = audio.duration - 0.5
    })
    await page.waitForFunction((label) => document.querySelector('[role=region][aria-label^="Now playing"]')?.getAttribute('aria-label') !== label, was, { timeout: 15000 })
    await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.3, null, { timeout: 15000 })
    if (!(await page.evaluate(() => document.querySelector('audio') === window.__ended))) throw new Error('the next song started in another audio element')
    await playsItsOwnFile()

    step('a song paused while it waits for data shows Play, not a spinner')
    await page.evaluate(() => document.querySelector('audio').dispatchEvent(new Event('waiting')))
    await bar.locator('.animate-spin').waitFor()
    await page.evaluate(() => document.querySelector('audio').pause())
    await bar.locator('.animate-spin').waitFor({ state: 'detached', timeout: 3000 })
    await bar.getByRole('button', { name: /^Play / }).click()
    await page.waitForFunction(() => document.querySelector('audio')?.paused === false)
  }

  step('Space pauses and plays the bar, from the page and from a button')
  const audioPaused = () => page.evaluate(() => document.querySelector('audio')?.paused)
  await page.evaluate(() => document.activeElement?.blur?.())
  await page.keyboard.press('Space')
  await page.waitForFunction(() => document.querySelector('audio')?.paused === true)
  await page.keyboard.press('Space')
  await page.waitForFunction(() => document.querySelector('audio')?.paused === false)
  await bar.getByRole('button', { name: 'Queue (Q)' }).focus()
  await page.keyboard.press('Space')
  await page.waitForFunction(() => document.querySelector('audio')?.paused === true)
  if (await panel.isVisible()) throw new Error('Space on a button should pause the music, not press it')
  await page.keyboard.press('Space')
  await page.waitForFunction(() => document.querySelector('audio')?.paused === false)

  step('the seek bar is passed through with the arrows; OK adjusts it, Back stops without closing')
  await bar.getByRole('button', { name: /^Pause / }).click()
  const seek = bar.getByLabel('Position')
  // Keys from here (after the mouse, the first arrow goes to the page's first media): Tab from Play to Next track.
  await bar.getByRole('button', { name: /^Play / }).focus()
  await page.keyboard.press('Tab')
  if ((await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) !== 'Next track') throw new Error('Tab from Play should reach Next track')
  await page.keyboard.press('ArrowRight')
  if (!(await seek.evaluate((el) => el === document.activeElement))) throw new Error(`Right from Next track should reach the seek bar, not ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200))}`)
  const before = await audioTime()
  await page.keyboard.press('ArrowRight')
  const leftTo = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
  if (leftTo === 'Position' || !(await bar.evaluate((b) => b.contains(document.activeElement)))) throw new Error(`Right from the seek bar went to ${leftTo}`)
  if ((await audioTime()) !== before) throw new Error('passing through the seek bar changed the position')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  if ((await seek.getAttribute('data-adjusting')) === null) throw new Error('OK should start adjusting the seek bar')
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction((t) => (document.querySelector('audio')?.currentTime ?? t) > t + 0.5, before, { timeout: 5000 })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  if (!(await bar.isVisible())) throw new Error('Back while adjusting closed the music bar')
  if (!(await seek.evaluate((el) => el === document.activeElement && !el.hasAttribute('data-adjusting')))) throw new Error('Back should stop adjusting and keep focus on the seek bar')

  step('while adjusting, arrows move the handle freely; OK applies the new position')
  const from = await audioTime()
  await page.keyboard.press('Enter')
  // The test tracks are short: one Left (10 s back) after the step above moved forward.
  await page.keyboard.press('ArrowLeft')
  const handle = Number(await seek.inputValue())
  if (handle > from - 5) throw new Error(`Left moved the handle to ${handle} from ${from}`)
  if (Math.abs((await audioTime()) - from) > 1) throw new Error('the track sought before the handle settled')
  await page.keyboard.press('Enter')
  await page.waitForFunction((t) => Math.abs((document.querySelector('audio')?.currentTime ?? -99) - t) < 1.5, handle, { timeout: 5000 })
  await bar.getByRole('button', { name: /^Play / }).click()

  step('Play next and Add to queue from the album’s track rows')
  await page.goto(`${base}/title/s-${key}-${albumId}`)
  await page.getByRole('button', { name: 'Play', exact: true }).waitFor()
  const more = await page.locator('header').getByRole('button', { name: 'More actions' }).count()
  if (more !== 1) throw new Error(`the title header has ${more} "More actions" buttons`)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.waitForFunction((t) => document.querySelector('[role=region][aria-label^="Now playing"]')?.textContent?.includes(t), tracks[0])
  await page.getByRole('button', { name: new RegExp(`^(Play|Pause) ${tracks[1]}`) }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Add to queue' }).click()
  await page.getByRole('button', { name: new RegExp(`^(Play|Pause) ${tracks[0]}`) }).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Play next' }).click()
  await page.keyboard.press('q')
  await panel.waitFor()
  const order = await queued()
  // Play queues the whole album. Play next goes right after the current song, Add to queue after
  // the person's additions: both play before the rest of the album.
  if (JSON.stringify(order) !== JSON.stringify([tracks[0], tracks[0], tracks[1], ...tracks.slice(1)])) throw new Error(`queue order: ${order}`)
  const headings = await panel.getByRole('heading', { level: 3 }).allTextContents()
  if (JSON.stringify(headings) !== JSON.stringify(['Next in queue', `Then, from ${albumTitle}`])) throw new Error(`queue headings: ${headings}`)
  // Once it has slid in (400 ms).
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/queue-${name}-panel.png` })
  // Along the right edge, full height, wider than the video player's Settings (24rem), as that panel.
  const placed = await panel.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { right: innerWidth - r.right, top: r.top, bottom: innerHeight - r.bottom, width: r.width }
  })
  if (placed.right > 13 || placed.top > 13 || placed.bottom > 13 || placed.width < 500 || placed.width > 600) throw new Error(`the queue isn't a panel along the right edge: ${JSON.stringify(placed)}`)

  step('holding Left goes to the sidebar’s first item (Home); holding Right opens the queue')
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached' })
  const trackButton = page.locator('main').getByRole('button', { name: new RegExp(`^(Play|Pause) ${tracks[1]}`) }).first()
  // Playwright sends a second keydown of a key still down as a repeat, as a held key does.
  const hold = async (key) => {
    await page.keyboard.down(key)
    await page.waitForTimeout(600)
    await page.keyboard.down(key)
    await page.keyboard.up(key)
  }
  await trackButton.focus()
  await hold('ArrowLeft')
  const home = await page.evaluate(() => {
    const el = document.activeElement
    return !!el?.closest('[data-nav-list]') && el.textContent?.trim() === 'Home'
  })
  if (!home) throw new Error('holding Left did not reach the sidebar’s Home')
  await trackButton.focus()
  await hold('ArrowRight')
  await panel.waitFor()

  step('Alt+↓ moves a row, Remove and Clear up next')
  const rows = panel.locator('[data-queue-key]')
  await rows.nth(1).focus()
  await page.keyboard.press('Alt+ArrowDown')
  if ((await queued()).join() !== [tracks[0], tracks[1], tracks[0], ...tracks.slice(1)].join()) throw new Error(`after move: ${await queued()}`)
  if (!(await rows.nth(2).evaluate((el) => el === document.activeElement))) throw new Error('focus did not follow the moved row')
  await panel.getByRole('button', { name: `Remove ${tracks[1]}` }).first().click()
  if ((await queued()).length !== tracks.length + 1) throw new Error(`after remove: ${await queued()}`)
  await panel.getByRole('button', { name: 'Clear up next' }).click()
  if ((await queued()).length !== 1) throw new Error(`after clear: ${await queued()}`)

  step('Crossfade from the queue, with the keyboard: the songs’ length, the same as in Settings → Playback')
  const fade = panel.getByRole('button', { name: /^Crossfade · / })
  await fade.focus()
  await page.keyboard.press('Enter')
  const fading = page.getByRole('dialog', { name: 'Crossfade' })
  await fading.getByText('Between videos').waitFor()
  // As every slider with the D-pad: OK to adjust it, the arrows, OK to apply.
  await fading.getByRole('slider', { name: 'Crossfade between songs' }).focus()
  await page.keyboard.press('Enter')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await panel.getByRole('button', { name: 'Crossfade · 4 s' }).waitFor()
  const settings = await context.newPage()
  await settings.goto(`${base}/settings/playback`)
  // The songs' card says it (the videos' says Off).
  await settings.getByText('4 seconds', { exact: true }).first().waitFor()
  await settings.close()
  // Off again, for the steps after; Escape closes the popover, not the queue.
  await fading.getByRole('slider', { name: 'Crossfade between songs' }).focus()
  await page.keyboard.press('Enter')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await panel.getByRole('button', { name: 'Crossfade · Off' }).waitFor()
  await page.keyboard.press('Escape')
  await fading.waitFor({ state: 'detached' })
  if (!(await panel.isVisible())) throw new Error('Escape in the crossfade closed the queue too')

  step('Repeat one starts the song over at its end')
  await panel.getByRole('button', { name: /^Repeat/ }).click() // all
  await panel.getByRole('button', { name: /^Repeat/ }).click() // one
  await page.keyboard.press('Escape')
  // The song's end must be reachable first: a slow CI runner may still be converting or loading it.
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio')
    return audio && Number.isFinite(audio.duration) && audio.seekable.length > 0 && audio.seekable.end(audio.seekable.length - 1) >= audio.duration - 0.5
  }, null, { timeout: 30000 })
  await page.evaluate(() => {
    const audio = document.querySelector('audio')
    audio.currentTime = audio.duration - 0.3
  })
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio')
    return audio && audio.currentTime > 0.2 && audio.currentTime < 3
  }, null, { timeout: 30000 })

  step('a reload restores the queue in the same music bar, paused, with Play even before anything loads (as on iPhone)')
  // iPhone and iPad load nothing of a song until it plays: here its file never answers.
  const songFile = /\/playback\/[0-9a-f]+\/file/
  await page.route(songFile, () => {})
  await page.reload()
  const restored = page.getByRole('region', { name: `Now playing: ${tracks[0]}` })
  await restored.getByLabel('Position').waitFor()
  await page.waitForTimeout(1500)
  if (!(await page.evaluate(() => { const a = document.querySelector('audio'); return !!a && a.paused && a.currentTime < 0.5 }))) throw new Error('a restored queue should wait, paused, in the music bar')
  if (await restored.locator('.animate-spin').count()) throw new Error('a restored song shows a spinner until it loads')
  await restored.getByRole('button', { name: `Play ${tracks[0]}` }).waitFor()
  await page.unroute(songFile)

  step('a restored song whose details don’t load (the server not reached as the app wakes) offers Play, which tries again')
  const details = (url) => url.pathname === `/api/v1/items/${firstTrackId}`
  await page.route(details, (route) => route.abort())
  await page.reload()
  await restored.getByRole('button', { name: `Play ${tracks[0]}` }).waitFor({ timeout: 15000 })
  await page.unroute(details)
  await restored.getByRole('button', { name: `Play ${tracks[0]}` }).click()
  await page.waitForFunction(() => { const a = document.querySelector('audio'); return !!a && !a.paused && a.currentTime > 0.3 }, null, { timeout: 15000 })
  await restored.getByRole('button', { name: 'Stop and close the player' }).click()

  step('videos play full screen, and the queue goes on to the next one')
  await page.goto(`${base}/libraries/${key}/${clipsId}`)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  const player = page.getByRole('dialog', { name: /^Playing Clip 1/ })
  await player.waitFor({ timeout: 15000 })
  // From one video to the next, something black covers the page all along (no flash of the UI).
  await page.evaluate(() => {
    window.__playerGap = false
    new MutationObserver(() => {
      if (!document.querySelector('[data-player]')) window.__playerGap = true
    }).observe(document.body, { childList: true, subtree: true })
  })
  await page.getByRole('dialog', { name: /^Playing Clip 2/ }).waitFor({ timeout: 20000 })
  if (await page.evaluate(() => window.__playerGap)) throw new Error('the page showed between the two videos')
  await page.screenshot({ path: `${out}/queue-${name}-video.png` })
  // Closed, it plays on in the bar (minimized-video.mjs), whose close button clears the queue.
  await page.getByRole('button', { name: 'Close player' }).click()
  await page.getByRole('region', { name: /^Playing Clip 2/ }).getByRole('button', { name: 'Stop and clear the queue' }).click()

  step('item menus: right-click, Shift+F10, Enter held, and a short Enter still opens')
  const tile = page.getByRole('link', { name: /Clip 1/ }).first()
  // Esc closes the menu; it fades out, then focus is back on the tile.
  const closeMenu = async () => {
    await page.keyboard.press('Escape')
    await page.getByRole('menu').waitFor({ state: 'detached' })
    await tile.evaluate((el) => new Promise((done) => (function check() { el === document.activeElement ? done() : requestAnimationFrame(check) })()))
  }
  await tile.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Add to queue' }).waitFor()
  await closeMenu()
  await page.keyboard.press('Shift+F10')
  await page.getByRole('menuitem', { name: 'Play next' }).waitFor()
  await closeMenu()
  const here = page.url()
  await page.keyboard.down('Enter')
  await page.waitForTimeout(700)
  await page.keyboard.up('Enter')
  await page.getByRole('menuitem', { name: 'Play', exact: true }).waitFor()
  if (page.url() !== here) throw new Error('a held Enter must not open the tile')
  await closeMenu()
  await page.keyboard.press('Enter')
  await page.waitForFunction((was) => location.href !== was, here)

  if (name !== 'webkit') {
    step('a long touch opens the menu without opening the tile')
    await page.goBack()
    const target = page.getByRole('link', { name: /Clip 2/ }).first()
    await target.waitFor()
    // The page transition from Back finishes before the tile is where a finger would be (endless ones, like the backdrop's glow, never do).
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-navigating') && document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity))
    // Back also restores the scroll position: touch the tile only once it stays put.
    let box = await target.boundingBox()
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(150)
      const now = await target.boundingBox()
      if (now.x === box.x && now.y === box.y) break
      box = now
    }
    const cdp = await context.newCDPSession(page)
    const point = [{ x: box.x + box.width / 2, y: box.y + box.height / 3 }]
    // Until the tile is what a finger there would touch (a slower machine is still ending Back's transition).
    let hit
    for (let i = 0; i < 30 && hit !== ''; i++) {
      if (i) await page.waitForTimeout(150)
      hit = await target.evaluate((el, [{ x, y }]) => { const at = document.elementFromPoint(x, y); return el.contains(at) ? '' : at?.outerHTML.slice(0, 120) ?? 'nothing' }, point)
    }
    if (hit) throw new Error(`the touch would land on ${hit}, not the tile`)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point })
    // Held well past the browser's long-press delay, which a busy CI machine stretches.
    await page.waitForTimeout(1500)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.getByRole('menuitem', { name: 'Add to queue' }).waitFor()
    await page.waitForTimeout(400)
    if (!page.url().endsWith(`/libraries/${key}/${clipsId}`)) throw new Error(`a long touch opened the tile: ${page.url()}`)
    await page.screenshot({ path: `${out}/queue-${name}-touch-menu.png` })
  }

  if (name !== 'webkit') {
    step('media keys pause, play and skip the bar (by song, not ⟲ / ⟳); turned off in Settings, Lithium lets them go')
    await page.goto(`${base}/libraries/${key}/${musicId}`)
    await page.getByRole('button', { name: 'Shuffle', exact: true }).click()
    await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.3, null, { timeout: 15000 })
    // Headless Chrome has no system controls to press: call the handlers Lithium registered.
    const press = (action) => page.evaluate((a) => { const h = window.__mediaHandlers[a]; if (!h) return 'unset'; h({ action: a }) }, action)
    if ((await press('pause')) === 'unset') throw new Error('no media keys registered while playing')
    // A song offers previous / next, not ⟲ / ⟳ (iOS shows one pair or the other).
    if (await page.evaluate(() => !!window.__mediaHandlers.seekforward || !!window.__mediaHandlers.seekbackward)) throw new Error('a song offers ⟲ / ⟳')
    await page.waitForFunction(() => document.querySelector('audio')?.paused === true)
    await press('play')
    await page.waitForFunction(() => document.querySelector('audio')?.paused === false)
    step('paused by the system while the page slept (its `pause` unheard): the lock screen’s Play still plays, and back in front the bar shows Play')
    // The sound stops without the player hearing it, as on iOS when a call or the lock screen pauses an app put away.
    const unheardPause = () =>
      page.evaluate(() => {
        const audio = document.querySelector('audio')
        audio.addEventListener('pause', (e) => e.stopImmediatePropagation(), { once: true, capture: true })
        audio.pause()
      })
    const bar = page.getByRole('region', { name: /Now playing/ })
    await unheardPause()
    await bar.getByRole('button', { name: /^Pause / }).waitFor()
    await press('play')
    await page.waitForFunction(() => document.querySelector('audio')?.paused === false)
    await unheardPause()
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await bar.getByRole('button', { name: /^Play / }).waitFor({ timeout: 3000 })
    await press('play')
    await page.waitForFunction(() => document.querySelector('audio')?.paused === false)
    await bar.getByRole('button', { name: /^Pause / }).waitFor()
    const playing = await bar.getAttribute('aria-label')
    await press('nexttrack')
    await page.waitForFunction((was) => document.querySelector('[role="region"][aria-label^="Now playing"]')?.getAttribute('aria-label') !== was, playing)
    await page.waitForFunction(() => !!navigator.mediaSession.metadata?.title)
    await page.goto(`${base}/settings/playback`)
    await page.getByRole('button', { name: /^Media keys/ }).click()
    await page.getByRole('switch', { name: 'Control playback with media keys' }).click()
    await page.waitForFunction(() => window.__mediaHandlers.play === null && navigator.mediaSession.metadata === null)
  }

  step('a long queue (923 entries) scrolls to its very end, every row its own height')
  const long = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('lithium-queue') ?? 'null')
    if (!saved?.items?.length) return null
    saved.items = Array.from({ length: 923 }, (_, i) => ({ ...saved.items[0], key: `long-${i}` }))
    saved.index = 0
    saved.original = undefined
    return JSON.stringify(saved)
  })
  if (!long) throw new Error('no saved queue to make a long one from')
  const longPage = await context.newPage()
  // Before the app reads it; the page saves its own queue as it closes.
  await longPage.addInitScript((value) => localStorage.setItem('lithium-queue', value), long)
  await longPage.goto(`${base}/`)
  await longPage.waitForTimeout(1500)
  await longPage.keyboard.press('q')
  const longList = longPage.getByRole('dialog', { name: 'Queue' }).getByRole('list', { name: 'Queue' })
  await longList.waitFor()
  for (let i = 0; i < 30; i++) {
    await longList.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await longPage.waitForTimeout(150)
  }
  const end = await longList.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const rows = [...el.querySelectorAll('[data-queue-key]')]
    const seen = rows.findLastIndex((row) => { const b = row.getBoundingClientRect(); return b.bottom > box.top && b.top < box.bottom })
    return { rows: rows.length, last: seen, squeezed: rows.filter((row) => row.getBoundingClientRect().height < 40).length }
  })
  if (end.rows !== 923 || end.last !== 922 || end.squeezed) throw new Error(`a long queue's end can't be reached: ${JSON.stringify(end)}`)
  await longPage.close()

  step('the queue opens at the playing entry, the two before it above; near the start or the end, it stays in view')
  for (const index of [0, 1, 2, 300, 922]) {
    const at = await context.newPage()
    // The panel closed: left open by the page before, it would open by itself, over the music bar.
    await at.addInitScript((value) => {
      localStorage.setItem('lithium-queue', value)
      localStorage.removeItem('lithium-queue-panel')
    }, JSON.stringify({ ...JSON.parse(long), index }))
    await at.goto(`${base}/`)
    await shown(at)
    await at.getByRole('region', { name: /Now playing/ }).waitFor()
    await at.keyboard.press('q')
    const atList = at.getByRole('dialog', { name: 'Queue' }).getByRole('list', { name: 'Queue' })
    await atList.waitFor()
    // Once it has slid in (400 ms) and its rows are drawn.
    await at.waitForTimeout(700)
    const seen = await atList.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const rows = [...el.querySelectorAll('[data-row]')]
      const now = el.querySelector('[aria-current]').closest('[data-row]').getBoundingClientRect()
      return {
        first: rows.findIndex((row) => row.getBoundingClientRect().top >= box.top),
        gap: rows.find((row) => row.getBoundingClientRect().top >= box.top).getBoundingClientRect().top - box.top,
        inView: now.top >= box.top && now.bottom <= box.bottom,
        atEnd: el.scrollTop + el.clientHeight >= el.scrollHeight - 1,
      }
    })
    const right = index === 922 ? seen.atEnd : seen.first === Math.max(0, index - 2) && seen.gap < 16
    if (!seen.inView || !right) throw new Error(`the queue at entry ${index} opened at ${JSON.stringify(seen)}`)
    if (index === 300) await at.screenshot({ path: `${out}/queue-${name}-opened-at-current.png` })
    await at.close()
  }

  if (errors.length) throw new Error(errors.join('\n'))
  await browser.close()
  console.log(`✓ [${name}] queue`)
}

for (const name of browsers) await run(name)
