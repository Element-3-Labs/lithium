import type { Schemas } from '@lithium/api-client'
import { mergeTitles, plural, type Source, titleRef, unwrap } from '@lithium/core'
import type { Found } from '@lithium/core/src/discover/cache'
import { searchTitles } from '@lithium/core/src/discover/search'
import { searchSections } from '@lithium/core/src/searchSections'
import { useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { DiscoverTile } from '@/components/DiscoverTile'
import { Grid } from '@/components/Grid'
import { LoadMore } from '@/components/LoadMore'
import { Page, PageTitle, SectionTitle } from '@/components/Page'
import { PosterTile } from '@/components/PosterTile'
import { Skeleton } from '@/components/Skeleton'
import { SearchField } from '@/components/ui'
import { useFocusArtwork } from '@/lib/artwork'
import { useProviders } from '@/lib/discover'
import { useAllLibraries } from '@/lib/libraries'
import { useServers } from '@/lib/session'
import { colors, radius, space, type } from '@/theme'

/** Results asked of the server at a time. */
const PAGE = 40

/** Movies and shows from the providers, taking turns (each list in its own order); none when they don't answer. */
async function providerTitles(query: string, maxAge: number | null): Promise<Found[]> {
  const [movies, shows] = await Promise.all((['movie', 'show'] as const).map((kind) => searchTitles(kind, query, maxAge).then((p) => p.items, () => [])))
  return Array.from({ length: Math.max(movies!.length, shows!.length) }, (_, i) => [movies![i], shows![i]]).flat().filter((t): t is Found => !!t)
}

/**
 * Search (web pages/search.tsx in TV mode): the field first (select opens the keyboard, or Siri dictates
 * into it), then "In your libraries" (every server in use, a title's copies merged) with Load more,
 * then "More titles" from the providers.
 */
export default function Search() {
  const { inUse, apiFor } = useServers()
  const params = useLocalSearchParams<{ q?: string }>()
  const { feature, featureTitle } = useFocusArtwork()
  const { maxAge } = useProviders()
  const libraries = useAllLibraries()
  const [query, setQuery] = useState(params.q ?? '')
  const [searched, setSearched] = useState(query.trim())
  const [sources, setSources] = useState<Source[] | null>(null)
  /** Servers that didn't answer the last search (their names). */
  const [failed, setFailed] = useState<string[]>([])
  const [found, setFound] = useState<Found[] | null>(null)
  /** Per server with more results: how many it gave so far. */
  const [next, setNext] = useState<Record<string, number>>({})
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const run = useRef(0)
  const results = sources && mergeTitles(sources)
  const isStream = (s: Source) => libraries.find((l) => l.server === s.server && l.id === s.item.library_id)?.source === 'indexers'
  const sections = results && searchSections(results, isStream, found ?? [])
  /** A server's results for `q` from `offset`, or null when it didn't answer. */
  const pageOf = (server: string, q: string, offset: number) =>
    unwrap(apiFor(server).GET('/api/v1/search', { params: { query: { q, limit: PAGE, offset } } })).then(
      (items: Schemas['Item'][]) => items.map((item): Source => ({ server, item })),
      () => null,
    )

  useEffect(() => {
    const timer = setTimeout(() => setSearched(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    const current = ++run.current
    setNext({})
    setMoreFailed(false)
    setFound(null)
    setSources(null)
    setFailed([])
    if (!searched) return
    void providerTitles(searched, maxAge).then((titles) => current === run.current && setFound(titles))
    // Every server in parallel; one that fails is left out and named.
    void Promise.all(inUse.map((server) => pageOf(server.key, searched, 0))).then((lists) => {
      if (current !== run.current) return
      setFailed(inUse.filter((_, i) => !lists[i]).map((s) => s.name || 'A server'))
      setSources(lists.flatMap((list) => list ?? []))
      setNext(Object.fromEntries(inUse.flatMap((s, i) => (lists[i]?.length === PAGE ? [[s.key, PAGE]] : []))))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new search for each query or servers
  }, [searched, inUse.map((s) => s.key).join(' ')])

  /** The next page of every server that has more; on a failure, the same pages again next time. */
  async function more() {
    const current = run.current
    setLoadingMore(true)
    setMoreFailed(false)
    const asked = Object.entries(next)
    const lists = await Promise.all(asked.map(([server, offset]) => pageOf(server, searched, offset)))
    setLoadingMore(false)
    if (current !== run.current) return
    if (lists.some((list) => !list)) return setMoreFailed(true)
    setSources((now) => [...(now ?? []), ...lists.flatMap((l) => l ?? [])])
    setNext(Object.fromEntries(asked.flatMap(([server, offset], i) => (lists[i]!.length === PAGE ? [[server, offset + PAGE]] : []))))
  }
  const allFailed = sources !== null && failed.length > 0 && failed.length === inUse.length

  const muted = [type.body, { color: colors.muted }]
  return (
    <Page>
      <View style={{ gap: space[10] }}>
        <View style={{ gap: space[6] }}>
          <PageTitle>Search</PageTitle>
          <SearchField autoFocus value={query} onChangeText={setQuery} onSubmitEditing={() => setSearched(query.trim())} label="Search every library" placeholder="Movies, shows, artists…" />
        </View>
        {allFailed ? (
          <Text accessibilityRole="alert" style={[type.body, { color: colors.danger }]}>
            Search didn’t work: {inUse.length > 1 ? 'no server answered' : 'the server didn’t answer'}. Try again in a moment.
          </Text>
        ) : (
          <>
            {failed.length > 0 && <Text style={[type.bodySm, { color: colors.muted }]}>Not searched: {failed.join(', ')} didn’t answer.</Text>}
            {searched && !results ? (
              <View accessibilityState={{ busy: true }}>
                <Grid rowGap={space[10]}>{Array.from({ length: 12 }, (_, n) => <Skeleton key={n} style={{ aspectRatio: 2 / 3, borderRadius: radius.lg }} />)}</Grid>
              </View>
            ) : null}
            {sections && sections.own.length > 0 && (
              <View style={{ gap: space[5] }}>
                <SectionTitle>In your libraries</SectionTitle>
                <Grid rowGap={space[10]}>
                  {sections.own.map((group) => {
                    // The person's own copy stands for the title; a stream is one more source.
                    const { server, item } = group.find((s) => !isStream(s)) ?? group[0]!
                    const caption = [item.year, group.length > 1 ? plural(group.length, 'source') : null].filter(Boolean).join(' · ')
                    return <PosterTile key={`${server}:${titleRef(item, server)}`} item={item} server={server} subtitle={caption || undefined} onFeature={feature} />
                  })}
                </Grid>
                <LoadMore more={Object.keys(next).length > 0} loading={loadingMore} failed={moreFailed} onMore={() => void more()} />
              </View>
            )}
            {sections && sections.more.length > 0 && (
              <View style={{ gap: space[5] }}>
                <SectionTitle>More titles</SectionTitle>
                <Grid rowGap={space[10]}>
                  {sections.more.map((tile) =>
                    'title' in tile ? (
                      <DiscoverTile key={tile.title.ref} title={tile.title} status={{ here: false, stream: tile.stream }} onFeature={featureTitle} />
                    ) : (
                      <PosterTile key={`${tile.group[0]!.server}:${titleRef(tile.group[0]!.item, tile.group[0]!.server)}`} item={tile.group[0]!.item} server={tile.group[0]!.server} onFeature={feature} />
                    ),
                  )}
                </Grid>
              </View>
            )}
            {sections && found === null && !sections.own.length && !sections.more.length && <Text style={muted}>Looking further…</Text>}
            {sections && found !== null && !sections.own.length && !sections.more.length && <Text style={muted}>Nothing matches “{searched}”.</Text>}
            {!searched && <Text style={muted}>Search {inUse.length > 1 ? 'all your servers' : 'your server'}, then titles you could add or stream.</Text>}
          </>
        )}
      </View>
    </Page>
  )
}
