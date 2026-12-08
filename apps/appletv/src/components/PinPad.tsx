import { Text, View } from 'react-native'
import { colors, radius, space, type } from '@/theme'
import { Focusable } from './Focusable'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK']

/** A PIN pad for the remote: digits, delete, and OK once 4 digits are in. */
export function PinPad({ pin, onChange, onSubmit, busy }: { pin: string; onChange: (pin: string) => void; onSubmit: () => void; busy?: boolean }) {
  const press = (key: string) => {
    if (key === '⌫') onChange(pin.slice(0, -1))
    else if (key === 'OK') pin.length >= 4 && onSubmit()
    else if (pin.length < 8) onChange(pin + key)
  }
  return (
    <View style={{ gap: space[6], alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', gap: space[4] }} accessibilityLabel={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(4, pin.length) }, (_, n) => (
          <View key={n} style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: n < pin.length ? colors.accent : colors.muted, backgroundColor: n < pin.length ? colors.accent : 'transparent' }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: 3 * 88 + 2 * space[2], gap: space[2] }}>
        {KEYS.map((key, n) => (
          <Focusable
            key={key}
            onPress={() => press(key)}
            disabled={busy || (key === 'OK' && pin.length < 4)}
            hasTVPreferredFocus={n === 0}
            accessibilityRole="button"
            accessibilityLabel={key === '⌫' ? 'Delete last digit' : key}
            style={{ width: 88, height: 72, alignItems: 'center', justifyContent: 'center', backgroundColor: key === 'OK' ? colors.accent : colors.surfaceRaisedFlat, borderRadius: radius.md }}
          >
            <Text style={{ color: key === 'OK' ? colors.accentForeground : colors.foreground, fontSize: type.titleSm.fontSize, fontWeight: '600' }}>{key}</Text>
          </Focusable>
        ))}
      </View>
    </View>
  )
}
