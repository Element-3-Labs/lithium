import type { Schemas } from '@lithium/api-client'
import { formatBytes } from './format'
import { languageName } from './playback'

// The video player's rules, the same in every app (web components/player/*, the Apple TV's play/[file]).

/** The ⟲ and ⟳ buttons' seconds. */
export const BACK_STEP = 10
export const FORWARD_STEP = 30
/** Seconds one arrow (or a click on the remote's edge) moves the scrubber; held down, it moves faster. */
export const SCRUB_STEP = 10
export const SCRUB_HELD_STEP = 30
/** Quiet time after the last arrow before the new position is applied (OK applies it at once). */
export const SCRUB_SETTLE_MS = 800
/**
 * How long Skip intro, Skip credits or the next episode (Up next, the end screen) keep hidden
 * controls hidden while the stream opens and settles: its loading and buffering don't show them.
 */
export const QUIET_MS = 15_000

/** Seconds between seek preview frames: times snap to them, so the HTTP cache serves repeats. */
export const FRAME_STEP = 10
/** Quiet time on one spot before its preview frame is asked for, so a fast scrub asks for few. */
export const FRAME_SETTLE_MS = 150

/**
 * The seek preview frame for `seconds` (`GET /files/{id}/frame`, made on demand from the keyframe
 * before it): its time snapped down to FRAME_STEP, before the end of a file of `duration`.
 */
export function framePath(fileId: number, seconds: number, duration: number): string {
  const last = duration > FRAME_STEP ? Math.floor((duration - 1) / FRAME_STEP) * FRAME_STEP : 0
  const t = Math.min(last, Math.max(0, Math.floor(seconds / FRAME_STEP) * FRAME_STEP))
  return `/api/v1/files/${fileId}/frame?t=${t}`
}

/** How long the controls stay without input: 3 s while playing, 5 s paused (the pause screen then shows). */
export const hideAfter = (paused: boolean) => (paused ? 5000 : 3000)

/** The scrubber's target after one step of `seconds` (negative: back) from `from`, within the file. */
export const nudge = (from: number, seconds: number, duration: number) => Math.min(duration, Math.max(0, from + seconds))

/** What a run of ⟲ / ⟳ skips adds up to: its seconds, where it lands, and until when another one adds to it. */
export type SkipTally = { total: number; target: number; until: number }

/**
 * One skip of `seconds` (negative: back) from `from`, within a file of `duration` (0: unknown).
 * Within 800 ms of the last one it goes on from that one's target, adding up while in the same
 * direction; otherwise it starts again from `from`.
 */
export function skipTally(prev: SkipTally | null, seconds: number, from: number, duration: number, now: number): SkipTally {
  const going = prev && now < prev.until ? prev : null
  const same = going && Math.sign(going.total) === Math.sign(seconds)
  return {
    total: (same ? going.total : 0) + seconds,
    target: nudge(going ? going.target : from, seconds, duration > 0 ? duration : Infinity),
    until: now + SCRUB_SETTLE_MS,
  }
}

/** The skip bubble's words: "−10 s", "+30 s". */
export const skipLabel = (total: number) => `${total < 0 ? '−' : '+'}${Math.abs(total)} s`

/** The quality choices: the original, or a conversion capped at a bitrate. */
export const qualities: { label: string; value: number | null }[] = [
  { label: 'Original', value: null },
  { label: '20 Mb/s', value: 20_000_000 },
  { label: '8 Mb/s', value: 8_000_000 },
  { label: '4 Mb/s', value: 4_000_000 },
  { label: '2 Mb/s', value: 2_000_000 },
  { label: '1 Mb/s', value: 1_000_000 },
  { label: '0.5 Mb/s', value: 500_000 },
]

export const SUBTITLE_SIZES = ['small', 'medium', 'large'] as const
export type SubtitleSize = (typeof SUBTITLE_SIZES)[number]
/** Subtitle text at each size, in em of the player's base subtitle size. */
export const SUBTITLE_SCALE: Record<SubtitleSize, number> = { small: 1, medium: 1.35, large: 1.8 }
export const isSubtitleSize = (v: unknown): v is SubtitleSize => typeof v === 'string' && (SUBTITLE_SIZES as readonly string[]).includes(v)

/** An audio or subtitle track as people read it: "French · Director's commentary", else `fallback`. */
export function trackLabel(track: { language?: string | null; title?: string | null }, fallback: string) {
  return [languageName(track.language), track.title].filter(Boolean).join(' · ') || fallback
}

/** A subtitle choice in the settings: a downloaded file by its language, an embedded track by its label. */
export function subtitleLabel(track: Pick<Schemas['SubtitleTrack'], 'index' | 'language' | 'title' | 'external'>) {
  return track.external ? (languageName(track.language) ?? track.title ?? `Track ${track.index}`) : trackLabel(track, `Track ${track.index}`)
}

