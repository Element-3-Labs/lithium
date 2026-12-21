import type { Found } from '@lithium/core/src/discover/cache'
import { type DiscoverKind, rowPage } from '@lithium/core/src/discover/rows'
import { minRating as storedMinRating } from '@/lib/minRating'
import { useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { TileGrid, Tiles } from '@/components/DiscoverTile'
import { LoadMore } from '@/components/LoadMore'
import { Page, PageTitle } from '@/components/Page'
import { ThemedView, useFocusArtwork } from '@/lib/artwork'
import { seedsFrom, useProviders, useTileStatus } from '@/lib/discover'
import { useLanding } from '@/lib/landing'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

const KINDS: DiscoverKind[] = ['movie', 'show', 'music']

/** All of a Discover row (web pages/discover/[row].tsx): its titles in a grid, with more pages when the provider has them. */
export default function DiscoverRowPage() {
  const params = useLocalSearchParams<{ row: string; kind?: string; genre?: string }>()
  const row = params.row ?? ''
  const kind = KINDS.find((k) => k === params.kind) ?? 'movie'
  const genre = kind !== 'music' && params.genre ? Number(params.genre) : undefined
  const { api } = useSession()
  const { maxAge } = useProviders()
  const minRating = storedMinRating.use()
  const [title, setTitle] = useState('')
  const [titles, setTitles] = useState<Found[] | null | undefined>(undefined)
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [forYou, setForYou] = useState(false)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  // Asks for the same page again after a failure.
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    setLoading(true)
    setFailed(false)
    void (async () => {
      const seeds = await seedsFrom(api)
      const found = await rowPage(kind, row, page, { genre, maxAge, seeds, minRating }).catch(() => null)
      if (!live) return
      setLoading(false)
      if (!found) return page === 1 ? setTitles(null) : setFailed(true)
      setTitle(found.title)
      setMore(found.more)
      setForYou(found.forYou)
      // Pages can repeat a title; keep its first place.
      setTitles((current) => {
        const before = page === 1 ? [] : (current ?? [])
        return [...before, ...found.items.filter((t) => !before.some((b) => b.ref === t.ref))]
      })
    })()
    return () => {
      live = false
    }
  }, [api, kind, row, genre, maxAge, minRating, page, attempt])

  const { status, missing, checked } = useTileStatus(titles ?? [])
  const { featureTitle } = useFocusArtwork()
  const { landing, arrive } = useLanding()
  const onFeature = useCallback((t: Found, on: boolean) => (on && arrive(), featureTitle(t, on)), [arrive, featureTitle])
  // "For you" leaves out what's here, as on Discover, and waits for the server's answer.
  const shown = forYou ? titles?.filter(missing) : titles
  const waiting = shown === undefined || (forYou && !checked && !shown?.length)

  if (titles === null)
    return (
      <Page>
        <ThemedView style={{ gap: space[2], borderRadius: radius.xl, padding: space[10] }}>
          <Text accessibilityRole="header" style={[type.titleSm, { fontSize: px(20), color: colors.foreground }]}>
            This list isn’t available
          </Text>
          <Text style={[type.body, { color: colors.muted }]}>Its provider can’t be reached right now, or the list no longer exists.</Text>
        </ThemedView>
      </Page>
    )
  return (
    <Page>
      <View style={{ gap: space[8] }}>
        <PageTitle>{title || ' '}</PageTitle>
        <View accessibilityState={{ busy: loading }} style={{ gap: space[8] }}>
          {waiting ? <Tiles /> : <TileGrid titles={shown ?? []} status={status} onFeature={onFeature} landing={landing} />}
          {!waiting && <LoadMore more={more} loading={loading} failed={failed} onMore={() => (failed ? setAttempt((a) => a + 1) : setPage((p) => p + 1))} />}
        </View>
      </View>
    </Page>
  )
}
