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
import { useLibraries } from '@/lib/libraries'
import { useSession } from '@/lib/session'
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
 * into it), then "In your libraries" with Load more, then "More titles" from the providers.
 * shortcut: the TV knows one server, so "Not searched: … didn't answer" is the whole-search error.
 */
export default function Search() {
  const { api, key } = useSession()
  const params = useLocalSearchParams<{ q?: string }>()
  const { feature, featureTitle } = useFocusArtwork()
  const { maxAge } = useProviders()
  const libraries = useLibraries()
  const [query, setQuery] = useState(params.q ?? '')
  const [searched, setSearched] = useState(query.trim())
  const [sources, setSources] = useState<Source[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [found, setFound] = useState<Found[] | null>(null)
  /** How many results the server gave so far, while it has more. */
  const [next, setNext] = useState<number | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const run = useRef(0)
  const results = sources && mergeTitles(sources)
  const isStream = (s: Source) => libraries.find((l) => l.id === s.item.library_id)?.source === 'indexers'
  const sections = results && searchSections(results, isStream, found ?? [])
  const pageOf = (q: string, offset: number) => unwrap(api.GET('/api/v1/search', { params: { query: { q, limit: PAGE, offset } } })).then((items: Schemas['Item'][]) => items.map((item): Source => ({ server: key, item })))

  useEffect(() => {
    const timer = setTimeout(() => setSearched(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    const current = ++run.current
    setNext(null)
    setMoreFailed(false)
    setFound(null)
    setSources(null)
    setFailed(false)
    if (!searched) return
    void providerTitles(searched, maxAge).then((titles) => current === run.current && setFound(titles))
    void pageOf(searched, 0).then(
      (list) => {
        if (current !== run.current) return
        setSources(list)
        setNext(list.length === PAGE ? PAGE : null)
      },
      () => current === run.current && (setFailed(true), setSources([])),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new search for each query
  }, [searched, api])

  /** The next page; on a failure, the same page again next time. */
  async function more() {
    if (next === null) return
    const current = run.current
    setLoadingMore(true)
    setMoreFailed(false)
    try {
      const list = await pageOf(searched, next)
      if (current !== run.current) return
      setSources((now) => [...(now ?? []), ...list])
      setNext(list.length === PAGE ? next + PAGE : null)
    } catch {
      if (current === run.current) setMoreFailed(true)
    } finally {
      setLoadingMore(false)
    }
  }

  const muted = [type.body, { color: colors.muted }]
  return (
    <Page>
      <View style={{ gap: space[10] }}>
        <View style={{ gap: space[6] }}>
          <PageTitle>Search</PageTitle>
          <SearchField autoFocus value={query} onChangeText={setQuery} onSubmitEditing={() => setSearched(query.trim())} label="Search every library" placeholder="Movies, shows, artists…" />
        </View>
        {failed ? (
          <Text accessibilityRole="alert" style={[type.body, { color: colors.danger }]}>
            Search didn’t work: the server didn’t answer. Try again in a moment.
          </Text>
        ) : (
          <>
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
                    const { item } = group.find((s) => !isStream(s)) ?? group[0]!
                    const caption = [item.year, group.length > 1 ? plural(group.length, 'source') : null].filter(Boolean).join(' · ')
                    return <PosterTile key={titleRef(item, key)} item={item} subtitle={caption || undefined} onFeature={feature} />
                  })}
                </Grid>
                <LoadMore more={next !== null} loading={loadingMore} failed={moreFailed} onMore={() => void more()} />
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
                      <PosterTile key={titleRef(tile.group[0]!.item, key)} item={tile.group[0]!.item} onFeature={feature} />
                    ),
                  )}
                </Grid>
              </View>
            )}
            {sections && found === null && !sections.own.length && !sections.more.length && <Text style={muted}>Looking further…</Text>}
            {sections && found !== null && !sections.own.length && !sections.more.length && <Text style={muted}>Nothing matches “{searched}”.</Text>}
            {!searched && <Text style={muted}>Search your server, then titles you could add or stream.</Text>}
          </>
        )}
      </View>
    </Page>
  )
}
