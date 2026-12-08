import { type HomeKind, type KindsKey, ROW_KINDS } from '@lithium/core'
import { Text, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { setHomeSections, useHomeSections } from '@/lib/homeSections'
import { colors, radius, space, type } from '@/theme'
import { Focusable } from './Focusable'

const LABELS: Record<HomeKind, string> = { movie: 'Movies', show: 'TV Shows', music: 'Music' }

/** Movies, TV Shows and Music toggles for a Home row, remembered on this device (web components/KindToggles.tsx). */
export function KindToggles({ setting }: { setting: KindsKey }) {
  const theme = useTheme()
  const kinds = useHomeSections()[setting]
  return (
    <View accessibilityLabel="Show" style={{ flexDirection: 'row', gap: space[1] }}>
      {ROW_KINDS[setting].map((kind) => {
        const on = kinds.includes(kind)
        // The last kind on stays on: with none, the row would be empty.
        const last = on && kinds.length === 1
        return (
          <Focusable
            key={kind}
            accessibilityRole="button"
            accessibilityLabel={LABELS[kind]}
            accessibilityState={{ selected: on, disabled: last }}
            radius={radius.full}
            onPress={() => !last && setHomeSections({ [setting]: on ? kinds.filter((k) => k !== kind) : ROW_KINDS[setting].filter((k) => k === kind || kinds.includes(k)) })}
            style={{ paddingHorizontal: space[3], paddingVertical: space[1], backgroundColor: on ? theme.surfaceRaised : undefined }}
          >
            {({ focused }) => <Text style={[type.bodySm, { color: on || focused ? colors.foreground : colors.muted, fontWeight: on ? '500' : '400' }]}>{LABELS[kind]}</Text>}
          </Focusable>
        )
      })}
    </View>
  )
}
