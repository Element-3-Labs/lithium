import { motion } from '@lithium/tokens'
import { type ReactNode, useEffect } from 'react'
import type { ViewStyle } from 'react-native'
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated'
import { useSettled } from '@/lib/scene'
import { colors, radius } from '@/theme'

/**
 * A placeholder shaped like what's loading (web ui/skeleton: bg-foreground/10, pulsing; still under reduced
 * motion, which reanimated follows). It shows only 150 ms after the page's cross-fade: what loads sooner (a
 * cache) shows no skeleton.
 */
export function Skeleton({ style }: { style?: ViewStyle }) {
  const pulse = useSharedValue(0)
  const settled = useSettled()
  useEffect(() => {
    if (!settled) return
    const breathe = withRepeat(withTiming(0.5, { duration: 1000, easing: Easing.bezier(0.4, 0, 0.6, 1) }), -1, true)
    pulse.value = withDelay(150, withSequence(withTiming(1, { duration: motion.base }), breathe))
  }, [pulse, settled])
  const fade = useAnimatedStyle(() => ({ opacity: pulse.value }))
  return <Animated.View style={[{ borderRadius: radius.md, backgroundColor: colors.foreground10 }, style, fade]} />
}

/** A page's content once loaded: it fades in over where its skeleton was, instead of popping in, once the page's cross-fade is over. */
export function Reveal({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  if (!useSettled()) return null
  return (
    <Animated.View entering={FadeIn.duration(motion.base)} style={style}>
      {children}
    </Animated.View>
  )
}
