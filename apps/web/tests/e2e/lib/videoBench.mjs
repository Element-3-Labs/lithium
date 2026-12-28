// The video playback benchmark: the 6-minute film plays through bad networks (tunnels short and long,
// the device offline, a flaky link, slow links, a long pause, the server forgetting the session, a seek
// storm), and each scenario is measured: time to the first frame, stalls, buffer ahead, recovery once the
// network is back, errors shown, progress saved. A scenario below its bar fails the script.
// VIDEO_MODE=direct (the file as it is) or converted (4 Mb/s: the server converts it to HLS).
// Usage: BASE_URL=… OUT_DIR=… VIDEO_MODE=direct BROWSERS=chrome node tests/e2e/playback-video.mjs
// (run.mjs: playback-direct and playback-converted; they add the "Bench films" library first).
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './pages.mjs'
import { benchApi, measure, network, now, probeScript, recovery, report, samplesSince, signedIn } from './network.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.'
const mode = process.env.VIDEO_MODE ?? 'direct'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
const only = process.env.SCENARIOS?.split(',')
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const api = await benchApi(base)
const key = api.key
const library = (await api('GET', '/libraries')).find((l) => l.name === 'Bench films')
const listing = await api('GET', `/libraries/${library.id}/items`)
const film = (listing.items ?? listing).find((i) => /Long Run/.test(i.title))
if (!film) throw new Error('the bench film is missing')

/**
 * The scenarios. `run` plays the film through its condition and returns the moment the network was back
 * (for recovery), and when the person paused. `bar` lists what's wrong with the numbers.
 */
