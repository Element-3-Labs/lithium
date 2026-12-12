import { effects, motion } from '@lithium/tokens'
import type { ReactNode } from 'react'
import { type DimensionValue, StyleSheet, View, type ViewStyle } from 'react-native'
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useLiveTheme } from '@/lib/artwork'
import { layout, px, radius } from '@/theme'

/**
 * A tile's focus, on the UI thread: `focus(on)` from the tile's onFocus/onBlur starts it at once,
 * with no render of the tile (web PosterTile: the frame grows to 105% over 200 ms, the ring shows).
 */
export function useTileFocus() {
  /** 0 → 1 as the frame grows. */
  const grown = useSharedValue(0)
  /** 1 while focused: the ring, at once. */
  const ring = useSharedValue(0)
  const focus = (on: boolean) => {
    ring.value = on ? 1 : 0
    grown.value = withTiming(on ? 1 : 0, { duration: motion.base })
  }
  return { grown, ring, focus }
}

/**
 * A tile's artwork frame: growing with focus, the lift shadow under it (the focused tile's alone, as
 * ~200 blurred shadows at rest cost the TV's GPU on every scroll), its ground in the artwork's
 * colours, and the accent ring.
 */
export function TileFrame({ state, width, height, aspectRatio, corner = radius.lg, children }: { state: ReturnType<typeof useTileFocus>; width: number; height?: number; aspectRatio?: number; corner?: number; children: ReactNode }) {
  const { grown, ring } = state
  const lift = useAnimatedStyle(() => ({ transform: [{ scale: 1 + (effects.focusScale - 1) * grown.value }] }))
  const shadow = useAnimatedStyle(() => ({ opacity: grown.value }))
  return (
    <Animated.View style={[{ width, height, aspectRatio, borderRadius: corner }, lift]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: corner, boxShadow: `0 ${px(8)}px ${px(24)}px ${px(-12)}px rgba(0,0,0,0.6)` }, shadow]} />
      <Ground corner={corner}>{children}</Ground>
      <FocusRing shown={ring} radius={corner} />
    </Animated.View>
  )
}

/**
 * The tile's ground: the theme's raised surface, as white over the page's ground (8% matches
 * `surfaceMix.raised` on the default ground). It takes the artwork's tint from what's under it, so
 * a recolour updates no tile: with a colour of its own, one recolour updated every tile on Home in one frame.
 */
export function Ground({ corner = radius.lg, children }: { corner?: number; children: ReactNode }) {
  return <View style={{ flex: 1, borderRadius: corner, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.08)' }}>{children}</View>
}

/** A bar in the theme's accent (the resume bar), following the artwork's colours on the UI thread. */
export function Accent({ width, style }: { width: DimensionValue; style?: ViewStyle }) {
  const live = useLiveTheme()
  const accent = useAnimatedStyle(() => ({ backgroundColor: live.value.accent }))
  return <Animated.View style={[style, { width }, accent]} />
}

/** The focus ring (components/Focusable `Ring`), always there and shown by `shown`: no render to show it. */
function FocusRing({ shown, radius: corner }: { shown: SharedValue<number>; radius: number }) {
  const live = useLiveTheme()
  const out = layout.ring + layout.ringOffset
  // Only the shown ring takes the accent: the others keep their values, so a recolour updates none of them.
  const ring = useAnimatedStyle(() => (shown.value ? { opacity: shown.value, borderColor: live.value.accent } : { opacity: 0, borderColor: 'transparent' }))
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: -out, left: -out, right: -out, bottom: -out, borderWidth: layout.ring, borderRadius: corner + out }, ring]} />
}
