export interface PlayerProps {
  /** Absolute URL: the file (direct play) or an HLS playlist. */
  url: string
  hls: boolean
  /** Seconds to seek to once loaded (direct play starts at 0; HLS sessions start where asked). */
  seekTo: number
  subtitle: { url: string; language: string | null } | null
  onTime: (seconds: number) => void
  onEnd: () => void
  onError: (message: string) => void
}
