import { Check, Radio } from 'lucide-react-native'
import { Text, View } from 'react-native'
import { colors, px, radius, space } from '@/theme'

const LABEL = { stream: 'Stream', watched: 'Watched' } as const

/** A pill in a line of text (web TileBadge `inline`): what the person has watched, or that it streams. */
export function TileBadge({ state }: { state: keyof typeof LABEL }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1.5], borderRadius: radius.full, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', paddingHorizontal: space[2], paddingVertical: space[0.5] }}>
      {state === 'watched' ? <Check size={px(12)} color={colors.success} /> : <Radio size={px(12)} color={colors.accent} />}
      <Text style={{ fontSize: px(11.2), lineHeight: px(16), fontWeight: '500', letterSpacing: 0.025 * px(11.2), color: 'rgba(255,255,255,0.9)' }}>{LABEL[state]}</Text>
    </View>
  )
}
