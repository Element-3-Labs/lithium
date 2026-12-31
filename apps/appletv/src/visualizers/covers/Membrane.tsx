import { createMembrane } from '@lithium/core'
import { type ReactNode, useEffect, useState } from 'react'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { hearBass, optionOf, type Stage } from '../sdk'
import { REACT } from './manifest'

/** The covers, moving like a loudspeaker membrane with the song's bass while "React to the music" is on (web Membrane: `createMembrane`'s spring, easing in and out). */
export function Membrane({ sound, playing, children }: { sound: Stage['sound']; playing: boolean; children: ReactNode }) {
  const on = optionOf(REACT).use() && !!sound
  const scale = useSharedValue(1)
  const [motion] = useState(createMembrane)
  useEffect(() => {
    let level: number | null = null
    let at = 0
    const stop = on ? hearBass((heard) => ((level = heard), (at = Date.now()))) : () => {}
    let frame = 0
    let last = Date.now()
    const tick = () => {
      const now = Date.now()
      // No bass for a quarter of a second (paused, a song the tap can't hear): none.
      const value = motion.step(now - at < 250 ? level : null, (now - last) / 1000, on && playing)
      last = now
      scale.value = value
      // At rest, off or paused: no frames until that changes.
      if ((!on || !playing) && Math.abs(value - 1) < 1e-4) return void (scale.value = 1)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => (cancelAnimationFrame(frame), stop())
  }, [on, playing, motion, scale])
  const moving = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  return <Animated.View style={moving}>{children}</Animated.View>
}
