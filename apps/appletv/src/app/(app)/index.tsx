import type { Schemas } from '@lithium/api-client'
import { arrange, DEFAULT_SIDEBAR, libraryEntry, unwrap } from '@lithium/core'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { Page } from '@/components/Page'
import { PosterTile } from '@/components/PosterTile'
import { Row } from '@/components/Row'
import { Skeleton } from '@/components/Skeleton'
import { ErrorText } from '@/components/ui'
import { useFocusArtwork } from '@/lib/artwork'
import { saving } from '@/lib/saving'
import { useSession } from '@/lib/session'
import { colors, layout, px, radius, space, type } from '@/theme'

type Item = Schemas['Item']
type Library = Schemas['Library']

/** Tiles per row (web Home's default "per row"). */
const PER_ROW = 20
const skeletons = () => [1, 2, 3, 4, 5, 6].map((n) => <Skeleton key={n} style={{ width: layout.rowTile, aspectRatio: 2 / 3, borderRadius: radius.lg }} />)

/**
 * Home (web pages/index.tsx): Continue watching, then a row per library in the sidebar's order, with
 * "Show all N". The focused tile tints the page and shows its backdrop.
 */
export default function Home() {
  const { api, signOut } = useSession()
  const { feature } = useFocusArtwork()
  const [continuing, setContinuing] = useState<Item[]>([])
  const [libraries, setLibraries] = useState<Library[] | null>(null)
  const [shelves, setShelves] = useState<Record<number, Item[]>>({})
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      await saving.current
      const [cont, libs, prefs, health] = await Promise.all([
        unwrap(api.GET('/api/v1/me/continue')),
        unwrap(api.GET('/api/v1/libraries')),
        unwrap(api.GET('/api/v1/me/sidebar')).catch(() => DEFAULT_SIDEBAR),
        unwrap(api.GET('/api/v1/health')),
      ])
      setContinuing(cont)
      // Library rows follow the sidebar: its order, without the libraries it hides.
      const shown = arrange(libs.map((library) => ({ id: libraryEntry(health.public_key, library.id), library })), { ...DEFAULT_SIDEBAR, ...prefs }).shown
      setLibraries(shown.map((s) => s.library))
      const pages = await Promise.all(libs.map((library) => unwrap(api.GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit: PER_ROW } } })).then((page) => [library.id, page.items] as const)))
      setShelves(Object.fromEntries(pages))
    } catch (e) {
      if ((e as { status?: number }).status === 401) await signOut()
      setError((e as Error).message)
    }
  }, [api, signOut])

  // Each time Home shows again: what was just watched joins Continue watching.
  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  const open = (item: Item) => router.push({ pathname: '/item/[id]', params: { id: String(item.id) } })
  const tile = (item: Item, first: boolean) => <PosterTile key={item.id} item={item} onPress={() => open(item)} onFeature={feature} autoFocus={first} />
  // Keys land on content: the first tile of the first row.
  const firstShelf = libraries?.find((l) => shelves[l.id]?.length)?.id
  return (
    <Page back={false}>
      <View style={{ gap: space[12] }}>
        <ErrorText>{error}</ErrorText>
        {continuing.length > 0 && <Row title="Continue watching" tiles={continuing.slice(0, PER_ROW).map((item, i) => tile(item, i === 0))} />}
        {libraries === null && !error
          ? [1, 2].map((n) => <Row key={n} title="" tiles={skeletons()} />)
          : libraries?.map((library) => {
              const shelf = shelves[library.id]
              if (shelf && !shelf.length)
                return (
                  <View key={library.id}>
                    <Text accessibilityRole="header" style={[type.title, { marginBottom: space[4], color: colors.foreground }]}>
                      {library.name}
                    </Text>
                    <Text style={[type.body, { color: colors.muted }]}>Nothing here yet. Lithium adds items as it finds them.</Text>
                  </View>
                )
              return (
                <Row
                  key={library.id}
                  title={library.name}
                  more={<ShowAll count={library.stats.item_count} onPress={() => router.push({ pathname: '/library/[id]', params: { id: String(library.id) } })} />}
                  tiles={shelf ? shelf.map((item, i) => tile(item, !continuing.length && library.id === firstShelf && i === 0)) : skeletons()}
                />
              )
            })}
        {libraries?.length === 0 && (
          <View style={{ borderRadius: radius.xl, backgroundColor: colors.surface, padding: space[10] }}>
            <Text style={[type.titleSm, { fontSize: px(20), color: colors.foreground }]}>Nothing to watch yet</Text>
            <Text style={[type.body, { marginTop: space[2], color: colors.muted }]}>Libraries you can see appear here. Ask the owner of this server to share one with you.</Text>
          </View>
        )}
      </View>
    </Page>
  )
}

/** A row's "Show all N" link (text-sm, muted). */
function ShowAll({ count, onPress }: { count: number; onPress: () => void }) {
  return (
    <Focusable accessibilityRole="link" accessibilityLabel={`Show all ${count.toLocaleString('en-US')}`} onPress={onPress}>
      <Text style={[type.bodySm, { color: colors.muted }]}>Show all {count.toLocaleString('en-US')}</Text>
    </Focusable>
  )
}
