import type { Schemas } from '@lithium/api-client'
import { isCurrent, mergeTitles, plural, type Source, titleRef, toEntries, unwrap } from '@lithium/core'
import type { Found } from '@lithium/core/src/discover/cache'
import { providerTitles } from '@lithium/core/src/discover/search'
import { onPlatform, type Platform, regionPlatforms } from '@lithium/core/src/discover/watch'
import { DECADES, filterParams, foundInYears, offeredKinds, PLATFORM_KINDS, parseFilters, providerKinds, SEARCH_KINDS, type SearchFilters, type SearchSection, searchQueries, tmdbOf, yearRange } from '@lithium/core/src/searchFilters'
import { searchSections } from '@lithium/core/src/searchSections'
import { router, useLocalSearchParams } from 'expo-router'
import { Disc3, MicVocal, Play } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { Image, Text, View } from 'react-native'
import { DiscoverTile } from '@/components/DiscoverTile'
import { Focusable } from '@/components/Focusable'
import { Grid } from '@/components/Grid'
import { type MenuAction, openMenu, openTitle } from '@/components/ItemMenu'
import { LoadMore } from '@/components/LoadMore'
import { Page, PageTitle, SectionTitle } from '@/components/Page'
import { PosterTile } from '@/components/PosterTile'
import { Skeleton } from '@/components/Skeleton'
import { TrackList } from '@/components/title/TrackList'
import { Button, SearchField } from '@/components/ui'
import { useFocusArtwork, useTheme } from '@/lib/artwork'
import { useProviders } from '@/lib/discover'
import { useAllLibraries } from '@/lib/libraries'
import { playNow, queue } from '@/lib/queue'
import { useServers } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

/** Results asked of the server at a time. */
const PAGE = 40

/** One choice among pills (a remote moves along them; select picks one): the web's pills and selects. */
function Pills<T extends string | number>({ label, options, value, onChange }: { label: string; options: { value: T; label: string; logo?: string | null }[]; value: T; onChange: (value: T) => void }) {
  const theme = useTheme()
  return (
    <View accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[1] }}>
      <Text style={[type.bodySm, { color: colors.muted, width: px(160) }]}>{label}</Text>
      {options.map((option) => {
        const on = option.value === value
        return (
          <Focusable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: on }}
            radius={radius.full}
            onPress={() => onChange(option.value)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[3], paddingVertical: space[1], backgroundColor: on ? theme.surfaceRaised : undefined }}
          >
            {({ focused }) => (
              <>
                {option.logo ? <Image source={{ uri: option.logo }} style={{ width: px(24), height: px(24), borderRadius: radius.sm }} /> : null}
                <Text style={[type.bodySm, { color: on || focused ? colors.foreground : colors.muted, fontWeight: on ? '500' : '400' }]}>{option.label}</Text>
              </>
            )}
          </Focusable>
        )
      })}
    </View>
  )
}

/** Songs found: each plays; its menu goes to its album or artist. */
function Songs({ sources }: { sources: Source[] }) {
  const playing = queue.use()
  const entries = sources.map(
    ({ server, item }) => toEntries(server, [item], { album: item.album_title ?? undefined, albumId: item.parent_id ?? undefined, artist: item.artist_name ?? undefined, artistId: item.artist_id ?? undefined })[0]!,
  )
  const go = (server: string, to: number | null | undefined, label: string, icon: MenuAction['icon'], group = false): MenuAction[] =>
    to == null ? [] : [{ label, icon, onSelect: () => openTitle(`s-${server}-${to}`), group }]
  const at = entries.findIndex((e) => isCurrent(playing, e))
  return (
    <TrackList
      rows={entries.map((e, i) => ({ key: e.key, number: i + 1, title: e.item.title, length: e.item.length, line: [e.artist, e.album].filter(Boolean).join(' · ') }))}
      current={at < 0 ? null : at}
      sounding={!playing?.paused}
      onActivate={(index) => playNow(entries, index)}
      onMenu={(index, view) => {
        const e = entries[index]!
        openMenu([{ label: 'Play from here', icon: Play, onSelect: () => playNow(entries, index) }, ...go(e.server, e.albumId, 'Go to album', Disc3, true), ...go(e.server, e.artistId, 'Go to artist', MicVocal)], view)
      }}
    />
  )
}

