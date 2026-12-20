// The desktop app's tray mini player: the app's window and the tray's (/tray) side by side, with Tauri's
// bridge stubbed: an event one window sends reaches the other. What plays in the app shows in the tray with
// its queue; the tray pauses, skips, reorders, jumps and adds songs; closing the window keeps the music
// playing and says so once; a search finds nothing, then the server is gone. The icon, and the window that
// hides instead of closing, are native (apps/desktop/src-tauri/src/tray.rs, main.rs): not walked here.
// Usage: SERVER=http://localhost:18802 SERVER_PID=… USER_NAME=… USER_PASSWORD=… APP_URL=… ALBUM=<Discovery's id> node tests/e2e/tray-player.mjs
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const server = process.env.SERVER ?? 'http://localhost:18802'
const app = process.env.APP_URL ?? 'http://localhost:4173'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const api = await session(server, process.env.USER_NAME, process.env.USER_PASSWORD)
const health = await (await fetch(`${server}/api/v1/health`)).json()

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await context.addInitScript(
  ([entry]) => {
    const label = location.pathname === '/tray' ? 'tray' : 'main'
    // The tray's window has no sign-in of its own, but shares the app's storage, as in Tauri.
    if (!localStorage.getItem('lithium-servers')) localStorage.setItem('lithium-servers', JSON.stringify([entry]))
    const callbacks = {}
    const handlers = {}
    let next = 1
    window.__calls = []
    window.__fire = (event, payload) => (handlers[event] ?? []).forEach((id) => callbacks[id]({ event, id: 1, payload }))
    // Tauri's event bus between the two windows.
    const bus = new BroadcastChannel('tauri-events')
    bus.onmessage = ({ data }) => data.to === label && window.__fire(data.event, data.payload)
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label }, currentWebview: { windowLabel: label, label } },
      transformCallback: (callback) => {
        const id = next++
        callbacks[id] = callback
        return id
      },
      invoke: async (command, args) => {
        window.__calls.push({ command, args })
        if (command === 'nearby_state') return { device: 'Test Mac', apps: [], servers: [] }
        if (command === 'tray_enabled') return localStorage.getItem('__tray') !== 'off'
        if (command === 'tray_enable') localStorage.setItem('__tray', args.on ? 'on' : 'off')
        if (command === 'plugin:event|emit_to') bus.postMessage({ to: args.target.label, event: args.event, payload: args.payload })
        if (command === 'plugin:event|listen') {
          ;(handlers[args.event] ??= []).push(args.handler)
          return 1
        }
        return null
      },
    }
  },
  [{ key: health.public_key, url: server, name: health.server_name, token: api.token, user: null }],
)
const errors = []
const main = await context.newPage()
main.on('pageerror', (e) => errors.push(`app: ${e.message}`))
await main.goto(`${app}/`)
await shown(main)
const tray = await context.newPage()
tray.on('pageerror', (e) => errors.push(`tray: ${e.message}`))
await tray.setViewportSize({ width: 400, height: 560 })

const calls = (page, command) => page.evaluate((command) => window.__calls.filter((c) => c.command === command), command)
const audio = () => main.evaluate(() => [...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 0))
const until = async (what, check, timeout = 15_000) => {
  let last
  for (const end = Date.now() + timeout; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) if ((last = await check()) === true) return
  fail(`${what}: ${JSON.stringify(last)}`)
}
const here = tray.getByRole('region', { name: 'Playing in Lithium' })
const upNext = tray.getByRole('list', { name: 'Up next' })
const rows = () => upNext.getByRole('button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label').replace(/^Play /, '').replace(/, (Daft Punk|Muse).*$/, '')))
/** The queue after the playing song, in order. */
const queued = (...titles) =>
  until(`the tray's queue isn't ${titles.join(' | ')}`, async () => {
    const got = await rows()
    return JSON.stringify(got) === JSON.stringify(titles) || got
  })

