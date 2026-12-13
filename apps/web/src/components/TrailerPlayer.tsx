import { ExternalLink } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import Controls from '@/components/player/Controls'
import { Button } from '@/components/ui/button'

/** The parts of YouTube's IFrame Player API the trailer uses. */
type YTPlayer = {
  playVideo(): void
  pauseVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  getCurrentTime(): number
  getDuration(): number
  getVideoLoadedFraction(): number
  getPlayerState(): number
  setVolume(volume: number): void
  mute(): void
  unMute(): void
  destroy(): void
}
type YT = { Player: new (element: HTMLElement, options: object) => YTPlayer }
declare global {
  interface Window {
    YT?: YT
    onYouTubeIframeAPIReady?: () => void
  }
}

let api: Promise<YT> | undefined
/** YouTube's player API, loaded once. */
function loadYouTube(): Promise<YT> {
  api ??= new Promise<YT>((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT)
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => {
      api = undefined
      reject(new Error('YouTube is out of reach'))
    }
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!)
    document.head.append(script)
  })
  return api
}

const PLAYING = 1

/** A `<video>` behind the same calls as YouTube's player (a trailer file the server prepared). */
function filePlayer(host: HTMLElement, src: string, events: { onReady: () => void; onStateChange: (e: { data: number }) => void; onError: () => void }): YTPlayer {
  const video = document.createElement('video')
  Object.assign(video, { src, autoplay: true, playsInline: true })
  video.className = 'h-full w-full object-contain'
  host.replaceChildren(video)
  video.addEventListener('loadedmetadata', events.onReady, { once: true })
  video.addEventListener('play', () => events.onStateChange({ data: PLAYING }))
  video.addEventListener('pause', () => events.onStateChange({ data: 2 }))
  video.addEventListener('error', events.onError)
  return {
    playVideo: () => void video.play().catch(() => {}),
    pauseVideo: () => video.pause(),
    seekTo: (seconds) => void (video.currentTime = seconds),
    getCurrentTime: () => video.currentTime,
    getDuration: () => (Number.isFinite(video.duration) ? video.duration : 0),
    getVideoLoadedFraction: () => (video.buffered.length && video.duration ? video.buffered.end(video.buffered.length - 1) / video.duration : 0),
    getPlayerState: () => (video.paused ? 2 : PLAYING),
    setVolume: (volume) => void (video.volume = volume / 100),
    mute: () => void (video.muted = true),
    unMute: () => void (video.muted = false),
    destroy: () => {
      video.pause()
      video.removeAttribute('src')
      video.load()
    },
  }
}
/** Controls hide after this long without moving the pointer or pressing a key, while playing. */
const IDLE = 3000

/**
 * A trailer in the app's own player, with the app's controls: a YouTube one (`videoId`) through
 * YouTube's player, or a file (`file`: gives its address, e.g. once the server prepared it).
 */
