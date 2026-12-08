import { type Badge, watchedBy } from '@lithium/core'
import { Text, View } from 'react-native'
import { px } from '@/theme'
import { Avatar } from './Sidebar'

/** Up to three overlapping avatars of people who watched, then "+N"; one label says it all (web components/ViewerBadges.tsx). */
export function ViewerBadges({ badges, viewers, verb }: { badges: Badge[]; viewers: number; verb?: string }) {
  const shown = badges.slice(0, 3)
  const more = viewers - shown.length
  if (!shown.length) return null
  // ring-2 ring-black/70: 2 CSS px, unscaled.
  const ring = { borderWidth: 2, borderColor: 'rgba(0,0,0,0.7)', borderRadius: 9999 }
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={watchedBy(badges.map((b) => b.name), viewers, verb)} style={{ flexDirection: 'row', alignItems: 'center' }}>
      {shown.map((b, i) => (
        <View key={b.name} style={[ring, i > 0 && { marginLeft: -px(6) }]}>
          <Avatar name={b.name} seed={b.name} url={b.avatar_url} size={px(20)} />
        </View>
      ))}
      {more > 0 && (
        <View style={{ marginLeft: px(4), borderRadius: 9999, backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: px(6) }}>
          <Text style={{ fontSize: px(10.4), lineHeight: px(20), fontWeight: '600', color: '#fff' }}>+{more}</Text>
        </View>
      )}
    </View>
  )
}
