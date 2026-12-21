import type { Schemas } from '@lithium/api-client'
import { type ApiError, unwrap } from '@lithium/core'
import { useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Grid } from '@/components/Grid'
import { Page, PageTitle } from '@/components/Page'
import { PosterTile } from '@/components/PosterTile'
import { Skeleton } from '@/components/Skeleton'
import { ErrorText } from '@/components/ui'
import { ItemMenuButton } from '@/components/ItemMenu'
import { linkActions } from '@/components/ShareLink'
import { useFocusArtwork } from '@/lib/artwork'
import { ServerScope, useSession } from '@/lib/session'
import { colors, layout, px, radius, space, type } from '@/theme'

const KIND_NOTE = { auto: 'A box set: its films join as they’re matched.', smart: 'Fills itself from its rules.', manual: '' } as const

/** A collection (web pages/collections/[server]/[id].tsx in TV mode): its name, size and summary, then its titles; the first takes the focus. Editing is in the web. */
export default function Screen() {
  const { server } = useLocalSearchParams<{ server: string }>()
  return (
    <ServerScope server={server}>
      <CollectionPage />
    </ServerScope>
  )
}

function CollectionPage() {
  const id = Number(useLocalSearchParams<{ id: string }>().id)
  const { api, key } = useSession()
  const { feature } = useFocusArtwork()
  const [collection, setCollection] = useState<Schemas['CollectionDetail'] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    setCollection(null)
    unwrap(api.GET('/api/v1/collections/{id}', { params: { path: { id } } })).then(setCollection, (e: ApiError) =>
      setError(e.status === 404 ? 'This collection isn’t available. It may have been deleted, or it isn’t shared with you.' : e.message),
    )
  }, [api, id])

  const links = collection ? linkActions(key, `/collections/${key}/${id}`, collection.name, false) : []
  return (
    <Page>
      <View style={{ gap: space[8] }}>
        <View style={{ gap: space[2] }}>
          <PageTitle>{collection?.name ?? ''}</PageTitle>
          {collection && (
            <Text style={[type.body, { color: colors.muted }]}>
              {[collection.items.length === 1 ? '1 title' : `${collection.items.length} titles`, KIND_NOTE[collection.kind]].filter(Boolean).join(' · ')}
            </Text>
          )}
          {collection?.summary ? <Text style={[type.bodyLg, { color: colors.foreground, maxWidth: px(900) }]}>{collection.summary}</Text> : null}
          {links.length > 0 && <View style={{ flexDirection: 'row', marginTop: space[2] }}><ItemMenuButton actions={links} /></View>}
          <ErrorText>{error}</ErrorText>
        </View>
        {collection ? (
          collection.items.length ? (
            <Grid rowGap={space[10]}>
              {collection.items.map((item, i) => (
                <PosterTile key={item.id} item={item} subtitle={item.year ? String(item.year) : undefined} autoFocus={i === 0} onFeature={feature} />
              ))}
            </Grid>
          ) : (
            <Text style={[type.body, { color: colors.muted }]}>Nothing here yet.</Text>
          )
        ) : (
          !error && (
            <View style={{ flexDirection: 'row', gap: space[6] }}>
              {Array.from({ length: 6 }, (_, n) => (
                <Skeleton key={n} style={{ width: layout.gridTile, aspectRatio: 2 / 3, borderRadius: radius.lg }} />
              ))}
            </View>
          )
        )}
      </View>
    </Page>
  )
}
