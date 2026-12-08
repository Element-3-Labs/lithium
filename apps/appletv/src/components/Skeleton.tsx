import { useEffect } from 'react'
import type { ViewStyle } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { colors, radius } from '@/theme'

/** A placeholder shaped like what's loading (web ui/skeleton: bg-foreground/10, pulsing; still under reduced motion, which reanimated follows). */
export function Skeleton({ style }: { style?: ViewStyle }) {
  const pulse = useSharedValue(1)
  useEffect(() => {
    pulse.value = withRepeat(withTiming(0.5, { duration: 1000, easing: Easing.bezier(0.4, 0, 0.6, 1) }), -1, true)
  }, [pulse])
  const fade = useAnimatedStyle(() => ({ opacity: pulse.value }))
  return <Animated.View style={[{ borderRadius: radius.md, backgroundColor: colors.foreground10 }, style, fade]} />
}