try {
  step('nothing plays: the tray says so')
  await tray.goto(`${app}/tray`)
  await tray.getByText('Nothing playing in Lithium').waitFor()

  step('an album plays in the app: the tray shows the song and what comes next')
  await main.goto(`${app}/title/s-${encodeURIComponent(health.public_key)}-${process.env.ALBUM}`)
  await shown(main)
  await main.getByRole('button', { name: 'Play', exact: true }).first().click()
  await until('the album doesn’t play', audio)
  await here.getByText('One More Time', { exact: true }).waitFor()
  const rest = 'Harder, Better, Faster, Stronger'
  await queued('Aerodynamic', 'Digital Love', rest)
  await tray.screenshot({ path: `${out}/tray-playing.png` })

  step('Pause and Play in the tray pause and play the app')
  await here.getByRole('button', { name: 'Pause' }).click()
  await until('the app still plays', async () => !(await audio()))
  await here.getByRole('button', { name: 'Play', exact: true }).click()
  await until('the app didn’t play again', audio)

  step('the volume, set in the tray')
  await here.getByRole('slider', { name: 'Volume' }).fill('0.3')
  // The app's own control: the sound itself may go through the equalizer's gain, not the element's volume.
  const volume = main.getByRole('slider', { name: 'Volume' }).first()
  await until('the app’s volume didn’t follow', async () => Math.abs(Number(await volume.inputValue()) - 0.3) < 0.01 || (await volume.inputValue()))

  step('from the keyboard: Alt+↓ moves a song later, Enter plays one, Space pauses')
  await upNext.getByRole('button', { name: /^Play Aerodynamic/ }).focus()
  await tray.keyboard.press('Alt+ArrowDown')
  await queued('Digital Love', 'Aerodynamic', rest)
  await until('the keys left the moved song', () => tray.evaluate(() => /^Play Aerodynamic/.test(document.activeElement?.getAttribute('aria-label') ?? '') || document.activeElement?.outerHTML.slice(0, 80)))
  await tray.keyboard.press('Enter')
  await here.getByText('Aerodynamic', { exact: true }).waitFor()
  await queued(rest)
  await until('the chosen song doesn’t play', audio)
  // As the tray opens: the keys are on the panel itself.
  await tray.evaluate(() => window.__fire('tauri://focus', null))
  await until('the keys aren’t on the panel', () => tray.evaluate(() => document.activeElement?.tagName === 'MAIN'))
  await tray.keyboard.press('Space')
  await until('Space didn’t pause the app', async () => !(await audio()))
  await tray.keyboard.press('Space')
  await until('Space didn’t play the app', audio)

  step('typing finds a song, put right after this one; then one added to the queue, after it and before the album')
  await tray.keyboard.type('Bliss')
  await tray.getByRole('button', { name: 'Play next: Bliss' }).click()
  await queued('Bliss', rest)
  await tray.getByRole('button', { name: 'Add' }).click()
  await tray.getByRole('searchbox', { name: 'Search songs, albums and artists' }).fill('New Born')
  await tray.getByRole('button', { name: 'Add to queue: New Born' }).click()
  await queued('Bliss', 'New Born', rest)

  step('Next, then a search that finds nothing; Escape goes back, then hides the tray')
  await here.getByRole('button', { name: 'Next' }).click()
  await here.getByText('Bliss', { exact: true }).waitFor()
  await tray.getByRole('button', { name: 'Add' }).click()
  await tray.getByRole('searchbox').fill('zzzz nothing')
  await tray.getByText('No music matches “zzzz nothing”.').waitFor()
  await tray.keyboard.press('Escape')
  await upNext.waitFor()
  if ((await calls(tray, 'tray_hide')).length) fail('Escape in the search hid the tray')
  await tray.keyboard.press('Escape')
  await until('Escape doesn’t hide the tray', async () => (await calls(tray, 'tray_hide')).length === 1)

  step('the window closes: the music goes on, and a note says where Lithium is, once')
  await main.evaluate(() => window.__fire('window-hidden', null))
  await until('no note', async () => (await calls(main, 'notify')).some((c) => c.args.title === 'Lithium is still running'))
  await main.evaluate(() => window.__fire('window-hidden', null))
  if (!(await audio())) fail('the music stopped with the window')
  if ((await calls(main, 'notify')).filter((c) => c.args.title === 'Lithium is still running').length !== 1) fail('the note came twice')
  await tray.getByRole('button', { name: 'Open Lithium' }).click()
  await until('Open Lithium opens nothing', async () => (await calls(tray, 'tray_open_main')).length === 1)

  step('Settings › Playback turns the tray player off, and it stays off')
  const settings = await context.newPage()
  settings.on('pageerror', (e) => errors.push(`settings: ${e.message}`))
  await settings.goto(`${app}/settings/playback`)
  const section = settings.getByRole('region', { name: 'Tray player' })
  const toggle = section.getByRole('switch')
  await section.getByRole('button', { expanded: false }).click()
  await toggle.and(settings.locator('[aria-checked=true]:enabled')).click()
  await until('the app isn’t told', async () => (await calls(settings, 'tray_enable')).some((c) => c.args.on === false))
  await settings.reload()
  await section.getByRole('button', { expanded: false }).click()
  await toggle.and(settings.locator('[aria-checked=false]:enabled')).waitFor()
  await settings.close()

  step('the server is gone: the tray’s search says it didn’t answer')
  process.kill(Number(process.env.SERVER_PID), 'SIGTERM')
  await tray.getByRole('button', { name: 'Add' }).click()
  await tray.getByRole('searchbox').fill('Bliss')
  await tray.getByText('The server didn’t answer. Try again in a moment.').waitFor()

  if (errors.length) fail(`page errors:\n${errors.join('\n')}`)
  step('done')
} catch (e) {
  for (const [name, page] of [['app', main], ['tray', tray]]) await page.screenshot({ path: `${out}/tray-failed-${name}.png` }).catch(() => {})
  throw e
} finally {
  await browser.close()
}
