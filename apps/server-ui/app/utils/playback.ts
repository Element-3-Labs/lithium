/** Media info fields the browser check needs. */
type Info = {
  container: string
  video: { codec: string }[]
  audio: { codec: string; channels?: number | null }[]
}

const VIDEO: Record<string, string> = {
  h264: 'video/mp4; codecs="avc1.640028"',
  hevc: 'video/mp4; codecs="hvc1.2.4.L153.B0"',
  av1: 'video/mp4; codecs="av01.0.08M.08"',
  vp9: 'video/webm; codecs="vp9"',
  vp8: 'video/webm; codecs="vp8"',
}
const AUDIO: Record<string, string> = {
  aac: 'audio/mp4; codecs="mp4a.40.2"',
  mp3: 'audio/mpeg',
  opus: 'audio/webm; codecs="opus"',
  vorbis: 'audio/webm; codecs="vorbis"',
  flac: 'audio/flac',
  ac3: 'audio/mp4; codecs="ac-3"',
  eac3: 'audio/mp4; codecs="ec-3"',
  alac: 'audio/mp4; codecs="alac"',
}
/** Names people recognize, for messages. */
const AUDIO_NAMES: Record<string, string> = {
  ac3: 'Dolby Digital',
  eac3: 'Dolby Digital Plus',
  truehd: 'Dolby TrueHD',
  dts: 'DTS',
  pcm_s16le: 'PCM',
  pcm_s24le: 'PCM',
}

export type PlaybackCheck =
  | { ok: true }
  | { ok: false; part: 'video'; reason: string }
  | { ok: false; part: 'audio'; reason: string }

/** Whether this browser can play the file as is. `canPlay` is `HTMLMediaElement.canPlayType`. */
export function checkPlayback(info: Info, canPlay: (type: string) => string): PlaybackCheck {
  const supported = (table: Record<string, string>, codec: string) => !!table[codec] && canPlay(table[codec]!) !== ''
  const video = info.video[0]
  if (video && !supported(VIDEO, video.codec)) {
    return { ok: false, part: 'video', reason: `its video (${video.codec.toUpperCase()}) isn’t supported by this browser` }
  }
  if (info.audio.length && !info.audio.some((track) => supported(AUDIO, track.codec))) {
    const track = info.audio[0]!
    const name = AUDIO_NAMES[track.codec] ?? track.codec.toUpperCase()
    const layout = track.channels && track.channels > 2 ? ` ${track.channels - 1}.1` : ''
    return { ok: false, part: 'audio', reason: `its sound (${name}${layout}) isn’t supported by this browser` }
  }
  return { ok: true }
}
