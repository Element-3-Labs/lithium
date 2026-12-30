import { hearDrums, pickDrums } from '@lithium/core'

// Reads a song's drums (songDrums.ts) out of the page's way: it's most of a second's work, as a song begins.
const rest = () => Promise.resolve()
self.onmessage = async ({ data }: MessageEvent<Float32Array[]>) => {
  const [samples, other] = data
  other?.forEach((x, i) => (samples![i]! += x))
  self.postMessage(await pickDrums(await hearDrums(samples!, rest), rest))
}
