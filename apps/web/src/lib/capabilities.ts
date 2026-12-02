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
  // Apple's player (Safari, the desktop app) plays FLAC files, but FLAC inside HLS plays silent:
  // FLAC songs come as their original files, conversions in AAC.
  if (navigator.vendor.includes('Apple')) found.hls_flac_silent = true
  return found
}
