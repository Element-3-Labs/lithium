import type Hls from 'hls.js'
import { useEffect, useRef } from 'react'
import type { PlayerProps } from './types'

/** Web and desktop: <video>, with hls.js where the browser has no native HLS. */
export function Player({ url, hls, seekTo, subtitle, onTime, onEnd, onError }: PlayerProps) {
  const video = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    const element = video.current
    if (!element) return
    let player: Hls | null = null
    let cancelled = false
    const native = element.canPlayType('application/vnd.apple.mpegurl') !== ''
    if (hls && !native) {
      void import('hls.js').then(({ default: HlsPlayer }) => {
        if (cancelled) return
        player = new HlsPlayer({ startPosition: 0, maxBufferLength: 30 })
        player.on(HlsPlayer.Events.ERROR, (_e, data) => data.fatal && onError('The stream couldn’t be read.'))
        player.loadSource(url)
        player.attachMedia(element)
      })
    } else {
      element.src = url
    }
    element.play().catch(() => {})
    return () => {
      cancelled = true
      player?.destroy()
      element.removeAttribute('src')
    }
  }, [url, hls, onError])
  return (
    // biome-ignore lint/a11y/useMediaCaption: subtitles come as a <track> when chosen.
    <video
      ref={video}
      controls
      autoPlay
      crossOrigin="anonymous"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', background: 'black' }}
      onLoadedMetadata={(e) => seekTo > 0 && (e.currentTarget.currentTime = seekTo)}
      onTimeUpdate={(e) => onTime(e.currentTarget.currentTime)}
      onEnded={onEnd}
      onError={() => onError('This video couldn’t be played.')}
    >
      {subtitle && <track key={subtitle.url} kind="subtitles" src={subtitle.url} srcLang={subtitle.language ?? undefined} label="Subtitles" default />}
    </video>
  )
}
