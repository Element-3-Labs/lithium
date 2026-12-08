import type { Schemas } from '@lithium/api-client'
import { FlatList, Text, TVFocusGuideView, View } from 'react-native'
import { colors, space, type } from '@/theme'
import { Poster } from './Poster'

/** A titled row of posters. */
export function Shelf({ title, items, onOpen, autoFocus }: { title: string; items: Schemas['Item'][]; onOpen: (item: Schemas['Item']) => void; autoFocus?: boolean }) {
  if (!items.length) return null
  return (
    <View style={{ gap: space.md }}>
      <Text style={{ color: colors.foreground, fontSize: type.title, fontWeight: '600' }} accessibilityRole="header">{title}</Text>
      {/* The whole row takes the focus from above or below, whatever the column: it goes to the poster last focused here, or the first. */}
      <TVFocusGuideView autoFocus>
        <FlatList
          horizontal
          data={items}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item, index }) => <Poster item={item} onPress={() => onOpen(item)} autoFocus={autoFocus && index === 0} />}
          ItemSeparatorComponent={() => <View style={{ width: space.md }} />}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingVertical: space.sm, paddingHorizontal: 4 }}
        />
      </TVFocusGuideView>
    </View>
  )
}
