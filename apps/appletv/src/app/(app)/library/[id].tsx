import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { router, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { FlatList, Text, View } from 'react-native'
import { BackButton, PageTitle, useMainSize } from '@/components/Page'
import { PosterTile } from '@/components/PosterTile'
import { Skeleton } from '@/components/Skeleton'
import { ErrorText } from '@/components/ui'
import { useFocusArtwork } from '@/lib/artwork'
import { useSession } from '@/lib/session'
import { colors, layout, radius, space, type } from '@/theme'

const PAGE = 60

/** A library's poster grid (web pages/libraries/[server]/[id].tsx): its name and count, then `minmax(9.5rem, 1fr)` columns. */
export default function Library() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { api } = useSession()
  const { feature } = useFocusArtwork()
  const { width, pad } = useMainSize()
  const [library, setLibrary] = useState<Schemas['Library'] | null>(null)
  const [items, setItems] = useState<Schemas['Item'][]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [error, setError] = useState('')
  const inner = width - 2 * pad
  const gap = space[6]
  const columns = Math.max(1, Math.floor((inner + gap) / (layout.gridTile + gap)))
  const tile = (inner - (columns - 1) * gap) / columns

  const more = useCallback(
    async (offset: number) => {
      try {
        const page = await unwrap(api.GET('/api/v1/libraries/{id}/items', { params: { path: { id: Number(id) }, query: { limit: PAGE, offset } } }))
        setItems((current) => (offset === 0 ? page.items : [...current, ...page.items]))
        setTotal(page.total)
      } catch (e) {
        setError((e as Error).message)
      }
    },
    [api, id],
  )

  useEffect(() => {
    unwrap(api.GET('/api/v1/libraries/{id}', { params: { path: { id: Number(id) } } })).then(setLibrary, () => {})
    void more(0)
  }, [api, id, more])

  return (
    <FlatList
      key={columns}
      data={items}
      numColumns={columns}
      keyExtractor={(item) => String(item.id)}
      onEndReached={() => total !== null && items.length < total && more(items.length)}
      onEndReachedThreshold={0.5}
      columnWrapperStyle={columns > 1 ? { gap } : undefined}
      contentContainerStyle={{ paddingHorizontal: pad, paddingVertical: layout.mainPadY, rowGap: space[10] }}
      ListHeaderComponent={
        <View>
          {router.canGoBack() && <BackButton />}
          <PageTitle>{library?.name ?? ''}</PageTitle>
          <Text style={[type.body, { marginTop: space[2], color: colors.muted }]}>{total === null ? ' ' : `${total.toLocaleString('en-US')} items`}</Text>
          <ErrorText>{error}</ErrorText>
        </View>
      }
      ListEmptyComponent={
        total === null && !error ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
            {Array.from({ length: columns * 2 }, (_, n) => (
              <Skeleton key={n} style={{ width: tile, aspectRatio: 2 / 3, borderRadius: radius.lg }} />
            ))}
          </View>
        ) : total === 0 ? (
          <Text style={[type.body, { color: colors.muted }]}>Nothing here yet. Lithium adds items as it finds them.</Text>
        ) : null
      }
      renderItem={({ item, index }) => <PosterTile item={item} width={tile} autoFocus={index === 0} onFeature={feature} onPress={() => router.push({ pathname: '/item/[id]', params: { id: String(item.id) } })} />}
    />
  )
}
