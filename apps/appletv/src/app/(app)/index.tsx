import type { Schemas } from '@lithium/api-client'
import { arrange, DEFAULT_SIDEBAR, episodeCode, homeStats, isoDay, libraryEntry, mergeAvailable, mergeNext, mergeRecent, mergeRediscover, mergeTop, PER_ROW, plural, ROW_KINDS, type ServerHome, titleRef, unwrap } from '@lithium/core'
import { type Href, router, useFocusEffect } from 'expo-router'
import { Play, SlidersHorizontal } from 'lucide-react-native'
import { type ComponentProps, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import type { Found } from '@lithium/core/src/discover/cache'
import { filterReleases, type Release, releaseIsMine, weekday, weekReleases } from '@lithium/core/src/discover/calendar'
import { locale } from '@lithium/core/src/discover/tmdb'
import { DiscoverTile } from '@/components/DiscoverTile'
import { HomeSettings } from '@/components/HomeSettings'
import { KindToggles } from '@/components/KindToggles'
import { LoadMore } from '@/components/LoadMore'
import { Page } from '@/components/Page'
import { openTitle } from '@/components/ItemMenu'
import { PosterTile } from '@/components/PosterTile'
import { Row } from '@/components/Row'
import { ServerDownNotice } from '@/components/ServerDown'
import { Skeleton } from '@/components/Skeleton'
import { Button, ErrorText, TextButton } from '@/components/ui'
import { ViewerBadges } from '@/components/ViewerBadges'
import { useFocusArtwork } from '@/lib/artwork'
import { artistsOn } from '@/lib/calendar'
import { useProviders, useTileStatus } from '@/lib/discover'
import { useHomeSections } from '@/lib/homeSections'
import { playPlaylist } from '@/lib/playlists'
import { saving } from '@/lib/saving'
import { useSession } from '@/lib/session'
import { colors, layout, px, radius, space, type } from '@/theme'

type Item = Schemas['Item']
type Library = Schemas['Library']
const SECTIONS = ['available', 'top', 'listened', 'recent', 'next', 'rediscover'] as const
type Section = (typeof SECTIONS)[number]
type Expandable = Section | 'continue'
/** Titles per row asked of the server: the largest "Titles per row" choice, so changing it needs no reload. */
const ROW = Math.max(...PER_ROW)
/** Titles a Home section loads per page once expanded with "Show all". */
const FULL = 40
/** The furthest page offset the server serves (`/home`'s `offset`). */
const MAX_OFFSET = 900

const skeletons = () => [1, 2, 3, 4, 5, 6].map((n) => <Skeleton key={n} style={{ width: layout.rowTile, aspectRatio: 2 / 3, borderRadius: radius.lg }} />)
/** A row's one line when nothing is left (`py-16 text-sm whitespace-nowrap`). */
const none = (text: string) => [
  <Text key="none" numberOfLines={1} style={[type.bodySm, { width: px(320), paddingVertical: px(64), color: colors.muted }]}>
    {text}
  </Text>,
]

/**
 * Home (web pages/index.tsx in TV mode), its rows in the web's order: the stats and Home settings, a
 * notice while the server doesn't answer, Now available, Continue watching, New episodes for you, Coming
 * this week, Top watched, Top listened, Recently added, the playlists on Home, a row per library (the sidebar's order),
 * Rediscover. "Show all" turns a row into a grid that pages by 40. The focused tile tints the page.
 * No setup checklist: that is server administration.
 */
export default function Home() {
  const { api, signOut, serverName } = useSession()
  const { feature, featureTitle } = useFocusArtwork()
  // The week's releases come from the providers, in the person's language.
  useProviders()
  const sections = useHomeSections()
  const [key, setKey] = useState('')
  const [libraries, setLibraries] = useState<Library[] | null>(null)
  const [shown, setShown] = useState<Library[]>([])
  const [continuing, setContinuing] = useState<Item[]>([])
  const [home, setHome] = useState<Schemas['Home'] | null>(null)
  /** What `home` was loaded for: until it matches, narrowed rows show skeletons, not "nothing". */
  const [homeFor, setHomeFor] = useState('')
  const [shelves, setShelves] = useState<Record<number, Item[]>>({})
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [down, setDown] = useState(false)
  const [error, setError] = useState('')
  /** "Now available" titles dismissed or opened here (their request ids). */
  const [seen, setSeen] = useState<Set<number>>(new Set())
  const [expanded, setExpanded] = useState<Set<Expandable>>(new Set())
  /** Expanded sections' longer lists, the offset of their next page (`null`: no more), loading and failure. */
  const [full, setFull] = useState<Partial<Record<Section, Schemas['Home']>>>({})
  const [fullNext, setFullNext] = useState<Partial<Record<Section, number | null>>>({})
  const [loadingFull, setLoadingFull] = useState<Partial<Record<Section, boolean>>>({})
  const [fullFailed, setFullFailed] = useState<Partial<Record<Section, boolean>>>({})
  /** The next 7 days of the Calendar, before keeping what's here; the artists in the music libraries (albums are "here" by artist). */
  const [coming, setComing] = useState<Release[] | null>(null)
  const comingStatus = useTileStatus((coming ?? []).map((r) => r.title))
  const [comingArtists, setComingArtists] = useState<Set<string>>(new Set())
  /** Keys land on content once: after a tile has had the focus, rows loading later don't take it. */
  const [arrived, setArrived] = useState(false)

  const enabled = SECTIONS.filter((s) => sections[s]).join(',')
  const kindsQuery = { top_kinds: sections.topKinds.join(','), recent_kinds: sections.recentKinds.join(',') }
  const homeKey = `${enabled}|${kindsQuery.top_kinds}|${kindsQuery.recent_kinds}`

  const loadHome = useCallback(async () => {
    // The playlists on Home come in the same answer (the web asks for them on their own).
    const page = await unwrap(api.GET('/api/v1/home', { params: { query: { sections: [enabled, 'playlists'].filter(Boolean).join(','), limit: ROW, ...kindsQuery } } })).catch(() => null)
    setHome(page)
    setHomeFor(homeKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `homeKey` stands for the query
  }, [api, homeKey])

  const load = useCallback(async () => {
    setError('')
    try {
      await saving.current
      const [health, libs, prefs, cont] = await Promise.all([
        unwrap(api.GET('/api/v1/health')),
        unwrap(api.GET('/api/v1/libraries')),
        unwrap(api.GET('/api/v1/me/sidebar')).catch(() => DEFAULT_SIDEBAR),
        unwrap(api.GET('/api/v1/me/continue')),
      ])
      setDown(false)
      setKey(health.public_key)
      setLibraries(libs)
      setContinuing(cont)
      // Library shelves follow the sidebar: its order, without the libraries it hides.
      setShown(arrange(libs.map((library) => ({ id: libraryEntry(health.public_key, library.id), library })), { ...DEFAULT_SIDEBAR, ...prefs }).shown.map((s) => s.library))
      void loadHome()
      const pages = await Promise.all(
        libs.map((library) =>
          unwrap(api.GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit: ROW, sort: 'added' } } })).then(
            (page) => [library.id, page.items] as const,
            () => [library.id, []] as const,
          ),
        ),
      )
      setShelves(Object.fromEntries(pages))
    } catch (e) {
      const status = (e as { status?: number }).status
      if (status === 401) await signOut()
      // No answer at all: the server is down (an error status is an answer).
      else if (status === undefined) setDown(true)
      else setError((e as Error).message)
    }
  }, [api, signOut, loadHome])

  // Each time Home shows again: what was just watched joins Continue watching.
  const latest = useRef(load)
  latest.current = load
  useFocusEffect(
    useCallback(() => {
      void latest.current()
    }, []),
  )
  // Rows or kinds changed in Home settings.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) return void (first.current = false)
    void loadHome()
  }, [loadHome])

  useEffect(() => {
    if (!sections.coming) return setComing([])
    let live = true
    void weekReleases(isoDay(new Date()), 'both', locale().region).then((week) => live && setComing(week.releases))
    return () => {
      live = false
    }
  }, [sections.coming])
  useEffect(() => {
    if (!sections.coming || !libraries?.length || !key) return
    let live = true
    void artistsOn(api, key, libraries).then((ids) => live && setComingArtists(ids))
    return () => {
      live = false
    }
  }, [sections.coming, libraries, api, key])

  function toggle(row: Expandable) {
    const opening = !expanded.has(row)
    setExpanded((current) => {
      const next = new Set(current)
      if (opening) next.add(row)
      else next.delete(row)
      return next
    })
    if (opening && row !== 'continue' && !full[row]) void loadFull(row, 0)
  }
  /** Page `offset` of an expanded section; a first page that fails leaves the row's short list. */
  async function loadFull(row: Section, offset: number) {
    setLoadingFull((current) => ({ ...current, [row]: true }))
    setFullFailed((current) => ({ ...current, [row]: false }))
    const page = await unwrap(api.GET('/api/v1/home', { params: { query: { sections: row, limit: FULL, offset, ...kindsQuery } } })).catch(() => null)
    setLoadingFull((current) => ({ ...current, [row]: false }))
    if (!page) {
      if (offset) setFullFailed((current) => ({ ...current, [row]: true }))
      return
    }
    setFull((current) => {
      const had = current[row]
      return { ...current, [row]: offset && had ? { ...had, [row]: [...(had[row] ?? []), ...(page[row] ?? [])] } : page }
    })
    setFullNext((current) => ({ ...current, [row]: page[row]?.length === FULL && offset + FULL <= MAX_OFFSET ? offset + FULL : null }))
  }
  // Other kinds: an expanded row's pages are reloaded, a closed row's dropped.
  function refreshFull(row: 'top' | 'recent') {
    setFull((current) => ({ ...current, [row]: undefined }))
    if (expanded.has(row)) void loadFull(row, 0)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the kinds change
  useEffect(() => refreshFull('top'), [kindsQuery.top_kinds])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the kinds change
  useEffect(() => refreshFull('recent'), [kindsQuery.recent_kinds])

  const homes: ServerHome[] = home ? [{ server: key, home }] : []
  /** A section's lists and length: the longer ones once "Show all" loaded them. */
  const source = (row: Section): [ServerHome[], number] => {
    const loaded = full[row]
    return expanded.has(row) && loaded ? [[{ server: key, home: loaded }], Infinity] : [homes, sections.perRow]
  }
  /** What follows an expanded section: its next page as the remote reaches it. */
  const fullEnd = (row: Section) =>
    expanded.has(row) && full[row] ? <LoadMore more={fullNext[row] != null} loading={!!loadingFull[row]} failed={!!fullFailed[row]} onMore={() => void loadFull(row, fullNext[row] ?? 0)} /> : undefined
  /** "Show all" / "Show less", when the row may hold more than it shows. */
  const more = (row: Expandable, count: number) =>
    expanded.has(row) || count >= sections.perRow ? <TextButton label={expanded.has(row) ? 'Show less' : 'Show all'} expanded={expanded.has(row)} onPress={() => toggle(row)} /> : undefined
  /** A narrowed row's tiles: skeletons while loading, a line when none is left. */
  const narrowed = (tiles: ReactNode[]) => (tiles.length ? tiles : homeFor !== homeKey ? skeletons() : none('Nothing of these.'))

  const next = sections.next ? mergeNext(...source('next')) : []
  const top = sections.top ? mergeTop(...source('top')) : []
  const listened = sections.listened ? mergeTop(...source('listened'), 'listened') : []
  const recent = sections.recent ? mergeRecent(...source('recent')) : []
  const rediscover = sections.rediscover ? mergeRediscover(...source('rediscover')) : []
  const available = sections.available ? mergeAvailable(...source('available')).filter((a) => !seen.has(a.request_id)) : []
  const comingHere = filterReleases(coming ?? [], { here: (r) => releaseIsMine(r, (t) => comingStatus.status(t).here, comingArtists), mine: true, genre: '', network: '' })
  // Until the week and what's here are known, skeletons: "nothing" would be wrong.
  const comingLoading = sections.coming && (coming === null || !comingStatus.checked)
  const comingShown = comingHere.filter((r) => sections.comingKinds.includes(r.title.kind === 'album' ? 'music' : (r.title.kind as 'movie' | 'show')))
  const continued = expanded.has('continue') ? continuing : continuing.slice(0, sections.perRow)

  /** Hides arrived titles from "Now available" for good. */
  function markSeen(ids: number[]) {
    setSeen((current) => new Set([...current, ...ids]))
    for (const id of ids) void api.POST('/api/v1/requests/{id}/seen', { params: { path: { id } } }).catch(() => {})
  }
  const open = (item: Item) => openTitle(titleRef(item, key))
  /** The tile focus was put on (the first row's first), until the person moves. */
  const preferred = useRef<object | null>(null)
  const onFeature = useCallback(
    (item: Item, on: boolean) => {
      if (on && item !== preferred.current) setArrived(true)
      feature(item, on)
    },
    [feature],
  )
  const onFeatureTitle = useCallback(
    (title: Found, on: boolean) => {
      if (on && title !== preferred.current) setArrived(true)
      featureTitle(title, on)
    },
    [featureTitle],
  )
  // Keys land on content: the first tile of the first row (web lib/focusFirstMedia.ts). Rows load at
  // different times: while the person hasn't moved, focus moves up to a row that shows above the one it's on.
  let given = arrived
  const landing = (item: object) => {
    if (given) return false
    given = true
    preferred.current = item
    return true
  }
  const tile = (item: Item, i: number, extra: Partial<ComponentProps<typeof PosterTile>> = {}) => (
    <PosterTile key={titleRef(item, key)} item={item} onFeature={onFeature} autoFocus={i === 0 && landing(item)} {...extra} />
  )

  return (
    <Page back={false}>
      <View style={{ gap: space[12] }}>
        <View style={{ marginBottom: -space[6], flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space[6], rowGap: space[2] }}>
          <Text style={[type.bodySm, { color: colors.muted }]}>
            {homeStats(libraries ?? []).map((stat, i) => {
              const [count, ...words] = stat.split(' ')
              return (
                <Text key={stat}>
                  {i > 0 && ' · '}
                  <Text style={{ fontWeight: '600', color: colors.foreground }}>{count}</Text> {words.join(' ')}
                </Text>
              )
            })}
          </Text>
          <Button label="Home settings" icon={<SlidersHorizontal size={px(16)} color={colors.foreground} />} onPress={() => setSettingsOpen(true)} />
        </View>
        {down && <ServerDownNotice name={serverName} onRetry={load} />}
        <ErrorText>{error}</ErrorText>

        {available.length > 0 && (
          <Row
            title="Now available"
            expanded={expanded.has('available')}
            end={fullEnd('available')}
            more={
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space[5] }}>
                {more('available', available.length)}
                <TextButton label="Dismiss" onPress={() => markSeen(available.map((a) => a.request_id))} />
              </View>
            }
            // Opening a title counts as having seen it arrive.
            tiles={available.map((row, i) => tile(row.item, i, { subtitle: 'You asked for it', onPress: () => (markSeen([row.request_id]), open(row.item)) }))}
          />
        )}

        {continued.length > 0 && (
          <Row title="Continue watching" expanded={expanded.has('continue')} more={continuing.length > sections.perRow ? more('continue', continuing.length) : undefined} tiles={continued.map((item, i) => tile(item, i))} />
        )}

        {next.length > 0 && (
          <Row
            title="New episodes for you"
            expanded={expanded.has('next')}
            end={fullEnd('next')}
            more={more('next', next.length)}
            tiles={next.map(({ item, episode, season }, i) => tile(item, i, { subtitle: `${episodeCode(season, episode.index_number)} · ${episode.title}`, onPress: () => open(episode) }))}
          />
        )}

        {(comingLoading || comingHere.length > 0) && (
          <Row
            title="Coming this week"
            more={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[5] }}>
                <KindToggles setting="comingKinds" />
                <TextButton label="Show all" onPress={() => router.push('/calendar')} />
              </View>
            }
            tiles={
              comingLoading
                ? skeletons()
                : comingShown.length === 0
                  ? none('Nothing of these this week.')
                  : comingShown.slice(0, sections.perRow).map((r, i) => {
                      const title = { ...r.title, subtitle: [weekday(r.date), r.title.subtitle].filter(Boolean).join(' · ') }
                      return <DiscoverTile key={`${r.date}:${r.title.ref}`} title={title} status={comingStatus.status(r.title)} onFeature={onFeatureTitle} autoFocus={i === 0 && landing(title)} />
                    })
            }
          />
        )}

        {(top.length > 0 || sections.topKinds.length < ROW_KINDS.topKinds.length) && (
          <Row
            title="Top watched"
            expanded={expanded.has('top')}
            end={fullEnd('top')}
            more={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[5] }}>
                <KindToggles setting="topKinds" />
                {more('top', top.length)}
              </View>
            }
            tiles={narrowed(top.map(({ item, badges, viewers }, i) => tile(item, i, { showProgress: false, badges: <ViewerBadges badges={badges} viewers={viewers} /> })))}
          />
        )}

        {listened.length > 0 && (
          <Row
            title="Top listened"
            expanded={expanded.has('listened')}
            end={fullEnd('listened')}
            more={more('listened', listened.length)}
            tiles={listened.map(({ item, badges, viewers }, i) => tile(item, i, { showProgress: false, badges: <ViewerBadges badges={badges} viewers={viewers} verb="Played" /> }))}
          />
        )}

        {(recent.length > 0 || sections.recentKinds.length < 3) && (
          <Row
            title="Recently added"
            expanded={expanded.has('recent')}
            end={fullEnd('recent')}
            more={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[5] }}>
                <KindToggles setting="recentKinds" />
                {more('recent', recent.length)}
              </View>
            }
            tiles={narrowed(recent.map(({ item, new_episodes }, i) => tile(item, i, { subtitle: new_episodes ? plural(new_episodes, 'new episode') : undefined })))}
          />
        )}

        {(home?.playlists ?? []).map((playlist) => (
          <Row
            key={`playlist-${playlist.id}`}
            title={playlist.name}
            more={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
                <Button small label="Play" accessibilityLabel={`Play ${playlist.name}`} icon={<Play size={px(16)} color={colors.foreground} />} onPress={() => void playPlaylist(api, key, playlist.id).catch(() => {})} />
                <TextButton label="Show all" onPress={() => router.push({ pathname: '/playlists/[id]', params: { id: String(playlist.id) } })} />
              </View>
            }
            tiles={playlist.items.slice(0, sections.perRow).map((item, i) => tile(item, i))}
          />
        ))}

        {libraries === null && !error && !down
          ? [1, 2].map((n) => <Row key={n} title="" tiles={skeletons()} />)
          : shown.map((library) => {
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
              const count = (library.stats.item_count + (library.stats.mix_count ?? 0)).toLocaleString('en-US')
              return (
                <Row
                  key={library.id}
                  title={library.name}
                  more={<TextButton label={`Show all ${count}`} onPress={() => router.push(`/libraries/${encodeURIComponent(key || '-')}/${library.id}` as Href)} />}
                  tiles={shelf ? shelf.slice(0, sections.perRow).map((item, i) => tile(item, i)) : skeletons()}
                />
              )
            })}

        {rediscover.length > 0 && (
          <Row title="Rediscover" expanded={expanded.has('rediscover')} end={fullEnd('rediscover')} more={more('rediscover', rediscover.length)} tiles={rediscover.map(({ item }, i) => tile(item, i))} />
        )}

        {libraries?.length === 0 && (
          <View style={{ borderRadius: radius.xl, backgroundColor: colors.surface, padding: space[10] }}>
            <Text style={[type.titleSm, { fontSize: px(20), color: colors.foreground }]}>Nothing to watch yet</Text>
            <Text style={[type.body, { marginTop: space[2], color: colors.muted }]}>Libraries you can see appear here. Ask the owner of this server to share one with you.</Text>
          </View>
        )}
      </View>
      <HomeSettings
        open={settingsOpen}
        onClose={(changed) => {
          setSettingsOpen(false)
          if (changed) void loadHome()
        }}
      />
    </Page>
  )
}
