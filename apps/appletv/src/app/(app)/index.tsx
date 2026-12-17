import type { Schemas } from '@lithium/api-client'
import { arrange, childRef, continueRows, DEFAULT_SIDEBAR, episodeCode, homeStats, isoDay, libraryEntry, mergeAvailable, mergeNext, mergeRecent, mergeRediscover, mergeTop, PER_ROW, plural, ROW_KINDS, type ServerHome, type Source, titleRef, unwrap } from '@lithium/core'
import { motion } from '@lithium/tokens'
import { type Href, router, useFocusEffect } from 'expo-router'
import { Play, SlidersHorizontal } from 'lucide-react-native'
import { type ComponentProps, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import type { Found } from '@lithium/core/src/discover/cache'
import { dayBadge, filterReleases, type Release, releaseIsMine, weekReleases } from '@lithium/core/src/discover/calendar'
import { locale } from '@lithium/core/src/discover/tmdb'
import { DiscoverTile } from '@/components/DiscoverTile'
import { Focusable } from '@/components/Focusable'
import { HomeSettings } from '@/components/HomeSettings'
import { KindToggles } from '@/components/KindToggles'
import { LoadMore } from '@/components/LoadMore'
import { Page, useToTop } from '@/components/Page'
import { openTitle, watchChanged } from '@/components/ItemMenu'
import { PosterTile } from '@/components/PosterTile'
import { Row } from '@/components/Row'
import { ServerDownNotice } from '@/components/ServerDown'
import { Skeleton } from '@/components/Skeleton'
import { Button, ErrorText, TextButton } from '@/components/ui'
import { ViewerBadges } from '@/components/ViewerBadges'
import { useFocusArtwork, useTheme } from '@/lib/artwork'
import { artistsOn } from '@/lib/calendar'
import { useProviders, useTileStatus } from '@/lib/discover'
import { setHomeSections, useHomeSections } from '@/lib/homeSections'
import { playlistHref, playPlaylist } from '@/lib/playlists'
import { saving } from '@/lib/saving'
import { type ServerLibrary } from '@/lib/libraries'
import { useServers, useSession } from '@/lib/session'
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

/** A library shelf's id: libraries of different servers share numbers. */
const shelfOf = (library: ServerLibrary) => `${library.server}:${library.id}`

/** `pages` of section `row` (asked of the servers in `asked`) added to the lists loaded so far. */
function addPages(lists: ServerHome[], row: Section, asked: [string, number][], pages: (Schemas['Home'] | null)[]): ServerHome[] {
  const out = [...lists]
  asked.forEach(([server], i) => {
    const page = pages[i]
    if (!page) return
    const at = out.findIndex((h) => h.server === server)
    if (at < 0) out.push({ server, home: page })
    else out[at] = { server, home: { ...out[at]!.home, [row]: [...(out[at]!.home[row] ?? []), ...(page[row] ?? [])] } }
  })
  return out
}

/**
 * Home (web pages/index.tsx in TV mode), every server in use merged into each row, its rows in the web's order: the stats and Home settings, a
 * notice while the server doesn't answer, Now available, Continue watching, New episodes for you, Coming
 * this week, Top watched, Top listened, Recently added, the playlists on Home, a row per library (the sidebar's order),
 * Rediscover. "Show all" turns a row into a grid that pages by 40. The focused tile tints the page.
 * No setup checklist: that is server administration.
 */
export default function Home() {
  const { api, key: primaryKey } = useSession()
  const { inUse, apiFor, signOutOf } = useServers()
  const { feature, featureTitle } = useFocusArtwork()
  // The week's releases come from the providers, in the person's language.
  const { maxAge } = useProviders()
  const theme = useTheme()
  const sections = useHomeSections()
  const today = isoDay(new Date())
  /** Every server in use, merged as on the web: each row takes from all of them. */
  const keys = inUse.map((s) => s.key)
  const serversKey = keys.join(' ')
  const [libraries, setLibraries] = useState<ServerLibrary[] | null>(null)
  const [shown, setShown] = useState<ServerLibrary[]>([])
  const [continuing, setContinuing] = useState<Source[]>([])
  const [homes, setHomes] = useState<ServerHome[]>([])
  /** What `homes` was loaded for: until it matches, narrowed rows show skeletons, not "nothing". */
  const [homeFor, setHomeFor] = useState('')
  /** Library shelves by `server:id`. */
  const [shelves, setShelves] = useState<Record<string, Item[]>>({})
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** The servers that didn't answer. */
  const [down, setDown] = useState<string[]>([])
  const [error, setError] = useState('')
  /** "Now available" titles dismissed or opened here (`server:request`). */
  const [seen, setSeen] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<Set<Expandable>>(new Set())
  /** Expanded sections' longer lists (per server), the servers with more and their next offset, loading and failure. */
  const [full, setFull] = useState<Partial<Record<Section, ServerHome[]>>>({})
  const [fullNext, setFullNext] = useState<Partial<Record<Section, Record<string, number>>>>({})
  const [loadingFull, setLoadingFull] = useState<Partial<Record<Section, boolean>>>({})
  const [fullFailed, setFullFailed] = useState<Partial<Record<Section, boolean>>>({})
  /** The next 7 days of the Calendar, before keeping what's here; the artists in the music libraries (albums are "here" by artist). */
  const [coming, setComing] = useState<Release[] | null>(null)
  const comingStatus = useTileStatus((coming ?? []).map((r) => r.title))
  const [comingArtists, setComingArtists] = useState<Set<string>>(new Set())
  /** Keys land on content once: after a tile has had the focus, rows loading later don't take it. */
  const [arrived, setArrived] = useState(false)
  // Menu on Home (or Home chosen again): the focus goes back to the first tile, as on arrival.
  useToTop(() => setArrived(false))

  const enabled = SECTIONS.filter((s) => sections[s]).join(',')
  const kindsQuery = { top_kinds: sections.topKinds.join(','), recent_kinds: sections.recentKinds.join(',') }
  const homeKey = `${serversKey}|${enabled}|${kindsQuery.top_kinds}|${kindsQuery.recent_kinds}`

  const loadHome = useCallback(async () => {
    // The playlists on Home come in the primary server's answer (the web asks for them on their own).
    const lists = await Promise.all(
      keys.map((server) => {
        const asked = [enabled, server === primaryKey ? 'playlists' : ''].filter(Boolean).join(',')
        if (!asked) return []
        return unwrap(apiFor(server).GET('/api/v1/home', { params: { query: { sections: asked, limit: ROW, ...kindsQuery } } })).then(
          (home) => [{ server, home }],
          () => [],
        )
      }),
    )
    setHomes(lists.flat())
    setHomeFor(homeKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `homeKey` stands for the servers and the query
  }, [apiFor, primaryKey, homeKey])

  const load = useCallback(async () => {
    setError('')
    await saving.current
    // Every server at once; one that doesn't answer is left out (and said to be down).
    const answers = await Promise.all(
      keys.map(async (server): Promise<{ server: string; libraries?: Library[]; continuing?: Item[]; down?: boolean }> => {
        const on = apiFor(server)
        try {
          const [libs, cont] = await Promise.all([unwrap(on.GET('/api/v1/libraries')), unwrap(on.GET('/api/v1/me/continue'))])
          return { server, libraries: libs, continuing: cont }
        } catch (e) {
          const status = (e as { status?: number }).status
          if (status === 401) await signOutOf(server)
          else if (status !== undefined) setError((e as Error).message)
          // No answer at all: the server is down (an error status is an answer).
          return { server, down: status === undefined }
        }
      }),
    )
    setDown(answers.filter((a) => a.down).map((a) => a.server))
    if (!answers.some((a) => a.libraries)) return
    const libs = answers.flatMap((a) => (a.libraries ?? []).map((library): ServerLibrary => ({ ...library, server: a.server })))
    const prefs = await unwrap(api.GET('/api/v1/me/sidebar')).catch(() => DEFAULT_SIDEBAR)
    setLibraries(libs)
    setContinuing(continueRows(answers.flatMap((a) => (a.continuing ?? []).map((item) => ({ server: a.server, item })))))
    // Library shelves follow the sidebar: its order, without the libraries it hides.
    setShown(arrange(libs.map((library) => ({ id: libraryEntry(library.server, library.id), library })), { ...DEFAULT_SIDEBAR, ...prefs }).shown.map((s) => s.library))
    void loadHome()
    const pages = await Promise.all(
      libs.map((library) =>
        unwrap(apiFor(library.server).GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit: ROW, sort: 'added' } } })).then(
          (page) => [shelfOf(library), page.items] as const,
          () => [shelfOf(library), []] as const,
        ),
      ),
    )
    setShelves(Object.fromEntries(pages))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `serversKey` stands for `keys`
  }, [api, apiFor, serversKey, signOutOf, loadHome])

  // Each time Home shows again: what was just watched joins Continue watching, once the cross-fade back
  // to Home is over (every row renders again with what loads).
  const latest = useRef(load)
  latest.current = load
  const visited = useRef(false)
  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => void latest.current(), visited.current ? motion.page : 0)
      visited.current = true
      return () => clearTimeout(timer)
    }, []),
  )
  // Rows or kinds changed in Home settings, or the servers in use.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) return void (first.current = false)
    void load()
  }, [serversKey])
  // A tile's menu marked something watched or not: Continue watching follows (web `useWatchState`).
  const watch = watchChanged.use()
  useEffect(() => {
    if (watch) void load()
  }, [watch])
  const firstHome = useRef(true)
  useEffect(() => {
    if (firstHome.current) return void (firstHome.current = false)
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
    if (!sections.coming || !libraries?.length) return
    let live = true
    void artistsOn(apiFor, libraries).then((ids) => live && setComingArtists(ids))
    return () => {
      live = false
    }
  }, [sections.coming, libraries, apiFor])

  function toggle(row: Expandable) {
    const opening = !expanded.has(row)
    setExpanded((current) => {
      const next = new Set(current)
      if (opening) next.add(row)
      else next.delete(row)
      return next
    })
    if (opening && row !== 'continue' && !full[row]) void loadFull(row, null)
  }
  /**
   * The next page of an expanded section from the servers that have more (`from`), or the first from
   * every server (`null`). A server failing the first page is left out; later, the page is tried again.
   */
  async function loadFull(row: Section, from: Record<string, number> | null) {
    const asked: [string, number][] = from ? Object.entries(from) : keys.map((k) => [k, 0])
    setLoadingFull((current) => ({ ...current, [row]: true }))
    setFullFailed((current) => ({ ...current, [row]: false }))
    const pages = await Promise.all(asked.map(([server, offset]) => unwrap(apiFor(server).GET('/api/v1/home', { params: { query: { sections: row, limit: FULL, offset, ...kindsQuery } } })).catch(() => null)))
    setLoadingFull((current) => ({ ...current, [row]: false }))
    if (from && pages.some((p) => !p)) return setFullFailed((current) => ({ ...current, [row]: true }))
    setFull((current) => ({ ...current, [row]: addPages(from ? (current[row] ?? []) : [], row, asked, pages) }))
    const left = asked.flatMap(([server, offset], i): [string, number][] => (pages[i]?.[row]?.length === FULL && offset + FULL <= MAX_OFFSET ? [[server, offset + FULL]] : []))
    setFullNext((current) => ({ ...current, [row]: Object.fromEntries(left) }))
  }
  // Other kinds: an expanded row's pages are reloaded, a closed row's dropped.
  function refreshFull(row: 'top' | 'recent') {
    setFull((current) => ({ ...current, [row]: undefined }))
    if (expanded.has(row)) void loadFull(row, null)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the kinds change
  useEffect(() => refreshFull('top'), [kindsQuery.top_kinds])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the kinds change
  useEffect(() => refreshFull('recent'), [kindsQuery.recent_kinds])

  /** A section's lists and length: the longer ones once "Show all" loaded them. */
  const source = (row: Section): [ServerHome[], number] => {
    const loaded = full[row]
    return expanded.has(row) && loaded ? [loaded, Infinity] : [homes, sections.perRow]
  }
  /** What follows an expanded section: its next page as the remote reaches it. */
  const fullEnd = (row: Section) =>
    expanded.has(row) && full[row] ? <LoadMore more={Object.keys(fullNext[row] ?? {}).length > 0} loading={!!loadingFull[row]} failed={!!fullFailed[row]} onMore={() => void loadFull(row, fullNext[row] ?? {})} /> : undefined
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
  const available = sections.available ? mergeAvailable(...source('available')).filter((a) => !seen.has(`${a.server}:${a.request_id}`)) : []
  const playlists = homes.find((h) => h.server === primaryKey)?.home.playlists ?? []
  // Kids profiles keep their libraries, as on the Calendar.
  const comingMine = sections.comingMine || maxAge !== null
  const comingHere = filterReleases(coming ?? [], { here: (r) => releaseIsMine(r, (t) => comingStatus.status(t).here, comingArtists), mine: comingMine, genre: '', network: '' })
  // Until the week and what's here are known, skeletons: "nothing" would be wrong.
  const comingLoading = sections.coming && (coming === null || !comingStatus.checked)
  const comingShown = comingHere.filter((r) => sections.comingKinds.includes(r.title.kind === 'album' ? 'music' : (r.title.kind as 'movie' | 'show')))
  const continued = expanded.has('continue') ? continuing : continuing.slice(0, sections.perRow)

  /** Hides arrived titles from "Now available" for good (on their server). */
  function markSeen(rows: { server: string; request_id: number }[]) {
    setSeen((current) => new Set([...current, ...rows.map((r) => `${r.server}:${r.request_id}`)]))
    for (const r of rows) void apiFor(r.server).POST('/api/v1/requests/{id}/seen', { params: { path: { id: r.request_id } } }).catch(() => {})
  }
  const open = (server: string, item: Item) => openTitle(titleRef(item, server))
  /** The tile focus was put on (the first row's first), until the person moves. */
  const preferred = useRef<object | null>(null)
  const onFeature = useCallback(
    (item: Item, on: boolean, server: string) => {
      if (on && item !== preferred.current) setArrived(true)
      feature(item, on, server)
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
  // With several servers, a shelf says whose library it is (web "Movies · Friend's server").
  const shelfName = (library: ServerLibrary) => (inUse.length > 1 ? `${library.name} · ${inUse.find((s) => s.key === library.server)?.name ?? ''}` : library.name)
  const tile = ({ server, item }: Source, i: number, extra: Partial<ComponentProps<typeof PosterTile>> = {}) => (
    <PosterTile key={`${server}:${titleRef(item, server)}`} item={item} server={server} onFeature={onFeature} autoFocus={i === 0 && landing(item)} {...extra} />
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
        {/* Not on the web, which drops a server's failed answer: kept, so a failure isn't silent. */}
        <ErrorText>{error}</ErrorText>
        {down.map((server) => (
          <ServerDownNotice key={server} name={inUse.find((s) => s.key === server)?.name || null} onRetry={load} />
        ))}

        {available.length > 0 && (
          <Row
            title="Now available"
            expanded={expanded.has('available')}
            end={fullEnd('available')}
            more={
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space[5] }}>
                {more('available', available.length)}
                <TextButton label="Dismiss" onPress={() => markSeen(available)} />
              </View>
            }
            // Opening a title counts as having seen it arrive.
            tiles={available.map((row, i) => tile(row, i, { subtitle: 'You asked for it', onPress: () => (markSeen([row]), open(row.server, row.item)) }))}
          />
        )}

        {continued.length > 0 && (
          <Row title="Continue watching" expanded={expanded.has('continue')} more={continuing.length > sections.perRow ? more('continue', continuing.length) : undefined} tiles={continued.map((row, i) => tile(row, i))} />
        )}

        {next.length > 0 && (
          <Row
            title="New episodes for you"
            expanded={expanded.has('next')}
            end={fullEnd('next')}
            more={more('next', next.length)}
            tiles={next.map((row, i) => tile(row, i, { subtitle: `${episodeCode(row.season, row.episode.index_number)} · ${row.episode.title}`, reference: childRef(titleRef(row.item, row.server), row.season, row.episode.index_number ?? undefined) }))}
          />
        )}

        {/* Shown whenever the week has releases, so Only my libraries can be switched off. */}
        {(comingLoading || (coming ?? []).length > 0) && (
          <Row
            title="Coming this week"
            more={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[5] }}>
                {maxAge === null && (
                  <Focusable
                    accessibilityRole="button"
                    accessibilityLabel="Only my libraries"
                    accessibilityState={{ selected: comingMine }}
                    radius={radius.full}
                    onPress={() => setHomeSections({ comingMine: !comingMine })}
                    style={{ paddingHorizontal: space[3], paddingVertical: space[1], backgroundColor: comingMine ? theme.surfaceRaised : undefined }}
                  >
                    {({ focused }) => <Text style={[type.bodySm, { color: comingMine || focused ? colors.foreground : colors.muted, fontWeight: comingMine ? '500' : '400' }]}>Only my libraries</Text>}
                  </Focusable>
                )}
                <KindToggles setting="comingKinds" />
                <TextButton label="Show all" onPress={() => router.push('/calendar')} />
              </View>
            }
            tiles={
              comingLoading
                ? skeletons()
                : comingShown.length === 0
                  ? none(comingMine && comingHere.length === 0 ? 'Nothing from your libraries this week.' : 'Nothing of these this week.')
                  : comingShown.slice(0, sections.perRow).map((r, i) => (
                      <DiscoverTile key={`${r.date}:${r.title.ref}`} title={r.title} day={dayBadge(r.date, today)} status={comingStatus.status(r.title)} onFeature={onFeatureTitle} autoFocus={i === 0 && landing(r.title)} />
                    ))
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
            tiles={narrowed(top.map((row, i) => tile(row, i, { showProgress: false, badges: <ViewerBadges badges={row.badges} viewers={row.viewers} /> })))}
          />
        )}

        {listened.length > 0 && (
          <Row
            title="Top listened"
            expanded={expanded.has('listened')}
            end={fullEnd('listened')}
            more={more('listened', listened.length)}
            tiles={listened.map((row, i) => tile(row, i, { showProgress: false, badges: <ViewerBadges badges={row.badges} viewers={row.viewers} verb="Played" /> }))}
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
            tiles={narrowed(recent.map((row, i) => tile(row, i, { subtitle: row.new_episodes ? plural(row.new_episodes, 'new episode') : undefined })))}
          />
        )}

        {playlists.map((playlist) => (
          <Row
            key={`playlist-${playlist.id}`}
            title={playlist.name}
            more={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
                <Button small label="Play" accessibilityLabel={`Play ${playlist.name}`} icon={<Play size={px(16)} color={colors.foreground} />} onPress={() => void playPlaylist(api, primaryKey, playlist.id).catch(() => {})} />
                <TextButton label="Show all" onPress={() => router.push(playlistHref(primaryKey, playlist.id))} />
              </View>
            }
            tiles={playlist.items.slice(0, sections.perRow).map((item, i) => tile({ server: primaryKey, item }, i))}
          />
        ))}

        {libraries !== null &&
          shown.map((library) => {
              const shelf = shelves[shelfOf(library)]
              if (shelf && !shelf.length)
                return (
                  <View key={shelfOf(library)}>
                    <Text accessibilityRole="header" style={[type.title, { marginBottom: space[4], color: colors.foreground }]}>
                      {shelfName(library)}
                    </Text>
                    <Text style={[type.body, { color: colors.muted }]}>Nothing here yet. Lithium adds items as it finds them.</Text>
                  </View>
                )
              const count = (library.stats.item_count + (library.stats.mix_count ?? 0)).toLocaleString('en-US')
              return (
                <Row
                  key={shelfOf(library)}
                  title={shelfName(library)}
                  more={<TextButton label={`Show all ${count}`} onPress={() => router.push(`/libraries/${encodeURIComponent(library.server)}/${library.id}` as Href)} />}
                  tiles={shelf ? shelf.slice(0, sections.perRow).map((item, i) => tile({ server: library.server, item }, i)) : skeletons()}
                />
              )
            })}

        {rediscover.length > 0 && (
          <Row title="Rediscover" expanded={expanded.has('rediscover')} end={fullEnd('rediscover')} more={more('rediscover', rediscover.length)} tiles={rediscover.map((row, i) => tile(row, i))} />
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
