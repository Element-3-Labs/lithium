import { type Capabilities, detectCapabilities } from '@lithium/core'

/**
 * An iPhone or iPad (iPadOS says it's a Mac, with touch). Their WebKit ignores a media element's
 * `volume` and suspends Web Audio once the screen locks: the server applies the equalizer, and there's
 * no crossfade.
 */
export const appleMobile = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

/** How many channels the sound output takes. Kept until the outputs change (or 5 minutes, where the browser doesn't say when): asking holds the page for up to 70 ms, and it's asked at each song. */
let output: { channels: number; until: number } | undefined
if (typeof navigator !== 'undefined') navigator.mediaDevices?.addEventListener?.('devicechange', () => (output = undefined))
function outputChannels(): number {
  if (output && performance.now() < output.until) return output.channels
  let channels = 2
  try {
    const context = new AudioContext()
    channels = context.destination.maxChannelCount
    void context.close()
  } catch {
    // No Web Audio: assume stereo.
  }
  output = { channels, until: navigator.mediaDevices ? Infinity : performance.now() + 5 * 60_000 }
  return channels
}

/** The capabilities of the browser running this code. */
export function browserCapabilities(): Capabilities {
  const media = document.createElement('video')
  const found = detectCapabilities(
    { canPlayType: (t) => media.canPlayType(t), isTypeSupported: (t) => 'MediaSource' in window && MediaSource.isTypeSupported(t) },
    {
      hdr: matchMedia('(dynamic-range: high)').matches,
      channels: outputChannels(),
      nativeHls: media.canPlayType('application/vnd.apple.mpegurl') !== '',
      mse: 'MediaSource' in window,
    },
  )
  // Apple's player (Safari, the desktop app) plays FLAC files, but FLAC inside HLS plays silent:
  // FLAC songs come as their original files, conversions in AAC.
  if (navigator.vendor.includes('Apple')) found.hls_flac_silent = true
  // iPhone and iPad play FLAC files, but seek in them by guesswork: the time shown drifts from the
  // sound, and a seek can land in silence. Their FLAC comes converted (AAC over HLS), timed exactly.
  if (appleMobile) {
    found.containers = found.containers.filter((c) => c !== 'flac')
    found.audio_codecs = found.audio_codecs.filter((c) => c !== 'flac')
  }
  return found
}
