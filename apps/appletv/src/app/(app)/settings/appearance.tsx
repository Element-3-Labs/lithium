import { useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { Placeholder } from '@/components/Placeholder'
import { Switch } from '@/components/Switch'
import { navSoundOn, setNavSound } from '@/lib/navSound'
import { colors, px, space, type } from '@/theme'

// shortcut: only the web's "Navigation sound" row; the full Appearance page comes with the settings phase.
export default function Screen() {
  const [on, setOn] = useState(navSoundOn)
  const toggle = () => {
    setOn(!on)
    void setNavSound(!on)
  }
  return (
    <Placeholder title="Appearance">
      {/* web pages/settings/appearance.tsx: the name and hint, the switch at the right. */}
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
        <Switch on={on} />
      </Focusable>
    </Placeholder>
  )
}
