import type { Schemas } from '@lithium/api-client'
import { Text, View } from 'react-native'
import { colors, posterWidth, radius, space, type } from '@/theme'
import { AuthImage } from './AuthImage'
import { Focusable } from './Focusable'

/** A poster tile: artwork (or the title), title, year or progress. */
export function Poster({ item, onPress, width = posterWidth, autoFocus }: { item: Schemas['Item']; onPress: () => void; width?: number; autoFocus?: boolean }) {
  const wide = item.kind === 'episode'
  const height = wide ? width * 0.5625 : width * 1.5
  const progress = !item.watched && item.position > 0 && item.duration ? Math.min(1, item.position / item.duration) : 0
  return (
    <View style={{ width, gap: space.sm }}>
      <Focusable grow onPress={onPress} hasTVPreferredFocus={autoFocus} accessibilityRole="button" accessibilityLabel={item.title} style={{ borderRadius: radius.md }}>
        <View style={{ width: width - 6, height, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surfaceRaised, justifyContent: 'center' }}>
          {item.poster_url ? (
            <AuthImage path={`${item.poster_url}&width=${Math.round(width * 2)}`} style={{ width: '100%', height: '100%' }} />
          ) : (
            <Text style={{ color: colors.muted, fontSize: type.caption, textAlign: 'center', padding: space.sm }}>{item.title}</Text>
          )}
          {progress > 0 && (
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: 'rgba(0,0,0,0.6)' }}>
              <View style={{ width: `${progress * 100}%`, height: 4, backgroundColor: colors.accent }} />
            </View>
          )}
        </View>
      </Focusable>
      <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: type.caption + 1, fontWeight: '500' }}>{item.title}</Text>
      {item.year ? <Text style={{ color: colors.muted, fontSize: type.caption }}>{item.year}</Text> : null}
    </View>
  )
}
