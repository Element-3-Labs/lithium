import { Text, View } from 'react-native'
import { colors, type } from '@/theme'
import { Button } from './ui'

/**
 * The end of a list that has more (web components/LoadMore.tsx): the next page loads as the remote
 * reaches it, and its button does the same after an error. Nothing once there's no more.
 */
export function LoadMore({ more, loading, failed = false, onMore }: { more: boolean; loading: boolean; failed?: boolean; onMore: () => void }) {
  if (!more) return null
  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      {failed && (
        <Text accessibilityRole="alert" style={[type.bodySm, { color: colors.danger }]}>
          The next titles couldn’t be loaded.
        </Text>
      )}
      <Button large label={loading ? 'Loading…' : failed ? 'Try again' : 'Load more'} disabled={loading} onPress={onMore} onFocus={() => !loading && !failed && onMore()} />
    </View>
  )
}
