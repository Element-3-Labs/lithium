/** What this browser can play, in the shape the server's playback decision expects. */
export type Capabilities = {
  containers: string[]
  video_codecs: string[]
  audio_codecs: string[]
  hls: boolean
  hdr: boolean
  max_height: number
  max_audio_channels: number
}

/** Probes for a codec: `canPlayType` for files, MediaSource for HLS (what hls.js uses). */
export type Probe = { canPlayType: (type: string) => string; isTypeSupported?: (type: string) => boolean }

const CONTAINERS: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
}
const VIDEO: Record<string, string> = {
  h264: 'video/mp4; codecs="avc1.640033"',
  hevc: 'video/mp4; codecs="hvc1.2.4.L153.B0"',
  av1: 'video/mp4; codecs="av01.0.12M.10"',
  vp9: 'video/webm; codecs="vp9"',
}
const AUDIO: Record<string, string> = {
  aac: 'audio/mp4; codecs="mp4a.40.2"',
  mp3: 'audio/mpeg',
  opus: 'audio/mp4; codecs="opus"',
  flac: 'audio/mp4; codecs="flac"',
  ac3: 'audio/mp4; codecs="ac-3"',
  eac3: 'audio/mp4; codecs="ec-3"',
  alac: 'audio/mp4; codecs="alac"',
}

export function detectCapabilities(probe: Probe, env: { hdr: boolean; channels: number; nativeHls: boolean; mse: boolean }): Capabilities {
  const supports = (type: string) => probe.canPlayType(type) !== '' || !!probe.isTypeSupported?.(type)
  const pick = (table: Record<string, string>) => Object.keys(table).filter((key) => supports(table[key]!))
  const video = pick(VIDEO)
  return {
    containers: Object.keys(CONTAINERS).filter((key) => probe.canPlayType(CONTAINERS[key]!) !== ''),
    video_codecs: video,
    audio_codecs: pick(AUDIO),
    hls: env.nativeHls || env.mse,
    hdr: env.hdr && video.includes('hevc'),
    max_height: 2160,
    max_audio_channels: Math.max(2, Math.min(8, env.channels)),
  }
}

/** The capabilities of the browser running this code. */
export function browserCapabilities(): Capabilities {
  const media = document.createElement('video')
  let channels = 2
  try {
    const context = new AudioContext()
    channels = context.destination.maxChannelCount
    void context.close()
  } catch {
    // No Web Audio: assume stereo.
  }
  return detectCapabilities(
    { canPlayType: (t) => media.canPlayType(t), isTypeSupported: (t) => 'MediaSource' in window && MediaSource.isTypeSupported(t) },
    {
      hdr: matchMedia('(dynamic-range: high)').matches,
      channels,
      nativeHls: media.canPlayType('application/vnd.apple.mpegurl') !== '',
      mse: 'MediaSource' in window,
    },
  )
}

const ISO_639_2: Record<string, string> = {
  fre: 'fr', fra: 'fr', eng: 'en', ger: 'de', deu: 'de', spa: 'es', ita: 'it', jpn: 'ja', por: 'pt', rus: 'ru',
  chi: 'zh', zho: 'zh', kor: 'ko', dut: 'nl', nld: 'nl', swe: 'sv', nor: 'no', dan: 'da', fin: 'fi', pol: 'pl',
}

/** "fre" → "French"; unknown codes are returned as given. */
export function languageName(code: string | null | undefined): string | null {
  if (!code || code === 'und') return null
  const tag = ISO_639_2[code] ?? code
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) ?? code
  } catch {
    return code
  }
}

/** Languages offered in preferences (ISO 639-2/B, as most files carry them). */
export const PREFERRED_LANGUAGES = ['eng', 'fre', 'ger', 'spa', 'ita', 'por', 'dut', 'jpn', 'kor', 'chi', 'rus', 'swe', 'nor', 'dan', 'fin', 'pol']

/** Whether two ISO 639-2 codes name the same language (`fre` = `fra`). */
export function sameLanguage(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return (ISO_639_2[a] ?? a) === (ISO_639_2[b] ?? b)
}

type SubtitleTrack = { index: number; language?: string | null; forced: boolean; image: boolean }

/**
 * Subtitles to show when a file opens, from the user's preference:
 * `off` none; `always` the first text track in their language; otherwise (or with no match)
 * forced subtitles in the audio's language, as players do.
 */
export function initialSubtitle(
  tracks: SubtitleTrack[],
  audioLanguage: string | null | undefined,
  preference: { subtitle_mode: 'off' | 'forced' | 'always'; subtitle_language?: string | null },
): number | null {
  if (preference.subtitle_mode === 'off') return null
  if (preference.subtitle_mode === 'always') {
    const wanted = tracks.find((t) => !t.image && sameLanguage(t.language, preference.subtitle_language))
    if (wanted) return wanted.index
  }
  return tracks.find((t) => t.forced && !t.image && (!audioLanguage || sameLanguage(t.language, audioLanguage)))?.index ?? null
}
