import { useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { Placeholder } from '@/components/Placeholder'
import { useTheme } from '@/lib/artwork'
import { navSoundOn, setNavSound } from '@/lib/navSound'
import { colors, px, space, type } from '@/theme'

// shortcut: only the web's "Navigation sound" row; the full Appearance page comes with the settings phase.
export default function Screen() {
  const theme = useTheme()
  const [on, setOn] = useState(navSoundOn)
  const toggle = () => {
    setOn(!on)
    void setNavSound(!on)
  }
  return (
    <Placeholder title="Appearance">
      {/* web pages/settings/appearance.tsx: the name and hint, the switch at the right (ui/switch: 2rem × 1.15rem, a 1rem thumb). */}
      <Focusable
        accessibilityRole="switch"
        accessibilityLabel="Navigation sound"
        accessibilityState={{ checked: on }}
        hasTVPreferredFocus
        onPress={toggle}
        style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[6], maxWidth: px(512) }}
      >
        <View style={{ flex: 1 }}>
          <Text style={[type.body, { color: colors.foreground, fontWeight: '500' }]}>Navigation sound</Text>
          <Text style={[type.bodySm, { marginTop: space[1], color: colors.muted }]}>A soft tick as you move with the arrow keys or a remote.</Text>
        </View>
        <View style={{ width: px(32), height: px(18.4), borderRadius: 9999, justifyContent: 'center', paddingHorizontal: 1, backgroundColor: on ? theme.accent : theme.border }}>
          <View style={{ width: px(16), height: px(16), borderRadius: 9999, alignSelf: on ? 'flex-end' : 'flex-start', backgroundColor: on ? theme.accentForeground : colors.foreground }} />
        </View>
      </Focusable>
    </Placeholder>
  )
}
