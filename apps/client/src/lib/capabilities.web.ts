import type { Schemas } from '@lithium/api-client'

type Capabilities = Schemas['Capabilities']

/** What this browser (or desktop web view) plays: probed like the web UI does. */
export function capabilities(): Capabilities {
  const video = document.createElement('video')
  const mse = 'MediaSource' in window
  const plays = (type: string) => video.canPlayType(type) !== '' || (mse && MediaSource.isTypeSupported(type))
  const pick = (table: [string, string][]) => table.filter(([, type]) => plays(type)).map(([id]) => id)
  return {
    containers: pick([['mp4', 'video/mp4'], ['webm', 'video/webm'], ['mkv', 'video/x-matroska']]),
    video_codecs: pick([['h264', 'video/mp4; codecs="avc1.640028"'], ['hevc', 'video/mp4; codecs="hvc1.1.6.L120.90"'], ['vp9', 'video/webm; codecs="vp9"'], ['av1', 'video/mp4; codecs="av01.0.08M.08"']]),
    audio_codecs: pick([['aac', 'audio/mp4; codecs="mp4a.40.2"'], ['opus', 'audio/webm; codecs="opus"'], ['flac', 'audio/mp4; codecs="flac"'], ['mp3', 'audio/mpeg'], ['ac3', 'audio/mp4; codecs="ac-3"'], ['eac3', 'audio/mp4; codecs="ec-3"']]),
    hls: mse || video.canPlayType('application/vnd.apple.mpegurl') !== '',
    hdr: matchMedia('(dynamic-range: high)').matches,
    max_height: 2160,
    max_audio_channels: 2,
  }
}
