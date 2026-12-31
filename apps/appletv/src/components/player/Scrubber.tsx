import { absolute, BACK_STEP, FRAME_SETTLE_MS, formatDuration, FORWARD_STEP, framePath, nudge, SCRUB_HELD_STEP, SCRUB_SETTLE_MS, SCRUB_STEP } from '@lithium/core'
import { Image } from 'expo-image'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Text, TVEventControl, TVFocusGuideView, useTVEventHandler, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { useTheme } from '@/lib/artwork'
import { useMenuKey } from '@/lib/menuKey'
import { type Glide, useTrackGlide } from '@/lib/trackGlide'
import { useSession } from '@/lib/session'
import { colors, px, radius, type } from '@/theme'

type Props = {
  position: number
  duration: number
  /** Loaded parts of the file, as fractions of its duration. */
  buffered: { start: number; end: number }[]
  /** Where the remote's clicks with the controls hidden are taking playback (shown until applied). */
  pending: number | null
  onSeek: (seconds: number) => void
  /** Adjusting started or stopped (the video's controls stay up meanwhile). */
  onAdjusting?: (on: boolean) => void
  /**
   * The video's skip: focused, Left/Right go through it (−10 s / +30 s, held 30 s steps, its bubble
   * and `pending`) without OK first, and the focus stays on the bar.
   */
  onStep?: (seconds: number) => void
  /** The file whose frames to preview (web Scrubber). */
  fileId?: number
  /** Where the handle is (0 to 1): its played part is then drawn by whoever asks (the full player's spectrum). */
  onHandle?: (fraction: number) => void
  /** Music: at another song the handle goes to its place, rather than jump there. */
  glide?: Glide
}

/** Width of the time bubble over the handle. */
const TIP = 88
/** Width of the preview frame (CSS px on the web: not scaled for TV). */
const PREVIEW = 192

/** `value`, once it has stayed the same for `ms` (web Scrubber). */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

/** The frame at the scrubbed time, made by the server on demand (web Scrubber's Preview); the last one stays while the next loads. */
function Preview({ path }: { path: string | null }) {
  const { server, token } = useSession()
  if (!path || !server) return null
  return (
    <Image
      testID="scrub-frame"
      source={{ uri: absolute(server, path), headers: token ? { Authorization: `Bearer ${token}` } : undefined }}
      cachePolicy="memory"
      contentFit="contain"
      style={{ width: PREVIEW, aspectRatio: 16 / 9, marginBottom: px(4), borderRadius: radius.sm, backgroundColor: 'black' }}
    />
  )
}
/** How often a held arrow moves the handle again. */
const REPEAT_MS = 150

/**
 * The position slider (web components/player/Scrubber.tsx in TV mode): what is loaded behind the
 * handle, and the time at the handle while focused. OK starts adjusting it:
 * Left/Right then move the handle 10 s (held, 30 s), or a swipe on the touch surface moves it with
 * the finger; the seek happens once they settle (800 ms), on OK, or when focus leaves; Menu drops
 * the change. Focus can't leave sideways while adjusting.
 */
