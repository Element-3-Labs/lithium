// The playback benchmark's tools: network conditions, a probe that samples the playing media element
// in the page, and the report (bench.json, bench.md, and a line per run in E2E_HOME/bench-history.jsonl).
import { appendFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * Network conditions for one page. Chrome: CDP throttling (bandwidth, latency, offline), which also
 * slows requests already under way. Every engine: `route` faults on the server's requests.
 * `tunnel()`: the device still thinks it's online, but nothing gets through (requests hang, then fail).
 */
export async function network(page, base, { hang = 10_000 } = {}) {
  const cdp = page.context().browser()?.browserType().name() === 'chromium' ? await page.context().newCDPSession(page) : null
  if (cdp) await cdp.send('Network.enable')
  const origin = new URL(base).origin
  let fault = null
  const held = new Set()
  await page.route((url) => url.origin === origin, async (route) => {
    if (!fault) return route.continue()
    if (fault.kind === 'flaky' && Math.random() >= fault.rate) {
      if (fault.jitter) await new Promise((r) => setTimeout(r, Math.random() * fault.jitter))
      return route.continue().catch(() => {})
    }
    if (fault.kind === 'flaky') return route.abort('connectionreset').catch(() => {})
    // Tunnel: the request hangs until it times out (`hang`) or the tunnel ends.
    held.add(route)
    setTimeout(() => held.delete(route) && route.abort('timedout').catch(() => {}), hang)
  })
  const throttle = (o) =>
    cdp?.send('Network.emulateNetworkConditions', {
      offline: o.offline ?? false,
      latency: o.latency ?? 0,
      downloadThroughput: o.down != null ? (o.down * 1e6) / 8 : -1,
      uploadThroughput: o.up != null ? (o.up * 1e6) / 8 : -1,
    })
  return {
    /** Bandwidth in Mb/s and latency in ms (Chrome only; elsewhere a no-op). */
    throttle: (o) => throttle(o),
    flaky: (rate, jitter = 0) => (fault = { kind: 'flaky', rate, jitter }),
    /** `stall: false` leaves requests under way alone: CDP throttling slows the whole page, the app's own files too. */
    tunnel: async ({ stall = true } = {}) => {
      fault = { kind: 'tunnel' }
      // Requests already streaming stall too (Chrome): next to nothing gets through.
      if (stall) await throttle({ down: 0.000_1, up: 0.000_1 })
    },
    offline: (on) => page.context().setOffline(on),
    clear: async () => {
      fault = null
      for (const route of held) route.abort('connectionreset').catch(() => {})
      held.clear()
      await throttle({})
      await page.context().setOffline(false)
    },
  }
}

/**
 * Added before the page loads: every <audio> and <video> the page makes is watched, and a sampler
 * records, every 250 ms, the element that plays (or last played): its time, buffer ahead, and state.
 */
export function probeScript() {
  const media = new Set()
  const watch = (el) => {
    if (media.has(el)) return
    media.add(el)
    for (const type of ['playing', 'waiting', 'stalled', 'error', 'emptied', 'pause', 'play', 'ended'])
      el.addEventListener(type, () => bench.events.push({ t: performance.now(), type, src: (el.currentSrc || el.src || '').slice(0, 60), error: el.error?.code }))
  }
  const create = Document.prototype.createElement
  Document.prototype.createElement = function (name, ...rest) {
    const el = create.call(this, name, ...rest)
    if (/^(audio|video)$/i.test(name)) watch(el)
    return el
  }
  const NativeAudio = window.Audio
  window.Audio = function (...args) {
    const el = new NativeAudio(...args)
    watch(el)
    return el
  }
  window.Audio.prototype = NativeAudio.prototype
  const bench = (window.__bench = { samples: [], events: [], media, unhandled: [] })
  // A request that fails carries where it was made: an unhandled one then says which call lacks a catch.
  const nativeFetch = window.fetch
  window.fetch = function (...args) {
    const at = new Error().stack
    return nativeFetch.apply(this, args).catch((e) => {
      try {
        e.madeAt = at
      } catch {}
      throw e
    })
  }
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    if (reason?.madeAt) bench.unhandled.push(`${reason.message} ← ${String(reason.madeAt).split('\n').slice(2, 7).map((l) => l.trim()).join(' ← ')}`)
  })
  let last = null
  setInterval(() => {
    // Not the launch splash's: its video isn't what the person plays.
    for (const el of document.querySelectorAll('audio,video')) if (!el.closest('#splash')) watch(el)
    const playing = [...media].filter((el) => !el.paused && !el.ended)
    const el = playing[0] ?? (last && media.has(last) ? last : null)
    if (!el) return bench.samples.push({ t: performance.now(), none: true })
    last = el
    let ahead = 0
    for (let i = 0; i < el.buffered.length; i++) if (el.buffered.start(i) <= el.currentTime + 0.5 && el.buffered.end(i) > el.currentTime) ahead = el.buffered.end(i) - el.currentTime
    const text = document.body.innerText
    bench.samples.push({
      t: performance.now(),
      time: el.currentTime,
      paused: el.paused,
      ended: el.ended,
      ready: el.readyState,
      ahead,
      kind: el.tagName.toLowerCase(),
      src: (el.currentSrc || el.src || '').slice(0, 60),
      error: /can’t play right now|can't play right now|Playback stopped|couldn’t be read/.test(text),
      reconnecting: /Reconnecting/.test(text),
    })
  }, 250)
}