export default function TrailerPlayer({ videoId, file, title, onClose }: { videoId?: string; file?: () => Promise<string>; title: string; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const player = useRef<YTPlayer | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [paused, setPaused] = useState(true)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [loaded, setLoaded] = useState(0)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [visible, setVisible] = useState(true)
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    let live = true
    const events = {
      onReady: () => live && setReady(true),
      onStateChange: (event: { data: number }) => live && setPaused(event.data !== PLAYING),
      onError: () => live && setFailed(true),
    }
    if (file) {
      file()
        .then((src) => {
          if (live && frame.current) player.current = filePlayer(frame.current, src, events)
        })
        .catch(() => live && setFailed(true))
      return () => {
        live = false
        player.current?.destroy()
        player.current = null
      }
    }
    if (!videoId) return
    loadYouTube()
      .then((YT) => {
        if (!live || !frame.current) return
        player.current = new YT.Player(frame.current, {
          videoId,
          host: 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, modestbranding: 1, playsinline: 1, rel: 0 },
          events,
        })
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
      player.current?.destroy()
      player.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `file` is read once, when it opens
  }, [videoId])

  // The player reports its time only when asked.
  useEffect(() => {
    if (!ready) return
    const timer = setInterval(() => {
      const p = player.current
      if (!p) return
      setPosition(p.getCurrentTime())
      setDuration(p.getDuration())
      setLoaded(p.getVideoLoadedFraction())
    }, 250)
    return () => clearInterval(timer)
  }, [ready])

  const reveal = useCallback(() => {
    setVisible(true)
    clearTimeout(idle.current)
    idle.current = setTimeout(() => player.current?.getPlayerState() === PLAYING && setVisible(false), IDLE)
  }, [])
  useEffect(() => () => clearTimeout(idle.current), [])
  useEffect(() => {
    if (paused) setVisible(true)
    else reveal()
  }, [paused, reveal])

  const toggle = () => (paused ? player.current?.playVideo() : player.current?.pauseVideo())
  const seek = (seconds: number) => {
    const to = Math.max(0, Math.min(seconds, duration || seconds))
    player.current?.seekTo(to, true)
    setPosition(to)
  }
  const changeVolume = (next: number) => {
    setVolume(next)
    player.current?.setVolume(Math.round(next * 100))
    if (next > 0 && muted) toggleMute()
  }
  const toggleMute = () => {
    if (muted) player.current?.unMute()
    else player.current?.mute()
    setMuted(!muted)
  }
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else root.current?.requestFullscreen().catch(() => {})
  }
  useEffect(() => {
    const changed = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])
  // Focus moves into the player, and back to what opened it on close.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    return () => opener?.focus()
  }, [])
  useEffect(() => root.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), [failed])

  const onKey = (event: KeyboardEvent) => {
    reveal()
    const onControl = (event.target as HTMLElement | null)?.closest?.('button, input')
    if (event.key === 'Escape') {
      event.preventDefault()
      if (document.fullscreenElement) void document.exitFullscreen()
      else onClose()
    } else if ((event.key === ' ' || event.key === 'k') && !onControl) {
      event.preventDefault()
      toggle()
    } else if (event.key === 'ArrowLeft' && !onControl) seek(position - 10)
    else if (event.key === 'ArrowRight' && !onControl) seek(position + 30)
    else if (event.key === 'f') toggleFullscreen()
    else if (event.key === 'm') toggleMute()
  }
  // On the window: Safari doesn't focus a button it clicks, so keys may come from the page's body.
  const keys = useRef(onKey)
  keys.current = onKey
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current(event)
    addEventListener('keydown', listen)
    return () => removeEventListener('keydown', listen)
  }, [])

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={`${title}: trailer`}
      className="fixed inset-0 z-50 bg-black text-white"
      onPointerMove={reveal}
    >
      {/* YouTube's frame takes no clicks: the app's controls drive it. */}
      <div className="pointer-events-none absolute inset-0">
        <div ref={frame} className="h-full w-full" />
      </div>
      <button type="button" tabIndex={-1} aria-hidden className="absolute inset-0 cursor-default" onClick={toggle} />
      {failed ? (
        <div className="absolute inset-0 grid place-items-center p-8">
          <div className="flex max-w-md flex-col items-center gap-4 text-center">
            <p className="text-lg font-medium">This trailer can’t play here.</p>
            <div className="flex gap-3">
              {videoId && <Button asChild variant="secondary">
                <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`} target="_blank" rel="noreferrer">
                  <ExternalLink /> Watch on YouTube
                </a>
              </Button>}
              <Button variant="ghost" onClick={onClose} data-autofocus>
                Close
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <Controls
          visible={visible || !ready}
          title={title}
          subtitle="Trailer"
          server={null}
          audioOnly={false}
          paused={paused}
          position={position}
          duration={duration}
          buffered={loaded ? [{ start: 0, end: loaded }] : []}
          volume={volume}
          muted={muted}
          fullscreen={fullscreen}
          onClose={onClose}
          onSeek={seek}
          onToggle={toggle}
          onVolume={changeVolume}
          onMute={toggleMute}
          onFullscreen={toggleFullscreen}
        />
      )}
    </div>
  )
}
