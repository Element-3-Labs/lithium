import { CircleCheck, OctagonX, TriangleAlert } from 'lucide-react-native'
import { useEffect } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { colors, px, radius, space, type, withAlpha } from '@/theme'

const TONES = {
  success: { color: colors.success, Icon: CircleCheck },
  warning: { color: colors.warning, Icon: TriangleAlert },
  error: { color: colors.danger, Icon: OctagonX },
} as const

/**
 * A short message (the web's toasts, sonner at the top right with richColors): "Nothing to play here.",
 * an error in its tone, for 4 s. shortcut: one at a time (a new one replaces it); sonner stacks them.
 */
export function NoticeHost() {
  const said = notice.use()
  const theme = useTheme()
  useEffect(() => {
    if (!said) return
    const done = setTimeout(() => notice.set(null), 4000)
    return () => clearTimeout(done)
  }, [said])
  if (!said) return null
  const { text, tone } = typeof said === 'string' ? { text: said, tone: null } : said
  const toned = tone ? TONES[tone] : null
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'flex-end', justifyContent: 'flex-start', padding: px(48) }]}>
      <Animated.View
        key={text}
        entering={FadeIn.duration(150)}
        exiting={FadeOut.duration(150)}
        accessibilityRole="alert"
        style={{
          width: px(356),
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: space[2],
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: toned ? withAlpha(toned.color, 0.4) : theme.border,
          backgroundColor: colors.surfaceRaisedFlat,
          paddingHorizontal: space[4],
          paddingVertical: space[4],
          overflow: 'hidden',
        }}
      >
        {toned && <View style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(toned.color, 0.12) }]} />}
        {toned && <toned.Icon size={px(16)} color={toned.color} style={{ marginTop: px(2) }} />}
        <Text style={[type.bodySm, { flex: 1, fontWeight: '500', color: toned ? toned.color : colors.foreground }]}>{text}</Text>
      </Animated.View>
    </View>
  )
}