const common = (m, r) => [m.errorSeen && 'an error was shown', r.recoverySeconds == null && 'never played on'].filter(Boolean)
const scenarios = [
  {
    name: 'baseline',
    run: async ({ page }) => void (await page.waitForTimeout(20_000)),
    bar: (m, r) => [...common(m, r), r.firstFrameSeconds > (mode === 'direct' ? 6 : 10) && 'slow to start', m.stalls > 0 && 'stalled'],
  },
  {
    name: 'tunnel 20 s',
    run: async ({ page, net }) => {
      await page.waitForTimeout(30_000)
      await net.tunnel()
      await page.waitForTimeout(20_000)
      await net.clear()
      return { back: await now(page) }
    },
    bar: (m, r) => [...common(m, r), m.longestStallSeconds > 3 && 'the buffer did not cover 20 s', r.recoverySeconds > 10 && 'slow to recover'],
  },
  {
    name: 'tunnel 90 s',
    run: async ({ page, net }) => {
      await page.waitForTimeout(30_000)
      await net.tunnel()
      await page.waitForTimeout(90_000)
      await net.clear()
      return { back: await now(page) }
    },
    bar: (m, r) => [...common(m, r), r.recoverySeconds > 15 && 'slow to recover', !r.progressSaved && 'progress lost'],
  },
  {
    name: 'device offline 30 s',
    modes: ['direct'],
    run: async ({ page, net }) => {
      await page.waitForTimeout(20_000)
      await net.offline(true)
      await page.waitForTimeout(30_000)
      await net.clear()
      return { back: await now(page) }
    },
    bar: (m, r) => [...common(m, r), r.recoverySeconds > 10 && 'slow to recover', !r.progressSaved && 'progress lost'],
  },
  {
    name: 'flaky (20% fail)',
    run: async ({ page, net }) => {
      net.flaky(0.2, 400)
      await page.waitForTimeout(60_000)
      await net.clear()
    },
    bar: (m, r) => [...common(m, r), m.stallSeconds > 5 && 'stalled too long'],
  },
  {
    // The player's own code fails to load, twice: asked again, as any request.
    name: 'player code lost',
    modes: ['converted'],
    setup: ({ page }) => page.route(/\/assets\/hls-[^/]*\.js$/, (route) => route.abort('connectionreset'), { times: 2 }),
    run: async ({ page }) => void (await page.waitForTimeout(10_000)),
    bar: (m, r) => [...common(m, r), r.firstFrameSeconds > 20 && 'slow to start'],
  },
  {
    name: 'paused 100 s',
    modes: ['direct'],
    run: async ({ page }) => {
      await page.waitForTimeout(10_000)
      const from = await now(page)
      await page.evaluate(() => [...window.__bench.media].find((m) => !m.paused)?.pause())
      await page.waitForTimeout(100_000)
      await page.keyboard.press('k')
      const back = await now(page)
      return { back, paused: [from, back] }
    },
    bar: (m, r) => [...common(m, r), r.recoverySeconds > 5 && 'slow to play again'],
  },
  {
    name: 'session forgotten',
    run: async ({ page, sessions }) => {
      await page.waitForTimeout(10_000)
      // The server lost the session (restarted, or stopped it): its next request gets a 404.
      for (const id of sessions) await api('DELETE', `/playback/${id}`).catch(() => {})
      const back = await now(page)
      await page.waitForTimeout(25_000)
      return { back }
    },
    bar: (m, r) => [...common(m, r), r.recoverySeconds > 10 && 'slow to recover', !r.progressSaved && 'progress lost'],
  },
  {
    name: 'slow 3 Mb/s',
    modes: ['direct'],
    // Slow from the start: the browser can't have loaded the file ahead on a fast link first.
    setup: ({ net }) => net.throttle({ down: 3, up: 1, latency: 150 }),
    run: async ({ page }) => {
      await page.waitForTimeout(70_000)
      return { tail: await now(page) }
    },
    bar: (m, r) => [...common(m, r), r.tail.stallSeconds > 3 && 'still stalling after 40 s (no lower quality)'],
  },
  {
    // On Auto (a quality picked by hand is kept): the 8 Mb/s file can't flow, the player must lower it.
    name: 'very slow 1 Mb/s',
    modes: ['direct'],
    setup: ({ net }) => net.throttle({ down: 1, up: 0.5, latency: 300 }),
    run: async ({ page }) => {
      await page.waitForTimeout(90_000)
      return { tail: await now(page) }
    },
    bar: (m, r) => [...common(m, r).filter((f) => !/first frame/.test(f)), r.tail.stallSeconds > 6 && 'still stalling after 60 s (no lower quality)'],
  },
  {
    name: 'seek storm',
    modes: ['converted'],
    run: async ({ page, net }) => {
      await net.throttle({ down: 6, up: 2, latency: 100 })
      for (const at of [200, 40, 300, 120, 250, 90]) {
        await page.evaluate((at) => {
          const m = [...window.__bench.media].find((x) => !x.paused)
          if (m) m.currentTime = at
        }, at)
        await page.waitForTimeout(1000)
      }
      const back = await now(page)
      await page.waitForTimeout(20_000)
      return { back }
    },
    bar: (m, r) => [...common(m, r), r.recoverySeconds > 15 && 'slow to play after seeking'],
  },
].filter((s) => (!s.modes || s.modes.includes(mode)) && (!only || only.includes(s.name)))