export function Scrubber({ position, duration, buffered, pending, onSeek, onAdjusting, onStep, fileId, onHandle, glide }: Props) {
  const theme = useTheme()
  const [width, setWidth] = useState(0)
  const [focused, setFocused] = useState(false)
  const [adjusting, setAdjustingState] = useState(false)
  const setAdjusting = (on: boolean) => {
    if (on === state.current.adjusting) return
    state.current.adjusting = on
    setAdjustingState(on)
    onAdjusting?.(on)
  }
  const [scrubbing, setScrubbing] = useState<number | null>(null)
  // After a seek the handle stays on its target until playback gets there; 5 s at most.
  const [landing, setLanding] = useState<number | null>(null)
  const value = scrubbing ?? pending ?? landing ?? position
  const seekTo = (to: number) => {
    setLanding(to)
    onSeek(to)
  }
  useEffect(() => {
    if (landing != null && Math.abs(position - landing) < 2) setLanding(null)
  }, [landing, position])
  useEffect(() => {
    if (landing == null) return
    const giveUp = setTimeout(() => setLanding(null), 5000)
    return () => clearTimeout(giveUp)
  }, [landing])

  const target = useRef<number | null>(null)
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
  const held = useRef<ReturnType<typeof setInterval>>(undefined)
  const state = useRef({ focused, adjusting, position, duration, width, onStep })
  state.current = { focused, adjusting, position, duration, width, onStep }
  /** A swipe under way: where the handle was when it began. */
  const panFrom = useRef<number | null>(null)
  const finish = (keep: boolean) => {
    clearTimeout(settle.current)
    clearInterval(held.current)
    const to = target.current
    target.current = null
    if (to == null) return
    if (keep) seekTo(to)
    setScrubbing(null)
  }
  const finishRef = useRef(finish)
  finishRef.current = finish
  const adjustingChanged = useRef(onAdjusting)
  adjustingChanged.current = onAdjusting
  useEffect(
    () => () => {
      clearTimeout(settle.current)
      clearInterval(held.current)
      // Gone while adjusting (the controls replaced by an error): adjusting is over.
      if (state.current.adjusting) adjustingChanged.current?.(false)
    },
    [],
  )
  // The touch surface's swipes reach the app only while adjusting (otherwise they move focus).
  useEffect(() => {
    if (!adjusting) return
    TVEventControl.enableTVPanGesture()
    return () => {
      panFrom.current = null
      TVEventControl.disableTVPanGesture()
    }
  }, [adjusting])
  const step = (seconds: number) => {
    const { position: at, duration: length } = state.current
    const next = nudge(target.current ?? at, seconds, length)
    target.current = next
    setScrubbing(next)
    clearTimeout(settle.current)
    settle.current = setTimeout(() => finishRef.current(true), SCRUB_SETTLE_MS)
  }
  useTVEventHandler((event) => {
    const { focused: on, adjusting: moving, onStep: skip } = state.current
    if (!on || !(moving || skip)) return
    const { duration: length, width: across, position: at } = state.current
    if (event.eventType === 'pan' && event.body) {
      // The handle follows the finger: across the bar's width is the whole file.
      const { state: phase, x } = event.body
      if (phase === 'Began') panFrom.current = target.current ?? at
      else if (panFrom.current != null && x != null && across > 0 && length > 0) {
        clearTimeout(settle.current)
        target.current = nudge(panFrom.current, (x / across) * length, length)
        setScrubbing(target.current)
        if (phase === 'Ended') {
          panFrom.current = null
          settle.current = setTimeout(() => finishRef.current(true), SCRUB_SETTLE_MS)
        }
      }
      return
    }
    // A swipe is the pan's; clicks on the edges step.
    if (event.eventType.startsWith('swipe')) return
    const sign = /left/i.test(event.eventType) ? -1 : /right/i.test(event.eventType) ? 1 : 0
    if (!sign) return
    const move = skip ?? step
    if (event.eventType.startsWith('long')) {
      clearInterval(held.current)
      if (event.eventKeyAction === 0) {
        move(sign * SCRUB_HELD_STEP)
        held.current = setInterval(() => move(sign * SCRUB_HELD_STEP), REPEAT_MS)
      }
    } else if (event.eventKeyAction !== 0) move(skip ? (sign < 0 ? -BACK_STEP : FORWARD_STEP) : sign * SCRUB_STEP)
  })
  // Menu while adjusting drops the change (and stays in the player).
  useMenuKey(() => {
    if (!state.current.adjusting) return false
    finish(false)
    setAdjusting(false)
    return true
  })

  const fraction = (t: number) => (duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 0)
  const { at: played, stop } = useTrackGlide(glide, fraction(value))
  useLayoutEffect(() => {
    if (scrubbing != null || landing != null) stop()
  }, [scrubbing, landing, stop])
  useLayoutEffect(() => onHandle?.(played), [onHandle, played])
  const tip = focused || scrubbing != null || pending != null ? value : null
  const frame = useSettled(tip != null && fileId != null && duration > 0 ? framePath(fileId, tip, duration) : null, FRAME_SETTLE_MS)
  const tipWidth = fileId != null ? PREVIEW + px(8) : px(TIP)
  const tipLeft = Math.min(Math.max(0, fraction(tip ?? 0) * width - tipWidth / 2), Math.max(0, width - tipWidth))
  const thumb = adjusting ? 16 * 1.4 : 16

  return (
    <View style={{ height: px(24), justifyContent: 'center' }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View pointerEvents="none" style={{ height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.2)', marginLeft: onHandle && played * width }}>
        <View style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width }}>
        {buffered.map((range) => (
          <View key={range.start} style={{ position: 'absolute', top: 0, bottom: 0, left: `${range.start * 100}%`, width: `${(range.end - range.start) * 100}%`, backgroundColor: 'rgba(255,255,255,0.35)' }} />
        ))}
        {!onHandle && <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${played * 100}%`, backgroundColor: theme.accent }} />}
        </View>
      </View>
      {tip != null && duration > 0 && width > 0 && (
        <View pointerEvents="none" testID="scrub-tip" style={{ position: 'absolute', bottom: px(24) + px(8), left: tipLeft, width: tipWidth, alignItems: 'center', padding: px(4), borderRadius: radius.md, backgroundColor: 'rgba(0,0,0,0.85)' }}>
          {fileId != null && <Preview path={frame} />}
          <Text style={[type.bodySm, { color: colors.foreground, paddingHorizontal: px(4) }]}>{formatDuration(tip)}</Text>
        </View>
      )}
      <TVFocusGuideView trapFocusLeft={adjusting || !!onStep} trapFocusRight={adjusting || !!onStep} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}>
      <Focusable
        ring={false}
        accessibilityRole="adjustable"
        accessibilityLabel="Position"
        accessibilityHint="Press OK to seek"
        accessibilityValue={{ text: `${formatDuration(value)} of ${formatDuration(duration)}` }}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false)
          setAdjusting(false)
          finish(true)
        }}
        onPress={() => {
          if (!adjusting) return setAdjusting(true)
          finish(true)
          setAdjusting(false)
        }}
        style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}
      >
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: (px(24) - thumb) / 2,
            left: played * width - thumb / 2,
            width: thumb,
            height: thumb,
            borderRadius: thumb / 2,
            backgroundColor: theme.accent,
            // Focused: a 4 px ring; adjusting: bigger, with a gap and a solid ring (the web's player-range).
            boxShadow: adjusting ? `0 0 0 3px ${theme.background}, 0 0 0 5px ${theme.accent}` : focused ? `0 0 0 4px ${theme.accent}` : undefined,
          }}
        />
      </Focusable>
      </TVFocusGuideView>
    </View>
  )
}
