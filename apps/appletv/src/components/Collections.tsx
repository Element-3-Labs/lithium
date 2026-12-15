import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { router } from 'expo-router'
import { Layers } from 'lucide-react-native'
import { Fragment, useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { Focusable } from '@/components/Focusable'
import { useTileSize } from '@/components/Grid'
import { Row } from '@/components/Row'
import { TileFrame, useTileFocus } from '@/components/TileFrame'
import { tick } from '@/lib/navSound'
import { useSession } from '@/lib/session'
import { colors, px, space, type } from '@/theme'

type Collection = Schemas['Collection']

/** A collection's page. */
export const collectionHref = (server: string, id: number) => ({ pathname: '/collections/[server]/[id]' as const, params: { server, id: String(id) } })

/** A collection in a row (web components/collections/CollectionTile.tsx): its first poster, its name and size; opens its page. */
function CollectionTile({ collection: c }: { collection: Collection }) {
  const { key } = useSession()
  const width = useTileSize(2 / 3)
  const look = useTileFocus()
  const [first] = c.covers
  return (
    <Pressable
      focusable
      accessibilityRole="link"
      accessibilityLabel={c.name}
      onPress={() => router.push(collectionHref(key, c.id))}
      onFocus={() => {
        look.focus(true)
        tick()
      }}
      onBlur={() => look.focus(false)}
      style={{ width, gap: space[3] }}
    >
      <TileFrame state={look} width={width} height={width * 1.5}>
        {first ? (
          <AuthImage path={first} width={width} style={{ width: '100%', height: '100%' }} />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Layers size={px(32)} color={colors.muted} style={{ opacity: 0.6 }} />
          </View>
        )}
      </TileFrame>
      <View style={{ paddingHorizontal: space[0.5] }}>
        <Text numberOfLines={1} style={[type.body, { color: colors.foreground, fontWeight: '500' }]}>
          {c.name}
        </Text>
        <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>
          {c.item_count === 1 ? '1 title' : `${c.item_count} titles`}
        </Text>
      </View>
    </Pressable>
  )
}

/** A movie, show or video library's collections, in a row above its titles (web LibraryCollections); nothing when it has none. Making them is in the web. */
export function LibraryCollections({ library }: { library: number }) {
  const { api } = useSession()
  const [collections, setCollections] = useState<Collection[]>([])
  useEffect(() => {
    let live = true
    unwrap(api.GET('/api/v1/libraries/{id}/collections', { params: { path: { id: library } } })).then(
      (list) => live && setCollections(list.filter((c) => c.item_count > 0)),
      () => live && setCollections([]),
    )
    return () => {
      live = false
    }
  }, [api, library])
  if (!collections.length) return null
  return <Row title="Collections" tiles={collections.map((c) => <CollectionTile key={c.id} collection={c} />)} />
}

/** "Part of" the collections a title is in, each opening its page (web PartOf); nothing when it's in none. */
export function PartOf({ item }: { item: number }) {
  const { api, key } = useSession()
  const [collections, setCollections] = useState<Collection[]>([])
  useEffect(() => {
    let live = true
    unwrap(api.GET('/api/v1/items/{id}/collections', { params: { path: { id: item } } })).then(
      (list) => live && setCollections(list),
      () => live && setCollections([]),
    )
    return () => {
      live = false
    }
  }, [api, item])
  if (!collections.length) return null
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}>
      <Layers size={px(16)} color={colors.muted} />
      <Text style={[type.body, { color: colors.muted }]}>Part of</Text>
      {collections.map((c, i) => (
        <Fragment key={c.id}>
          {i > 0 && <Text style={[type.body, { color: colors.muted }]}>,</Text>}
          <Focusable accessibilityRole="link" accessibilityLabel={c.name} onPress={() => router.push(collectionHref(key, c.id))} style={{ paddingHorizontal: space[1] }}>
            <Text style={[type.body, { color: colors.foreground, fontWeight: '500' }]}>{c.name}</Text>
          </Focusable>
        </Fragment>
      ))}
    </View>
  )
}