/**
 * Search (web pages/search.tsx in TV mode): the field first (select opens the keyboard, or Siri dictates
 * into it), then the filters as pill rows (kind, decade, streaming service), then "In your libraries"
 * (every server in use, a title's copies merged) with Load more, "More titles" from the providers, and
 * Albums and Songs (Music: Artists, Albums and Songs). The filters stay in the route's params.
 */
export default function Search() {
  const { inUse, apiFor } = useServers()
  const params = useLocalSearchParams<{ q?: string; kind?: string; year?: string; platform?: string }>()
  const filters = parseFilters(new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : []))))
  const { feature, featureTitle } = useFocusArtwork()
  const { maxAge } = useProviders()
  const libraries = useAllLibraries()
  const [query, setQuery] = useState(params.q ?? '')
  const [searched, setSearched] = useState(query.trim())
  const asked = searchQueries(filters.kind)
  const titlesSection = asked[0]!
  /** Each section's results; null while they load. */
  const [lists, setLists] = useState<Record<string, Source[]> | null>(null)
  /** Servers that didn't answer the last search (their names). */
  const [failed, setFailed] = useState<string[]>([])
  const [found, setFound] = useState<Found[] | null>(null)
  /** The providers that didn't answer the last search (MusicBrainz sheds load when it's busy). */
  const [unanswered, setUnanswered] = useState<string[]>([])
  /** Per section, the servers with more results: how many each gave so far. */
  const [next, setNext] = useState<Record<string, Record<string, number>>>({})
  const [loadingMore, setLoadingMore] = useState<string | null>(null)
  const [moreFailed, setMoreFailed] = useState<string | null>(null)
  const [platforms, setPlatforms] = useState<Platform[]>([])
  /** With a platform: the titles on it (own titles by their ref, the providers' by theirs); null while checking. */
  const [onIt, setOnIt] = useState<Set<string> | null>(null)
  const run = useRef(0)
  const kinds = offeredKinds([...new Set(libraries.map((l) => String(l.kind)))], filters.platform)
  /** The route keeps the search and its filters: Back returns to them. */
  const keep = (q: string, f: SearchFilters) => {
    const kept = filterParams(q, f)
    router.setParams({ q: kept.q, kind: kept.kind, year: kept.year, platform: kept.platform })
  }
  const choose = (change: Partial<SearchFilters>) => keep(searched, { ...filters, ...change })

  const titleSources = lists?.[titlesSection.key] ?? null
  const groupKey = (group: Source[]) => titleRef(group[0]!.item, group[0]!.server)
  const merged = titleSources && mergeTitles(titleSources)
  const checking = !!filters.platform && !onIt
  const groups = merged && (onIt ? merged.filter((g) => onIt.has(groupKey(g))) : merged)
  const foundShown = found && foundInYears(found, filters.year).filter((f) => !onIt || onIt.has(f.ref))
  const isStream = (s: Source) => libraries.find((l) => l.server === s.server && l.id === s.item.library_id)?.source === 'indexers'
  const sections = groups && !checking ? searchSections(groups, isStream, foundShown ?? []) : null
  /** A server's results for a section from `offset`, or null when it didn't answer. */
  const pageOf = (server: string, q: string, section: SearchSection, offset: number) =>
    unwrap(apiFor(server).GET('/api/v1/search', { params: { query: { q, limit: section.rows ?? PAGE, offset, ...(section.kind && { kind: section.kind }), ...yearRange(filters.year) } } })).then(
      (items: Schemas['Item'][]) => items.map((item): Source => ({ server, item })),
      () => null,
    )

  /** The providers' titles for the search `current` (see `run`). */
  function lookFurther(current: number) {
    setFound(null)
    setUnanswered([])
    void providerTitles(providerKinds(filters.kind), searched, maxAge).then(({ titles, unanswered }) => {
      if (current !== run.current) return
      setFound(titles)
      setUnanswered(unanswered)
    })
  }

  useEffect(() => void regionPlatforms().then(setPlatforms, () => setPlatforms([])), [])

  useEffect(() => {
    const timer = setTimeout(() => setSearched(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if ((params.q ?? '') !== searched) keep(searched, filters)
    const current = ++run.current
    setNext({})
    setMoreFailed(null)
    setLists(null)
    setFailed([])
    if (!searched) return setFound(null)
    lookFurther(current)
    // Every section of every server in parallel; a server that fails is left out and named.
    void Promise.all(asked.map((section) => Promise.all(inUse.map((server) => pageOf(server.key, searched, section, 0))))).then((bySection) => {
      if (current !== run.current) return
      setFailed(inUse.filter((_, i) => !bySection[0]![i]).map((s) => s.name || 'A server'))
      setLists(Object.fromEntries(asked.map((section, n) => [section.key, bySection[n]!.flatMap((list) => list ?? [])])))
      setNext(Object.fromEntries(asked.map((section, n) => [section.key, section.rows ? {} : Object.fromEntries(inUse.flatMap((s, i) => (bySection[n]![i]?.length === PAGE ? [[s.key, PAGE]] : [])))])))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new search for each query, filter or servers
  }, [searched, filters.kind, filters.year, inUse.map((s) => s.key).join(' ')])

  // With a platform, ask where each title streams: the own titles and the providers'.
  useEffect(() => {
    setOnIt(null)
    const platform = filters.platform
    if (!platform || !titleSources || found === null) return
    let live = true
    const tmdbOfGroup = (group: Source[]) => group.map((s) => tmdbOf({ item: s.item })).find(Boolean) ?? null
    void Promise.all([onPlatform(mergeTitles(titleSources), platform, tmdbOfGroup), onPlatform(found, platform, (f) => tmdbOf({ found: f }))]).then(
      ([own, theirs]) => live && setOnIt(new Set([...own.map(groupKey), ...theirs.map((f) => f.ref)])),
    )
    return () => void (live = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.platform, titleSources, found])

  /** The next page of a section from every server that has more; on a failure, the same pages again next time. */
  async function more(section: SearchSection) {
    const current = run.current
    setLoadingMore(section.key)
    setMoreFailed(null)
    const servers = Object.entries(next[section.key] ?? {})
    const pages = await Promise.all(servers.map(([server, offset]) => pageOf(server, searched, section, offset)))
    setLoadingMore(null)
    if (current !== run.current) return
    if (pages.some((page) => !page)) return setMoreFailed(section.key)
    setLists((all) => ({ ...all, [section.key]: [...(all?.[section.key] ?? []), ...pages.flatMap((p) => p ?? [])] }))
    setNext((all) => ({ ...all, [section.key]: Object.fromEntries(servers.flatMap(([server, offset], i) => (pages[i]!.length === PAGE ? [[server, offset + PAGE]] : []))) }))
  }
  const loadMore = (section: SearchSection) => (
    <LoadMore more={Object.keys(next[section.key] ?? {}).length > 0} loading={loadingMore === section.key} failed={moreFailed === section.key} onMore={() => void more(section)} />
  )
  const allFailed = lists !== null && failed.length > 0 && failed.length === inUse.length
  // Albums and songs aren't on streaming services: a platform leaves them out.
  const others = filters.platform ? [] : asked.slice(1).filter((section) => (lists?.[section.key]?.length ?? 0) > 0)
  const nothing = !!sections && !sections.own.length && !sections.more.length && !others.length
  const filtered = filters.kind !== 'all' || !!filters.year || !!filters.platform

  const muted = [type.body, { color: colors.muted }]
  return (
    <Page>
      <View style={{ gap: space[10] }}>
        <View style={{ gap: space[6] }}>
          <PageTitle>Search</PageTitle>
          <SearchField autoFocus value={query} onChangeText={setQuery} onSubmitEditing={() => setSearched(query.trim())} label="Search every library" placeholder="Movies, shows, artists, songs…" />
          <View style={{ gap: space[3] }}>
            {kinds.length > 2 && <Pills label="Kind" options={SEARCH_KINDS.filter((k) => kinds.includes(k.value))} value={filters.kind} onChange={(kind) => choose({ kind })} />}
            <Pills label="Year" options={[{ value: 'any', label: 'Any year' }, ...DECADES]} value={filters.year ?? 'any'} onChange={(year) => choose({ year: year === 'any' ? null : year })} />
            {platforms.length > 0 && (
              <Pills
                label="Streaming on"
                options={[{ value: 0, label: 'Any service' }, ...platforms.map((p) => ({ value: p.id, label: p.name, logo: p.logo }))]}
                value={filters.platform ?? 0}
                onChange={(id) => choose(id ? { platform: id, kind: PLATFORM_KINDS.includes(filters.kind) ? filters.kind : 'all' } : { platform: null })}
              />
            )}
          </View>
        </View>
        {allFailed ? (
          <Text accessibilityRole="alert" style={[type.body, { color: colors.danger }]}>
            Search didn’t work: {inUse.length > 1 ? 'no server answered' : 'the server didn’t answer'}. Try again in a moment.
          </Text>
        ) : (
          <>
            {failed.length > 0 && <Text style={[type.bodySm, { color: colors.muted }]}>Not searched: {failed.join(', ')} didn’t answer.</Text>}
            {searched && (!lists || checking) ? (
              <View accessibilityState={{ busy: true }} style={{ gap: space[5] }}>
                {checking && lists ? <Text style={muted}>Checking where these stream…</Text> : null}
                <Grid rowGap={space[10]}>{Array.from({ length: 12 }, (_, n) => <Skeleton key={n} style={{ aspectRatio: 2 / 3, borderRadius: radius.lg }} />)}</Grid>
              </View>
            ) : null}
            {sections && sections.own.length > 0 && (
              <View style={{ gap: space[5] }}>
                <SectionTitle>{titlesSection.title}</SectionTitle>
                <Grid rowGap={space[10]}>
                  {sections.own.map((group) => {
                    // The person's own copy stands for the title; a stream is one more source.
                    const { server, item } = group.find((s) => !isStream(s)) ?? group[0]!
                    const caption = [item.year, group.length > 1 ? plural(group.length, 'source') : null].filter(Boolean).join(' · ')
                    return <PosterTile key={`${server}:${titleRef(item, server)}`} item={item} server={server} subtitle={caption || undefined} onFeature={feature} />
                  })}
                </Grid>
                {/* shortcut: with a platform, only the first page is checked; checking each further page would allow Load more. */}
                {!filters.platform && loadMore(titlesSection)}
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
            {others.map((section) => (
              <View key={section.key} style={{ gap: space[5] }}>
                <SectionTitle>{section.title}</SectionTitle>
                {section.songs ? (
                  <Songs sources={lists![section.key]!} />
                ) : (
                  <Grid rowGap={space[10]}>
                    {lists![section.key]!.map(({ server, item }) => (
                      <PosterTile key={`${server}:${titleRef(item, server)}`} item={item} server={server} subtitle={item.artist_name ?? undefined} onFeature={feature} />
                    ))}
                  </Grid>
                )}
                {!section.rows && loadMore(section)}
              </View>
            ))}
            {filters.platform && sections ? <Text style={[type.bodySm, { color: colors.muted }]}>Where titles stream: JustWatch, through TMDB.</Text> : null}
            {nothing && found === null && <Text style={muted}>Looking further…</Text>}
            {nothing && found !== null && !unanswered.length && (
              <Text style={muted}>
                Nothing matches “{searched}”{filtered ? ' with these filters' : ''}.
              </Text>
            )}
            {found !== null && unanswered.length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}>
                <Text style={muted}>
                  {nothing ? `Nothing matches “${searched}” on your ${inUse.length > 1 ? 'servers' : 'server'}. ` : ''}
                  {unanswered.join(' and ')} didn’t answer ({unanswered.length > 1 ? 'they’re' : 'it’s'} busy right now), so titles you could add aren’t shown.
                </Text>
                <Button label="Try again" onPress={() => lookFurther(run.current)} />
              </View>
            )}
            {!searched && <Text style={muted}>Search {inUse.length > 1 ? 'all your servers' : 'your server'}, then titles you could add or stream.</Text>}
          </>
        )}
      </View>
    </Page>
  )
}
