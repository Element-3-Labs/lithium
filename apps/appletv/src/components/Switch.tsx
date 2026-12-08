import { View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { colors, px } from '@/theme'

/** The web's ui/switch, drawn only (its row is the focusable): 2rem × 1.15rem, a 1rem thumb. */
export function Switch({ on }: { on: boolean }) {
  const theme = useTheme()
  return (
    <View style={{ width: px(32), height: px(18.4), borderRadius: 9999, justifyContent: 'center', paddingHorizontal: 1, backgroundColor: on ? theme.accent : theme.border }}>
      <View style={{ width: px(16), height: px(16), borderRadius: 9999, alignSelf: on ? 'flex-end' : 'flex-start', backgroundColor: on ? theme.accentForeground : colors.foreground }} />
    </View>
  )
}
