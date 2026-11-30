import type { Schemas } from '@lithium/api-client'
import { router, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { FlatList, Text, useWindowDimensions, View } from 'react-native'
import { Poster } from '@/components/Poster'
import { ErrorText, Loading } from '@/components/ui'
import { unwrap } from '@lithium/core'
import { useSession } from '@/lib/session'
import { colors, posterWidth, space, type } from '@/theme'

const PAGE = 60

export default function Library() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { api } = useSession()
  const { width } = useWindowDimensions()
  const [library, setLibrary] = useState<Schemas['Library'] | null>(null)
  const [items, setItems] = useState<Schemas['Item'][]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [error, setError] = useState('')
  const columns = Math.max(2, Math.floor((width - 2 * space.gutter) / (posterWidth + space.md)))

  const more = useCallback(async (offset: number) => {
    try {
      const page = await unwrap(api.GET('/api/v1/libraries/{id}/items', { params: { path: { id: Number(id) }, query: { limit: PAGE, offset } } }))
      setItems((current) => (offset === 0 ? page.items : [...current, ...page.items]))
      setTotal(page.total)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [api, id])

  useEffect(() => {
    unwrap(api.GET('/api/v1/libraries/{id}', { params: { path: { id: Number(id) } } })).then(setLibrary, () => {})
    void more(0)
  }, [api, id, more])

  if (total === null && !error) return <Loading />
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <FlatList
        key={columns}
        data={items}
        numColumns={columns}
        keyExtractor={(item) => String(item.id)}
        onEndReached={() => total !== null && items.length < total && more(items.length)}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          <View style={{ gap: space.sm, marginBottom: space.lg }}>
            <Text style={{ color: colors.foreground, fontSize: type.display, fontWeight: '700' }} accessibilityRole="header">{library?.name ?? ''}</Text>
            <ErrorText>{error}</ErrorText>
          </View>
        }
        renderItem={({ item, index }) => (
          <View style={{ marginRight: space.md, marginBottom: space.lg }}>
            <Poster item={item} autoFocus={index === 0} onPress={() => router.push({ pathname: '/item/[id]', params: { id: String(item.id) } })} />
          </View>
        )}
        contentContainerStyle={{ padding: space.gutter }}
      />
    </View>
  )
}
