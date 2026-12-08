import { Unplug } from 'lucide-react-native'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { colors, px, radius, space, type, withAlpha } from '@/theme'
import { Button } from './ui'

/**
 * Home's line while the server doesn't answer (web components/ServerDown.tsx ServerDownNotice), with
 * Try again, which says it's checking while it does.
 * shortcut: without the owner's message (the web reads it from the server's down page); add it with the reachability store.
 */
export function ServerDownNotice({ name, onRetry }: { name: string | null; onRetry: () => Promise<unknown> }) {
  const [checking, setChecking] = useState(false)
  return (
    <View accessibilityRole="summary" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: space[4], rowGap: space[3], borderRadius: radius.xl, borderWidth: 1, borderColor: withAlpha(colors.warning, 0.6), backgroundColor: withAlpha(colors.warning, 0.1), paddingHorizontal: space[5], paddingVertical: space[4] }}>
      <Unplug size={px(20)} color={colors.warning} style={{ marginTop: space[0.5] }} />
      <View style={{ flex: 1, gap: space[1] }}>
        <Text style={[type.bodySm, { color: colors.foreground, fontWeight: '500' }]}>{`${name || 'A server'} isn’t answering`}</Text>
        <Text style={[type.bodySm, { color: colors.muted }]}>Its titles are dimmed until it’s back.</Text>
      </View>
      <Button
        small
        label={checking ? 'Checking…' : 'Try again'}
        disabled={checking}
        onPress={() => {
          setChecking(true)
          void onRetry().finally(() => setChecking(false))
        }}
      />
    </View>
  )
}