/** The samples since `from` (a page performance.now()). */
const samplesSince = (page, from) => page.evaluate((from) => window.__bench.samples.filter((s) => s.t >= from), from)
export const now = (page) => page.evaluate(() => performance.now())

/**
 * What the samples say. A stall: the media should play (the person didn't pause) but its time stays put
 * for 0.5 s or more. `expected`: the media seconds that should have played (wall time, by default).
 */
export function measure(samples, { userPaused = () => false } = {}) {
  // Nothing playing counts as stalled (between two songs, or the player gone).
  const real = samples
  let stalls = 0
  let stallMs = 0
  let longest = 0
  let current = 0
  let played = 0
  let errorSeen = false
  for (let i = 1; i < real.length; i++) {
    const a = real[i - 1]
    const b = real[i]
    errorSeen ||= !!b.error
    const dt = b.t - a.t
    const moved = a.none || b.none ? 0 : b.time - a.time
    if (moved > 0 && moved < 5) played += moved
    if (userPaused(b.t) || b.ended) {
      current = 0
      continue
    }
    if (moved <= 0.01) {
      if (current === 0) stalls++
      current += dt
      stallMs += dt
      longest = Math.max(longest, current)
    } else current = 0
  }
  // A "stall" shorter than 0.5 s is sampling noise.
  const wall = real.length > 1 ? real.at(-1).t - real[0].t : 0
  return {
    wallSeconds: round(wall / 1000),
    playedSeconds: round(played),
    stalls,
    stallSeconds: round(stallMs / 1000),
    longestStallSeconds: round(longest / 1000),
    minAhead: round(Math.min(...real.map((s) => s.ahead ?? 0))),
    maxAhead: round(Math.max(0, ...real.map((s) => s.ahead ?? 0))),
    errorSeen,
    endedPlaying: real.length ? !real.at(-1).none && !real.at(-1).paused && !real.at(-1).ended : false,
  }
}
const round = (n) => Math.round(n * 10) / 10

/** Seconds from `from` until the media has played 2 s more within 3 s of wall time; null if never in `limit` ms. */
export async function recovery(page, from, limit = 60_000) {
  const start = Date.now()
  while (Date.now() - start < limit) {
    const s = (await samplesSince(page, from)).filter((x) => !x.none && !x.paused)
    for (let i = 0; i < s.length; i++) {
      const j = s.findIndex((x, k) => k > i && x.t - s[i].t <= 3000 && x.time - s[i].time >= 2)
      if (j > 0) return round((s[i].t - from) / 1000)
    }
    await page.waitForTimeout(500)
  }
  return null
}

export { samplesSince }

/** Results: printed, written to OUT_DIR as bench.json and bench.md, and added to E2E_HOME/bench-history.jsonl. */
// What a person would notice whatever the machine: these always fail. The rest are timings (stalls, time to
// start or recover), calibrated on a developer's Mac; BENCH_TIMING=report (CI's 2-core runners, which convert
// video far slower) records them without failing.
const hard = /error was shown|never played|progress lost|did not (play|run)|asked the server|page errors|gap between songs|queue stopped/
export function report(name, out, rows) {
  const counts = (f) => process.env.BENCH_TIMING !== 'report' || hard.test(f)
  const failed = rows.filter((r) => r.failures.some(counts))
  const keys = ['scenario', 'firstFrameSeconds', 'playedSeconds', 'stalls', 'stallSeconds', 'longestStallSeconds', 'recoverySeconds', 'minAhead', 'maxAhead', 'sessions', 'errorSeen', 'progressSaved']
  const md = [
    `# ${name}`,
    '',
    `| ${keys.join(' | ')} | result |`,
    `|${keys.map(() => '---').join('|')}|---|`,
    ...rows.map((r) => `| ${keys.map((k) => fmt(r[k])).join(' | ')} | ${r.failures.length ? `✗ ${r.failures.join('; ')}` : '✓'} |`),
    '',
  ].join('\n')
  writeFileSync(join(out, 'bench.json'), JSON.stringify(rows, null, 2))
  writeFileSync(join(out, 'bench.md'), md)
  const home = process.env.E2E_HOME ?? dirname(dirname(out))
  try {
    appendFileSync(join(home, 'bench-history.jsonl'), JSON.stringify({ at: new Date().toISOString(), script: name, rows }) + '\n')
  } catch {}
  console.log(md)
  return failed
}
const fmt = (v) => (v == null ? '–' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v))

/** The `alex` API on `base`, with the server's key. */
export async function benchApi(base) {
  const login = await (await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password' }) })).json()
  const call = async (method, path, body) => {
    const r = await fetch(`${base}/api/v1${path}`, { method, headers: { authorization: `Bearer ${login.token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) })
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status}`)
    return r.status === 204 ? null : r.json().catch(() => null)
  }
  call.key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  return call
}

/** Signs `alex` in once; new contexts start from the returned state. */
export async function signedIn(browser, base) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  const state = await context.storageState()
  await context.close()
  return state
}
