import { motion } from '@lithium/tokens'
import { createContext, type ReactElement, useContext, useEffect, useState } from 'react'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { sceneFade } from './sceneFade'

/** Outside a stack page (bare pages, the player): nothing to wait for. */
const Settled = createContext(true)
/**
 * Whether this page's opening cross-fade is over: heavy content (rows past the first screenful, a grid,
 * a title's details, the page's artwork) mounts then, not in the animation's frames.
 */
export const useSettled = () => useContext(Settled)

type Transition = { data?: { closing?: boolean } }
/** What a native stack page's `navigation` has that this uses. */
type Stacked = {
  addListener: (type: 'transitionStart' | 'transitionEnd' | 'focus', listener: (e: Transition) => void) => () => void
  isFocused: () => boolean
  getState: () => { routes: { key: string }[] }
}

/**
 * Each page of the (app) stack (its `screenLayout`): it fades out as a page is pushed over it and back in
 * as that page is popped, on the UI thread, alongside the native fade of the page on top (`sceneFade`).
 */
export function Scene({ navigation, routeKey, children }: { navigation: Stacked; routeKey: string; children: ReactElement }) {
  const shown = useSharedValue(1)
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    // shortcut: a fallback in case the stack never says the page appeared; on a very busy JS thread it could mount content mid-fade.
    const fallback = setTimeout(() => setSettled(true), motion.page * 2)
    const offStart = navigation.addListener('transitionStart', (e) => {
      const to = sceneFade(!!e.data?.closing, navigation.isFocused(), navigation.getState().routes.some((r) => r.key === routeKey))
      // Reanimated's timings follow reduced motion (the stack has no animation then).
      if (to !== null) shown.value = withTiming(to, { duration: motion.page })
    })
    const offEnd = navigation.addListener('transitionEnd', (e) => {
      if (!e.data?.closing) setSettled(true)
    })
    // In front again, it shows, whatever the stack said: a page is never left see-through.
    const offFocus = navigation.addListener('focus', () => (shown.value = withTiming(1, { duration: motion.page })))
    return () => {
      clearTimeout(fallback)
      offStart()
      offEnd()
      offFocus()
    }
  }, [navigation, routeKey, shown])
  const fade = useAnimatedStyle(() => ({ opacity: shown.value }))
  return (
    <Animated.View style={[{ flex: 1 }, fade]}>
      <Settled.Provider value={settled}>{children}</Settled.Provider>
    </Animated.View>
  )
}