/** Intro and credits times (seconds in the file), when the server knows them. */
export type PlayerMarkers = { intro?: { start: number; end: number } | null; credits?: { start: number } | null }

/**
 * The skip button for `position`: "Skip intro" inside the intro (to its end), "Skip credits" in the
 * credits unless "Up next" shows (to the next episode, or closing).
 */
export function skipAt(position: number, markers: PlayerMarkers | undefined, upNextShows: boolean): { label: string; to: number | 'next' } | null {
  const intro = markers?.intro
  if (intro && position >= intro.start && position < intro.end) return { label: 'Skip intro', to: intro.end }
  if (markers?.credits && position >= markers.credits.start && !upNextShows) return { label: 'Skip credits', to: 'next' }
  return null
}

/** `4K · HDR · 12 GB`: what tells copies of a title apart, from the first video stream and the file size. */
export function versionLabel(video: Pick<Schemas['VideoStream'], 'width' | 'height' | 'hdr'> | undefined, size: number | undefined): string {
  const width = video?.width ?? 0
  const height = video?.height ?? 0
  // Width too: scope films are 3840×1600 or 1920×800.
  const resolution = width >= 3200 || height >= 2000 ? '4K' : width >= 1800 || height >= 1000 ? '1080p' : width >= 1200 || height >= 700 ? '720p' : height > 0 ? `${height}p` : null
  return [resolution, video?.hdr ? 'HDR' : null, size ? formatBytes(size) : null].filter(Boolean).join(' · ')
}

const METHOD = { direct: 'Direct play', remux: 'Direct stream', transcode: 'Converting' } as const
const channels = (n: number | null | undefined) => (n == null ? null : (({ 1: 'Mono', 2: 'Stereo', 6: '5.1', 8: '7.1' }) as Record<number, string>)[n] ?? `${n} channels`)

/** Stream info's lines (label, value), the empty ones left out: how it plays, the source file's streams, the server. */
export function streamInfoRows(
  session: Schemas['PlaybackSession'] | null,
  info: Schemas['MediaInfo'] | null,
  { quality, server, size }: { quality: string; server?: string | null; size?: number },
): [string, string][] {
  const video = info?.video[0]
  const audio = info?.audio.find((a) => a.index === session?.audio_stream) ?? info?.audio[0]
  const rows: [string, string | null | undefined][] = [
    ['Playback', session ? METHOD[session.method] : null],
    ['Why', session?.reasons.join(' ')],
    ['Quality', quality],
    ['Server', server],
    ['Container', info?.container.toUpperCase()],
    ['Video', video ? [video.codec.toUpperCase(), video.width && video.height ? `${video.width}×${video.height}` : null, versionLabel({ ...video, hdr: null }, undefined)].filter(Boolean).join(' · ') : null],
    ['HDR', video ? (video.hdr ?? 'No') : null],
    ['Audio', audio ? [audio.codec.toUpperCase(), channels(audio.channels), languageName(audio.language)].filter(Boolean).join(' · ') : null],
    ['Bitrate', info?.bitrate ? `${(info.bitrate / 1_000_000).toFixed(1)} Mb/s` : null],
    ['Size', size ? formatBytes(size) : null],
  ]
  return rows.filter((row): row is [string, string] => !!row[1])
}

/** A subtitle line and when it shows (seconds). */
export type Cue = { start: number; end: number; text: string }

const time = (t: string) => {
  const parts = t.trim().replace(',', '.').split(':').map(Number)
  return parts.reduce((total, part) => total * 60 + part, 0)
}

/**
 * The cues of a WebVTT (or SRT) file, in order, for players that draw subtitles themselves; styling
 * tags (`<i>`, `<c.yellow>`…) are dropped, line breaks kept.
 */
export function parseVtt(text: string): Cue[] {
  const cues: Cue[] = []
  for (const block of text.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n')
    const at = lines.findIndex((l) => l.includes('-->'))
    if (at < 0) continue
    const [from, rest = ''] = lines[at]!.split('-->')
    const start = time(from!)
    const end = time(rest.trim().split(/\s+/)[0] ?? '')
    const body = lines
      .slice(at + 1)
      .join('\n')
      .replace(/<[^>]*>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
      .trim()
    if (body && Number.isFinite(start) && Number.isFinite(end)) cues.push({ start, end, text: body })
  }
  return cues.sort((a, b) => a.start - b.start)
}

/** The text showing at `seconds` (overlapping cues one under the other), or ''. */
export function cueAt(cues: Cue[], seconds: number): string {
  return cues
    .filter((c) => seconds >= c.start && seconds < c.end)
    .map((c) => c.text)
    .join('\n')
}
