export interface PlayerProps {
  /** Absolute URL: the file (direct play) or an HLS playlist. */
  url: string
  hls: boolean
  /** Seconds to seek to once loaded (direct play starts at 0; HLS sessions start where asked). */
  seekTo: number
  paused: boolean
  /** Shown in the TV's Now Playing. */
  title: string
  /** The player played or paused itself, from a media command (a universal remote's Play/Pause, Now Playing). */
  onPlayingChange: (playing: boolean) => void
  /** 0–1 (a cast's volume; 1 otherwise). */
  volume?: number
  /** Set to a function that seeks (seconds in the stream). */
  seekRef: { current: ((seconds: number) => void) | null }
  /** Where playback is, and how far it's loaded (seconds in the stream). */
  onTime: (seconds: number, loaded: number) => void
  /** The picture started (after a start or a seek), or is waiting for data. */
  onLoading: (loading: boolean) => void
  onEnd: () => void
  onError: (message: string) => void
}
