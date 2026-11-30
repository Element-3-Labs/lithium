import { type Capabilities, detectCapabilities } from '@lithium/core'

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
  const found = detectCapabilities(
    { canPlayType: (t) => media.canPlayType(t), isTypeSupported: (t) => 'MediaSource' in window && MediaSource.isTypeSupported(t) },
    {
      hdr: matchMedia('(dynamic-range: high)').matches,
      channels,
      nativeHls: media.canPlayType('application/vnd.apple.mpegurl') !== '',
      mse: 'MediaSource' in window,
    },
  )
  // Apple's HLS player (Safari, the desktop app) reports FLAC but plays it silently: ask for AAC.
  if (navigator.vendor.includes('Apple')) found.audio_codecs = found.audio_codecs.filter((codec) => codec !== 'flac')
  return found
}