const rows = []
for (const name of browsers) {
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
  const storageState = await signedIn(browser, base)

  for (const s of scenarios) {
    step(`[${name}] ${mode} · ${s.name}`)
    await api('PUT', `/items/${film.id}/progress`, { position: 0, duration: 360 })
    const context = await browser.newContext({ storageState, viewport: { width: 1440, height: 900 } })
    await context.addInitScript(probeScript)
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(`${e.message} ${(e.stack ?? '').split('\n').find((l) => l.includes(' at ')) ?? ''}`.trim()))
    const sessions = []
    let opens = 0
    page.on('response', async (r) => {
      if (r.request().method() === 'POST' && /\/playback$/.test(r.url())) {
        opens++
        const id = await r.json().then((j) => j.session_id).catch(() => null)
        if (id) sessions.push(id)
      }
    })
    const net = await network(page, base)
    await s.setup?.({ net, page })
    let row = { scenario: `${name} · ${mode} · ${s.name}`, failures: [] }
    try {
      await page.goto(`${base}/title/s-${encodeURIComponent(key)}-${film.id}`)
      await shown(page)
      const clicked = await now(page)
      if (mode === 'converted') {
        await page.getByRole('button', { name: 'More ways to play' }).click()
        await page.getByRole('menuitem', { name: 'Play with…' }).click()
        const dialog = page.getByRole('dialog', { name: 'Play with…' })
        await dialog.getByLabel('Quality').click()
        await page.getByRole('option', { name: '4 Mb/s' }).click()
        await dialog.getByRole('button', { name: 'Play' }).click()
      } else await page.locator('main').getByRole('button', { name: /^(Play|Resume)\b/ }).first().click()
      await page.waitForFunction(() => window.__bench.samples.some((x) => !x.none && !x.paused && x.time > 0.3), null, { timeout: 60_000 })
      const started = await page.evaluate(() => window.__bench.samples.find((x) => !x.none && !x.paused && x.time > 0.3).t)
      // Where the film is, twice a second: it never moves faster than time (a stream opened again and joined further on).
      let jumped = null
      let was = null
      const position = async () => Number(await page.evaluate(() => document.querySelector('input[aria-label="Position"], [aria-label="Position"] input')?.value ?? NaN).catch(() => NaN))
      const follow = setInterval(async () => {
        const at = await position()
        const t = Date.now()
        if (!Number.isFinite(at)) return
        if (was && at - was.at > (t - was.t) / 1000 + 5) jumped ??= `the film jumped from ${Math.round(was.at)} to ${Math.round(at)} s`
        was = { at, t }
      }, 500)
      const result = (await s.run({ page, net, sessions }).finally(() => clearInterval(follow))) ?? {}
      const back = result.back ?? started
      const recoverySeconds = await recovery(page, back, 60_000)
      const samples = await samplesSince(page, started)
      const userPaused = (t) => result.paused && t >= result.paused[0] && t < result.paused[1] + 250
      const m = measure(samples, { userPaused })
      const tail = result.tail ? measure(samples.filter((x) => x.t >= result.tail - 30_000)) : null
      // Where the player is in the film (its position bar: a converted session's clock starts at its own start).
      const last = Number(await page.getByLabel('Position').first().inputValue({ timeout: 3000 }).catch(() => samples.filter((x) => !x.none).at(-1)?.time ?? 0))
      // Leaving the player saves the position.
      await page.keyboard.press('Escape')
      await sleep(1500)
      const saved = (await api('GET', `/items/${film.id}`)).position
      row = {
        ...row,
        firstFrameSeconds: Math.round((started - clicked) / 100) / 10,
        ...m,
        recoverySeconds,
        sessions: opens,
        progressSaved: Math.abs(saved - last) <= 15,
      }
      row.failures = s.bar(m, { ...row, tail }).filter(Boolean)
      if (s.name !== 'seek storm' && jumped) row.failures.push(jumped)
      if (errors.length) row.failures.push(`page errors: ${errors.slice(0, 2).join(' | ')}`)
    } catch (e) {
      row.failures.push(`did not run: ${e.message.split('\n')[0]}`)
      await page.screenshot({ path: `${out}/${s.name.replace(/\W+/g, '-')}-${name}.png` }).catch(() => {})
    }
    rows.push(row)
    console.log(`  ${row.failures.length ? '✗ ' + row.failures.join('; ') : '✓'}`)
    await context.close()
  }
  await browser.close()
}

const failed = report(`playback-${mode}`, out, rows)
if (failed.length && !process.env.BENCH_NO_FAIL) {
  console.error(`${failed.length} of ${rows.length} scenarios below their bar`)
  process.exit(1)
}
console.log(`playback-${mode}: all scenarios passed`)
