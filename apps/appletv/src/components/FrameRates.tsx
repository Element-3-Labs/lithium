import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useFrameCallback, useSharedValue } from 'react-native-reanimated'
import { frameRates } from '@/lib/frameRates'
import { colors, space, type } from '@/theme'

/**
 * The screen's frame rate (UI: the native thread, which draws and animates) and the app's (JS: where
 * focus, pages and data are handled), each second, with the longest JS stall: what drops frames on
 * this TV. Shown when turned on in Settings → Appearance.
 */
export function FrameRates() {
  const on = frameRates.use()
  return on ? <Counter /> : null
}

function Counter() {
  const ui = useSharedValue(0)
  useFrameCallback(() => {
    ui.value += 1
  })
  const [shown, setShown] = useState({ ui: 0, js: 0, stall: 0 })
  useEffect(() => {
    let js = 0
    let stall = 0
    let last = performance.now()
    let frame = requestAnimationFrame(function count(now) {
      js += 1
      stall = Math.max(stall, now - last)
      last = now
      frame = requestAnimationFrame(count)
    })
    const each = setInterval(() => {
      setShown({ ui: ui.value, js, stall: Math.round(stall) })
      ui.value = 0
      js = 0
      stall = 0
    }, 1000)
    return () => {
      cancelAnimationFrame(frame)
      clearInterval(each)
    }
  }, [ui])
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: space[4], right: space[4], paddingHorizontal: space[3], paddingVertical: space[1.5], borderRadius: space[2], backgroundColor: 'rgba(0,0,0,0.75)' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={[type.bodySm, { color: colors.foreground, fontVariant: ['tabular-nums'] }]}>{`UI ${shown.ui} fps · JS ${shown.js} fps · longest JS frame ${shown.stall} ms`}</Text>
    </View>
  )
}
