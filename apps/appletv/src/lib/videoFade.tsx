import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Video, { type VideoRef } from 'react-native-video'
import { createStore } from './store'

/**
 * A video's last seconds, handed over by its player screen for a crossfade between videos (web
 * `fadeOutVideo`): the next video's screen replaces the player, so this layer above every screen
 * plays the rest of the same stream, its sound falling, its picture on top until it ends.
 */
export type Handover = {
  url: string
  hls: boolean
  /** Where the player is now in the stream: the layer starts there once loaded. */
  at: () => number
  /** Seconds left: how long the sound falls. */
  seconds: number
  /** The layer shows: the player screen may go (the next video opens under it). */
  ready: () => void
  /** It ended (or gave up after showing): stop its session. */
  done: () => void
  /** It never showed: the player plays its end as usual. */
  cancel: () => void
}

export const handover = createStore<Handover | null>(null)

/** Equal-power volume of a sound fading in at `progress` (0–1) (web `fadeGain`). */
export const fadeGain = (progress: number) => Math.sin((Math.min(1, Math.max(0, progress)) * Math.PI) / 2)

/** The handover layer, over every screen (the root layout). */
export function VideoFadeLayer() {
  const current = handover.use()
  return current ? <Layer key={current.url} handed={current} /> : null
}

function Layer({ handed }: { handed: Handover }) {
  const ref = useRef<VideoRef>(null)
  const [shown, setShown] = useState(false)
  const [gain, setGain] = useState(1)
  const over = useRef(false)
  const finish = (showed: boolean) => {
    if (over.current) return
    over.current = true
    if (showed) handed.done()
    else handed.cancel()
    handover.set(null)
  }
  // Not ready in 3 s: the player keeps its video to the end, as without a crossfade.
  useEffect(() => {
    if (shown) return
    const late = setTimeout(() => finish(false), 3000)
    return () => clearTimeout(late)
  }, [shown])
  useEffect(() => {
    if (!shown) return
    const started = Date.now()
    // A moment past the fade at most: an end the player never reports doesn't keep its picture.
    const timer = setInterval(() => {
      const progress = (Date.now() - started) / (handed.seconds * 1000)
      if (progress >= 1.5) return finish(true)
      setGain(fadeGain(1 - progress))
    }, 100)
    return () => clearInterval(timer)
  }, [shown])
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: 'black', opacity: shown ? 1 : 0 }]}>
      <Video
        ref={ref}
        source={{ uri: handed.url, type: handed.hls ? 'm3u8' : undefined }}
        style={StyleSheet.absoluteFill}
        resizeMode="contain"
        controls={false}
        // Silent until it shows: the player plays this same moment until then.
        volume={shown ? gain : 0}
        onLoad={() => ref.current?.seek(handed.at() + 0.3)}
        onReadyForDisplay={() => {
          if (over.current || shown) return
          setShown(true)
          handed.ready()
        }}
        onEnd={() => finish(shown)}
        onError={() => finish(shown)}
      />
    </View>
  )
}
