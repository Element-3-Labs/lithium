// The music playback benchmark: the "Long Play" album (four 45 s songs) plays through bad networks
// (a tunnel across a song change, a flaky link over two changes, the device offline for a minute),
// as the file and converted (a browser that refuses MP3, as an iPhone with volume leveling). The
// queue must never stop: songs held ahead, a lost connection ridden out. Measured like the video
// benchmark (lib/network.mjs); a scenario below its bar fails the script.
// Usage: BASE_URL=… OUT_DIR=… BROWSERS=chrome node tests/e2e/playback-audio.mjs (run.mjs adds "Bench music").
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { benchApi, measure, network, now, probeScript, recovery, report, samplesSince, signedIn } from './lib/network.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
const only = process.env.SCENARIOS?.split(',')
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)

const api = await benchApi(base)
const artist = await api('GET', `/search?q=${encodeURIComponent('Bench Band')}`).then((r) => (r.items ?? r).find((i) => i.title === 'Bench Band'))
if (!artist) throw new Error('the bench artist is missing')
const children = await api('GET', `/items/${artist.id}/children`)
const album = (children.items ?? children).find((i) => i.title === 'Long Play')
if (!album) throw new Error('the bench album is missing')

const noMp3 = () => {
  const can = HTMLMediaElement.prototype.canPlayType
  HTMLMediaElement.prototype.canPlayType = function (type) {
    return /mpeg|mp3/i.test(type) ? '' : can.call(this, type)
  }
  const supported = window.MediaSource?.isTypeSupported
  if (supported) MediaSource.isTypeSupported = (type) => !/mpeg|mp3|mp4a\.(40\.34|69|6b)/i.test(type) && supported.call(MediaSource, type)
}

const common = (m, r) => [m.errorSeen && 'an error was shown', r.recoverySeconds == null && 'never played on', !m.endedPlaying && 'the queue stopped'].filter(Boolean)
const scenarios = [
  {
    name: 'baseline over a song change',
    run: async ({ page }) => void (await page.waitForTimeout(55_000)),
    bar: (m, r) => [...common(m, r), m.longestStallSeconds > 1.5 && 'a gap between songs'],
  },
  {
    name: 'tunnel 20 s across a song change',
    run: async ({ page, net }) => {
      await page.waitForTimeout(32_000)
      await net.tunnel()
      await page.waitForTimeout(20_000)
      await net.clear()
      const back = await now(page)
      await page.waitForTimeout(10_000)
      return { back }
    },
    bar: (m, r) => [...common(m, r), m.longestStallSeconds > 1.5 && 'the music stopped in the tunnel'],
  },
  {
    name: 'flaky (20% fail) over two changes',
    run: async ({ page, net }) => {
      net.flaky(0.2, 400)
      await page.waitForTimeout(100_000)
      await net.clear()
    },
    bar: (m, r) => [...common(m, r), m.stallSeconds > 3 && 'stalled too long'],
  },
  {
    name: 'device offline 60 s',
    run: async ({ page, net }) => {
      await page.waitForTimeout(20_000)
      await net.offline(true)
      await page.waitForTimeout(60_000)
      await net.clear()
      const back = await now(page)
      await page.waitForTimeout(10_000)
      return { back }
    },
    bar: (m, r) => [...common(m, r), m.longestStallSeconds > 1.5 && 'the music stopped offline'],
  },
  {
    name: 'converted · tunnel 20 s across a song change',
    converted: true,
    run: async ({ page, net }) => {
      await page.waitForTimeout(32_000)
      await net.tunnel()
      await page.waitForTimeout(20_000)
      await net.clear()
      const back = await now(page)
      await page.waitForTimeout(10_000)
      return { back }
    },
    bar: (m, r) => [...common(m, r), m.longestStallSeconds > 1.5 && 'the music stopped in the tunnel'],
  },
].filter((s) => !only || only.includes(s.name))

const rows = []
for (const name of browsers) {
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
  const storageState = await signedIn(browser, base)
  for (const s of scenarios) {
    step(`[${name}] ${s.name}`)
    const context = await browser.newContext({ storageState, viewport: { width: 1440, height: 900 } })
    await context.addInitScript(probeScript)
    if (s.converted) await context.addInitScript(noMp3)
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(`${e.message} ${(e.stack ?? '').split('\n').find((l) => l.includes(' at ')) ?? ''}`.trim()))
    let opens = 0
    page.on('request', (r) => r.method() === 'POST' && /\/playback$/.test(r.url()) && opens++)
    const net = await network(page, base)
    let row = { scenario: `${name} · ${s.name}`, failures: [] }
    try {
      await page.goto(`${base}/title/s-${encodeURIComponent(api.key)}-${album.id}`)
      await shown(page)
      const clicked = await now(page)
      await page.locator('main').getByRole('button', { name: 'Play', exact: true }).first().click()
      await page.waitForFunction(() => window.__bench.samples.some((x) => !x.none && !x.paused && x.time > 0.3), null, { timeout: 60_000 })
      const started = await page.evaluate(() => window.__bench.samples.find((x) => !x.none && !x.paused && x.time > 0.3).t)
      const result = (await s.run({ page, net })) ?? {}
      const recoverySeconds = await recovery(page, result.back ?? started, 30_000)
      const m = measure(await samplesSince(page, started))
      row = { ...row, firstFrameSeconds: Math.round((started - clicked) / 100) / 10, ...m, recoverySeconds, sessions: opens }
      row.failures = s.bar(m, row).filter(Boolean)
      if (errors.length) row.failures.push(`page errors: ${errors.slice(0, 2).join(' | ')}`)
      // Below its bar: what the media elements did, to see why.
      if (row.failures.length) writeFileSync(`${out}/${s.name.replace(/\W+/g, '-')}-${name}-events.json`, JSON.stringify(await page.evaluate(() => window.__bench.events), null, 1))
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

const failed = report('playback-audio', out, rows)
if (failed.length && !process.env.BENCH_NO_FAIL) {
  console.error(`${failed.length} of ${rows.length} scenarios below their bar`)
  process.exit(1)
}
console.log('playback-audio: all scenarios passed')
