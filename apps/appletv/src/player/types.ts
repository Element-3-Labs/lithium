export interface PlayerProps {
  /** Absolute URL: the file (direct play) or an HLS playlist. */
  url: string
  hls: boolean
  /** Seconds to seek to once loaded (direct play starts at 0; HLS sessions start where asked). */
  seekTo: number
  subtitle: { url: string; language: string | null } | null
  /** Cast mode: the caster's play/pause and volume (0–1); the remote's own buttons still work. */
  paused?: boolean
  volume?: number
  /** Cast mode: set to a function that seeks (seconds in the stream). */
  seekRef?: { current: ((seconds: number) => void) | null }
  onTime: (seconds: number) => void
  onPaused?: (paused: boolean) => void
  onEnd: () => void
  onError: (message: string) => void
}
