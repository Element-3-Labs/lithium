import { useEffect } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { colors, px, radius, space, type } from '@/theme'

/** A short message (the web's toasts: "Nothing to play here.", an error), for 4 s at the bottom, clear of the music bar. */
export function NoticeHost() {
  const said = notice.use()
  const theme = useTheme()
  useEffect(() => {
    if (!said) return
    const done = setTimeout(() => notice.set(null), 4000)
    return () => clearTimeout(done)
  }, [said])
  if (!said) return null
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'flex-end', paddingBottom: px(144) }]}>
      <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} accessibilityRole="alert" style={{ maxWidth: px(560), borderRadius: radius.lg, borderWidth: 1, borderColor: theme.border, backgroundColor: colors.surfaceRaisedFlat, paddingHorizontal: space[4], paddingVertical: space[3] }}>
        <Text style={[type.bodySm, { color: colors.foreground }]}>{said}</Text>
      </Animated.View>
    </View>
  )
}
