import { useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { colors, px, space, type } from '@/theme'

const style = [type.bodyLg, { color: 'rgba(236,236,236,0.9)' }]

/**
 * A title's description on two lines, with "more" at the end of the second line when it runs longer
 * ("less" closes it again), as the web's components/Description.tsx. An unclamped, invisible copy of
 * the text, in the same slot, tells whether the two lines cut it.
 */
export function Description({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  return (
    <View style={{ maxWidth: px(18 * 0.55 * 68), flexDirection: 'row', alignItems: 'flex-end', gap: space[3] }}>
      <View style={{ flex: 1 }}>
        <Text style={style} numberOfLines={open ? 0 : 2}>
          {text}
        </Text>
        <Text style={[style, { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 }]} aria-hidden importantForAccessibility="no-hide-descendants" onTextLayout={(e) => setLong(e.nativeEvent.lines.length > 2)}>
          {text}
        </Text>
      </View>
      {long && (
        <Focusable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ paddingHorizontal: space[2] }}>
          {({ focused }) => <Text style={[type.bodyLg, { fontWeight: '600', color: colors.foreground, textDecorationLine: focused ? 'underline' : 'none' }]}>{open ? 'less' : 'more'}</Text>}
        </Focusable>
      )}
    </View>
  )
}
