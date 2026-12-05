// The diagnostic report attached to "Declare an issue": what the app was doing, on what, and what
// went wrong, for whoever fixes it. Built when the person opens the dialog; it leaves the device
// only when they press Send with "Include diagnostics" on (FeedbackDialog).
import { DIAGNOSTICS_MAX } from '@lithium/core'
import { toast } from 'sonner'
import { casting, incoming } from './cast'
import { browserCapabilities } from './capabilities'
import { mode, shell } from './connection'
import { cut, playerDiagnostics, recorded, withoutQuery } from './diagnosticsLog'
import { feedbackPlatform } from './feedback'
import { nativePlayer } from './nativePlayer'
import { current, queue } from './queue'
import { servers } from './servers'
import { reachable, session } from './session'
import { isTv } from './tv'

export { installDiagnostics, record, recordPlayer, recordRequest, recordRoute, resetDiagnostics } from './diagnosticsLog'

function elementState(el: HTMLMediaElement | null) {
  if (!el) return null
  const buffered = Array.from({ length: Math.min(el.buffered.length, 10) }, (_, i) => [+el.buffered.start(i).toFixed(1), +el.buffered.end(i).toFixed(1)])
  const video = el instanceof HTMLVideoElement ? el : null
  const quality = video?.getVideoPlaybackQuality?.()
  return {
    src: withoutQuery(el.currentSrc),
    readyState: el.readyState,
    networkState: el.networkState,
    error: el.error ? { code: el.error.code, message: el.error.message } : null,
    currentTime: +el.currentTime.toFixed(1),
    duration: Number.isFinite(el.duration) ? +el.duration.toFixed(1) : null,
    paused: el.paused,
    playbackRate: el.playbackRate,
    buffered,
    ...(video && { videoWidth: video.videoWidth, videoHeight: video.videoHeight }),
    ...(quality && { droppedFrames: quality.droppedVideoFrames, totalFrames: quality.totalVideoFrames }),
  }
}

/** How a server is reached: the page's own server, a LAN address, or a remote host. */
export function addressKind(url: string): string {
  if (!url) return 'served'
  try {
    const { hostname, protocol } = new URL(url)
    if (!protocol.startsWith('http')) return protocol.replace(':', '')
    return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?fe80:|\[?fd|[^.]+\.local$)/i.test(hostname) ? 'lan' : 'remote'
  } catch {
    return 'unknown'
  }
}

const SECRET = /token|password|secret|authorization|cookie|api_?key/i
/** A copy safe to send: no secret fields, no functions, no query strings in URLs, long text cut. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 10) return '…'
  if (typeof value === 'string') return cut(/^(https?:|\/)/.test(value) ? withoutQuery(value) : value)
  if (typeof value === 'function' || typeof value === 'symbol') return undefined
  if (Array.isArray(value)) return value.slice(0, 500).map((v) => redact(v, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) if (!SECRET.test(k)) out[k] = redact(v, depth + 1)
    return out
  }
  return value
}

const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v, null, 2)).length

/** Halves the longest lists until the report fits what lithium.stream takes. */
export function fit(report: Record<string, unknown>, max = DIAGNOSTICS_MAX - 8 * 1024): Record<string, unknown> {
  const lists = (r: Record<string, unknown>): unknown[][] => {
    const found: unknown[][] = []
    const walk = (v: unknown) => {
      if (Array.isArray(v)) {
        found.push(v)
        v.forEach(walk)
      } else if (v && typeof v === 'object') Object.values(v).forEach(walk)
    }
    walk(r)
    return found
  }
  for (let i = 0; i < 40 && size(report) > max; i++) {
    const longest = lists(report).sort((a, b) => size(b) - size(a))[0]
    if (!longest?.length) break
    longest.splice(0, Math.ceil(longest.length / 2))
    report.truncated = true
  }
  return report
}

/** The whole report, at send time. `serverDiagnostics`: each signed-in server's answer to /api/v1/diagnostics. */
export function buildReport(serverDiagnostics: Record<string, unknown> = {}): Record<string, unknown> {
  const q = queue.get()
  const entry = current(q)
  const player = playerDiagnostics.get()
  const log = recorded()
  const connection = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number; rtt?: number } }).connection
  const report = {
    report: { schema: 1, time: new Date().toISOString() },
    app: {
      version: __APP_VERSION__,
      build: import.meta.env.MODE,
      platform: feedbackPlatform(),
      shell: shell(),
      mode,
      userAgent: navigator.userAgent,
      language: navigator.language,
      languages: navigator.languages,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      screen: { width: screen.width, height: screen.height, pixelRatio: devicePixelRatio },
      viewport: { width: innerWidth, height: innerHeight },
      tv: isTv(),
      advanced: session.user.get()?.advanced ?? false,
      online: navigator.onLine,
      connection: connection ? { type: connection.effectiveType, downlink: connection.downlink, rtt: connection.rtt } : null,
      route: location.pathname + location.hash,
      secondsSinceStart: Math.round(performance.now() / 1000),
    },
    device: { nativePlayer: !!nativePlayer, capabilities: browserCapabilities() },
    servers: servers.get().map((s) => ({
      name: s.name,
      address: addressKind(s.url),
      signedIn: !!s.user,
      role: s.user?.role ?? null,
      reachable: reachable.get()[s.key] ?? null,
      diagnostics: serverDiagnostics[s.key] ?? null,
    })),
    playback: {
      queue: q && { length: q.items.length, index: q.index, paused: q.paused, repeat: q.repeat },
      current: entry ? { id: entry.item.id, kind: entry.item.kind, title: entry.item.title, album: entry.album, artist: entry.artist } : null,
      player: player && { ...player, position: Math.round(player.position()), element: elementState(player.element()) },
      casting: casting.get(),
      incoming: incoming.get(),
    },
    timeline: log.timeline,
    toasts: toast
      .getHistory()
      .slice(-20)
      .map((t) => ('type' in t ? { type: t.type ?? 'default', title: typeof t.title === 'string' ? t.title : null, description: typeof t.description === 'string' ? t.description : null } : null))
      .filter(Boolean),
    errors: { uncaught: log.uncaught, console: log.console, requests: log.requests, media: log.media },
  }
  return fit(redact(report) as Record<string, unknown>)
}
