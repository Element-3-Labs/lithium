import type { Schemas } from '@lithium/api-client'
import { isoDay, plural, unwrap } from '@lithium/core'
import { CalendarDays, Clapperboard, SlidersHorizontal } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { useMaxAge } from '@/components/DiscoverGrid'
import DiscoverTile from '@/components/DiscoverTile'
import { emptyShelf, kindNames } from '@/components/EmptyShelf'
import FocusBackdrop from '@/components/FocusBackdrop'
import HomeSettings from '@/components/HomeSettings'
import KindToggles from '@/components/KindToggles'
import LoadMore from '@/components/LoadMore'
import PosterTile, { PosterTileSkeleton } from '@/components/PosterTile'
import Row from '@/components/Row'
import { ServerDownNotice } from '@/components/ServerDown'
import ServerWarnings from '@/components/ServerWarnings'
import SetupBanner from '@/components/SetupBanner'
import ViewerBadges from '@/components/ViewerBadges'
import { Button } from '@/components/ui/button'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { dayBadge, filterReleases, libraryArtists, type Release, releaseIsMine, weekReleases } from '@/lib/calendar'
import { useTileStatus } from '@/lib/discover/servers'
import { locale } from '@/lib/discover/tmdb'
import { useTitle } from '@/lib/head'
import { useKeep, useSaved, useStillRestored } from '@/lib/pageMemory'
import { homeStats, mergeAvailable, mergeNext, mergeRecent, mergeRediscover, mergeTop, type ServerHome } from '@/lib/home'
import { homeSections, PER_ROW, ROW_KINDS, setHomeSections } from '@/lib/homeSections'
import { libraryRef, useLibraries } from '@/lib/libraries'
import { useComeback, useUnreachable } from '@/lib/reachability'
import { arrange, libraryEntry, useSidebar } from '@/lib/sidebar'
import { Link } from '@/lib/nav'
import { episodeCode } from '@/lib/overview'
import { api, useServers } from '@/lib/servers'
import { continueRows } from '@/lib/sources'
import { childRef, type Source, titleRef } from '@/lib/titles'
import { watchStates } from '@/lib/watchState'
import { cn } from '@/lib/utils'
import PlaylistRows from '@/components/playlists/PlaylistRows'

type Item = Schemas['Item']
const SECTIONS = ['available', 'top', 'listened', 'recent', 'next', 'rediscover'] as const
type Section = (typeof SECTIONS)[number]
type Expandable = Section | 'continue'
/** Titles per row asked of each server: the largest "Titles per row" choice, so changing it needs no reload. */
const ROW = Math.max(...PER_ROW)
/** Titles a Home section loads per server and page once expanded with "Show all". */
const FULL = 40
/** The furthest page offset the server serves (`/home`'s `offset`). */
const MAX_OFFSET = 900
const link = 'text-sm text-muted-foreground hover:text-foreground'

type HomeMemory = {
  continueItems: Source[]
  homes: ServerHome[]
  homesFor: string
  shelves: Record<string, Item[]>
  seen: Set<string>
  expanded: Set<Expandable>
  full: Partial<Record<Section, ServerHome[]>>
  fullNext: Partial<Record<Section, Record<string, number>>>
  coming: Release[] | null
  comingArtists: Set<string>
}

const SKELETONS = [1, 2, 3, 4, 5, 6].map((n) => <PosterTileSkeleton key={n} />)

export default function Page() {
  useTitle('Home · Lithium')
  const { libraries, loaded } = useLibraries()
  const [sidebar] = useSidebar()
  const signedIn = useServers()
  const sections = homeSections.use()
  const maxAge = useMaxAge()
  const today = isoDay(new Date())
  const { featured, featuredServer, featuredImage, feature, featureTitle } = useFocusArtwork()
  // Back to Home: its rows as they were, refreshed in place by the loads below.
  const saved = useSaved<HomeMemory>('home')

  const [continueItems, setContinueItems] = useState<Source[]>(saved?.continueItems ?? [])
  const changedStates = watchStates.use()
  const [homes, setHomes] = useState<ServerHome[]>(saved?.homes ?? [])
  /** What `homes` was loaded for: until it matches, rows show skeletons, not "nothing". */
  const [homesFor, setHomesFor] = useState(saved?.homesFor ?? '')
  const [shelves, setShelves] = useState<Record<string, Item[]>>(saved?.shelves ?? {})
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** "Now available" titles dismissed or opened here (`server:request`). */
  const [seen, setSeen] = useState<Set<string>>(saved?.seen ?? new Set())
  /** Rows expanded with "Show all", and the longer lists (per server) of Home sections once loaded. */
  const [expanded, setExpanded] = useState<Set<Expandable>>(saved?.expanded ?? new Set())
  const [full, setFull] = useState<Partial<Record<Section, ServerHome[]>>>(saved?.full ?? {})
  /** Per expanded section, the servers with more and the offset of their next page. */
  const [fullNext, setFullNext] = useState<Partial<Record<Section, Record<string, number>>>>(saved?.fullNext ?? {})
  const [loadingFull, setLoadingFull] = useState<Partial<Record<Section, boolean>>>({})
  const [fullFailed, setFullFailed] = useState<Partial<Record<Section, boolean>>>({})
  /** The next 7 days of the Calendar, before keeping what's here. */
  /** `null` while loading. */
  const [coming, setComing] = useState<Release[] | null>(saved?.coming ?? null)
  const comingStatus = useTileStatus((coming ?? []).map((r) => r.title))
  /** The artists in the music libraries: albums coming out are "here" by artist. */
  const [comingArtists, setComingArtists] = useState<Set<string>>(saved?.comingArtists ?? new Set())
  const down = useUnreachable(signedIn.map((s) => s.key))
  // A server that answers again: what it couldn't send reloads.
  const back = useComeback(signedIn.map((s) => s.key))
  const keys = signedIn.map((s) => s.key).join(' ')
  const owned = signedIn.find((s) => s.user?.role === 'owner')
  const enabled = SECTIONS.filter((s) => sections[s]).join(',')
  const kindsQuery = { top_kinds: sections.topKinds.join(','), recent_kinds: sections.recentKinds.join(',') }
  const homesKey = `${keys}|${enabled}|${kindsQuery.top_kinds}|${kindsQuery.recent_kinds}`
  useKeep<HomeMemory>('home', { continueItems, homes, homesFor, shelves, seen, expanded, full, fullNext, coming, comingArtists })
  // Rows shown as they were keep their longer lists: they reload only when their kinds change.
  const sameKinds = useStillRestored(saved, kindsQuery.top_kinds, kindsQuery.recent_kinds)

  useEffect(() => {
    // Every server in parallel; one that fails is left out.
    void Promise.all(
      signedIn.map((server) =>
        unwrap(api(server.key).GET('/api/v1/me/continue')).then(
          (items) => items.map((item) => ({ server: server.key, item })),
          () => [],
        ),
      ),
    ).then((lists) => setContinueItems(continueRows(lists.flat())))
  }, [keys, back])

  useEffect(() => {
    if (!sections.coming) return setComing([])
    let live = true
    void weekReleases(isoDay(new Date()), 'both', locale().region).then((week) => live && setComing(week.releases))
    return () => {
      live = false
    }
  }, [sections.coming])
  const libraryKey = libraries.map((l) => `${l.server}:${l.id}:${l.kind}`).join(' ')
  useEffect(() => {
    if (!sections.coming) return
    let live = true
    void libraryArtists(libraries).then((ids) => live && setComingArtists(ids))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the libraries
  }, [sections.coming, libraryKey])

  useEffect(() => {
    if (!enabled) return setHomes([])
    let live = true
    void Promise.all(
      signedIn.map((server) =>
        unwrap(api(server.key).GET('/api/v1/home', { params: { query: { sections: enabled, limit: ROW, ...kindsQuery } } })).then(
          (home) => [{ server: server.key, home }],
          () => [],
        ),
      ),
    ).then((lists) => {
      if (!live) return
      setHomes(lists.flat())
      setHomesFor(homesKey)
    })
    return () => {
      live = false
    }
  }, [homesKey, back])

  useEffect(() => {
    // After a server answers again, empty shelves (perhaps a failed load) load again too.
    const missing = libraries.filter((library) => !shelves[libraryRef(library)] || (back > 0 && !shelves[libraryRef(library)]!.length))
    if (!missing.length) return
    void Promise.all(
      missing.map((library) =>
        unwrap(api(library.server).GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit: ROW, sort: 'added' } } })).then(
          (page) => page.items,
          () => [],
        ),
      ),
    ).then((pages) => setShelves((current) => ({ ...current, ...Object.fromEntries(missing.map((library, i) => [libraryRef(library), pages[i]!])) })))
    // Only when the list of libraries changes, like the Vue watcher.
  }, [libraries, back])

  /** Toggles "Show all"; a Home section loads its longer list the first time. */
  function toggle(row: Expandable) {
    const opening = !expanded.has(row)
    setExpanded((current) => {
      const next = new Set(current)
      if (opening) next.add(row)
      else next.delete(row)
      return next
    })
    if (!opening || row === 'continue' || full[row]) return
    void loadFull(row, null)
  }
  /**
   * The next page of an expanded section from the servers that have more (`from`), or the first
   * from every server (`null`). A server failing the first page is left out; later, the page is retried.
   */
  async function loadFull(row: Section, from: Record<string, number> | null) {
    const asked: [string, number][] = from ? Object.entries(from) : signedIn.map((s) => [s.key, 0])
    setLoadingFull((current) => ({ ...current, [row]: true }))
    setFullFailed((current) => ({ ...current, [row]: false }))
    const pages = await Promise.all(asked.map(([server, offset]) => unwrap(api(server).GET('/api/v1/home', { params: { query: { sections: row, limit: FULL, offset, ...kindsQuery } } })).catch(() => null)))
    setLoadingFull((current) => ({ ...current, [row]: false }))
    if (from && pages.some((p) => !p)) return setFullFailed((current) => ({ ...current, [row]: true }))
    setFull((current) => {
      const lists = from ? [...(current[row] ?? [])] : []
      asked.forEach(([server], i) => {
        const page = pages[i]
        if (!page) return
        const at = lists.findIndex((h) => h.server === server)
        if (at < 0) lists.push({ server, home: page })
        else lists[at] = { server, home: { ...lists[at]!.home, [row]: [...(lists[at]!.home[row] ?? []), ...(page[row] ?? [])] } }
      })
      return { ...current, [row]: lists }
    })
    const left = asked.flatMap(([server, offset], i): [string, number][] =>
      pages[i] && pages[i]![row]?.length === FULL && offset + FULL <= MAX_OFFSET ? [[server, offset + FULL]] : [],
    )
    setFullNext((current) => ({ ...current, [row]: Object.fromEntries(left) }))
  }
  // Other kinds: an expanded row's pages are reloaded, a closed row's dropped.
  function refreshFull(row: 'top' | 'recent') {
    setFull((current) => ({ ...current, [row]: undefined }))
    if (expanded.has(row)) void loadFull(row, null)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the kinds change
  useEffect(() => void (!sameKinds && refreshFull('top')), [kindsQuery.top_kinds])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the kinds change
  useEffect(() => void (!sameKinds && refreshFull('recent')), [kindsQuery.recent_kinds])
  /** A narrowed row's tiles: skeletons while loading, an empty shelf when none is left. */
  const narrowed = (tiles: ReactNode[], setting: 'topKinds' | 'recentKinds') =>
    tiles.length
      ? tiles
      : homesFor !== homesKey
        ? SKELETONS
        : emptyShelf({ icon: Clapperboard, title: 'Nothing here yet', hint: `No ${kindNames(sections[setting])} in this row.`, action: { label: 'Show every kind', run: () => setHomeSections({ [setting]: [...ROW_KINDS[setting]] }) } })
  /** What follows an expanded section: its next page as you scroll. */
  const fullEnd = (row: Section) =>
    expanded.has(row) && full[row] ? (
      <LoadMore more={Object.keys(fullNext[row] ?? {}).length > 0} loading={!!loadingFull[row]} failed={!!fullFailed[row]} onMore={() => void loadFull(row, fullNext[row] ?? {})} />
    ) : undefined
  /** A section's lists and length: the longer ones once "Show all" loaded them. */
  const source = (row: Section): [ServerHome[], number] => (expanded.has(row) && full[row] ? [full[row], Infinity] : [homes, sections.perRow])
  /** "Show all" / "Show less", when the row may hold more than it shows. */
  const more = (row: Expandable, count: number) =>
    expanded.has(row) || count >= sections.perRow ? (
      <button type="button" className={link} aria-expanded={expanded.has(row)} onClick={() => toggle(row)}>
        {expanded.has(row) ? 'Show less' : 'Show all'}
      </button>
    ) : undefined

  const next = sections.next ? mergeNext(...source('next')) : []
  const top = sections.top ? mergeTop(...source('top')) : []
  const listened = sections.listened ? mergeTop(...source('listened'), 'listened') : []
  const recent = sections.recent ? mergeRecent(...source('recent')) : []
  const rediscover = sections.rediscover ? mergeRediscover(...source('rediscover')) : []
  const available = sections.available ? mergeAvailable(...source('available')).filter((a) => !seen.has(`${a.server}:${a.request_id}`)) : []
  /** Hides arrived titles from "Now available" for good (on their server). */
  function markSeen(rows: { server: string; request_id: number }[]) {
    setSeen((current) => new Set([...current, ...rows.map((r) => `${r.server}:${r.request_id}`)]))
    for (const r of rows) void api(r.server).POST('/api/v1/requests/{id}/seen', { params: { path: { id: r.request_id } } })
  }
  // Kids profiles keep their libraries, as on the Calendar.
  const comingMine = sections.comingMine || maxAge !== null
  const comingHere = filterReleases(coming ?? [], { here: (r) => releaseIsMine(r, (t) => comingStatus.status(t).here, comingArtists), mine: comingMine, genre: '', network: '' })
  // Until the week and what's here are known, skeletons: "nothing" would be wrong.
  const comingLoading = sections.coming && (coming === null || !comingStatus.checked)
  const comingShown = comingHere.filter((r) => sections.comingKinds.includes(r.title.kind === 'album' ? 'music' : (r.title.kind as 'movie' | 'show')))
  // A title marked watched or unwatched here leaves Continue watching at once.
  const stillStarted = continueItems.filter(({ server, item }) => {
    const now = changedStates[`${server}:${item.id}`]
    return !now || (!now.watched && now.position > 0)
  })
  const continued = expanded.has('continue') ? stillStarted : stillStarted.slice(0, sections.perRow)
  // Library shelves follow the sidebar: its order, without the libraries it hides.
  const shown = arrange(
    libraries.map((library) => ({ id: libraryEntry(library.server, library.id), library })),
    sidebar,
  ).shown.map((entry) => entry.library)

  return (
    <div className="flex flex-col gap-12">
      <FocusBackdrop item={featured} server={featuredServer} image={featuredImage} />
      <div className="-mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p className="text-sm text-muted-foreground">
          {homeStats(libraries).map((stat, i) => {
            const [count, ...words] = stat.split(' ')
            return (
              <span key={stat}>
                {i > 0 && ' · '}
                <strong className="font-semibold text-foreground">{count}</strong> {words.join(' ')}
              </span>
            )
          })}
        </p>
        {/* Not on phones (the tab bar's width): Home keeps its rows as set on a larger screen. */}
        <Button variant="secondary" className="max-md:hidden" onClick={() => setSettingsOpen(true)}>
          <SlidersHorizontal /> Home settings
        </Button>
      </div>
      <ServerDownNotice keys={down} />
      <ServerWarnings />
      {owned && <SetupBanner server={owned.key} />}

      {available.length > 0 && (
        <Row
          id="available"
          title="Now available"
          expanded={expanded.has('available')}
          end={fullEnd('available')}
          more={
            <span className="flex items-baseline gap-5">
              {more('available', available.length)}
              <button type="button" className={link} onClick={() => markSeen(available)}>
                Dismiss
              </button>
            </span>
          }
          tiles={available.map((row) => (
            // Opening a title counts as having seen it arrive.
            <div key={`${row.server}:${row.request_id}`} onClickCapture={() => markSeen([row])}>
              <PosterTile item={row.item} server={row.server} subtitle="You asked for it" onFeature={feature} />
            </div>
          ))}
        />
      )}

      {continued.length > 0 && (
        <Row
          id="continue"
          title="Continue watching"
          expanded={expanded.has('continue')}
          more={stillStarted.length > sections.perRow ? more('continue', stillStarted.length) : undefined}
          tiles={continued.map(({ server, item }) => (
            <PosterTile key={titleRef(item, server)} item={item} server={server} onFeature={feature} />
          ))}
        />
      )}

      {next.length > 0 && (
        <Row
          id="next"
          title="New episodes for you"
          expanded={expanded.has('next')}
          end={fullEnd('next')}
          more={more('next', next.length)}
          tiles={next.map(({ server, item, episode, season }) => (
            <PosterTile
              key={titleRef(item, server)}
              item={item}
              server={server}
              reference={childRef(titleRef(item, server), season, episode.index_number ?? undefined)}
              subtitle={`${episodeCode(season, episode.index_number)} · ${episode.title}`}
              onFeature={feature}
            />
          ))}
        />
      )}

      {/* Shown whenever the week has releases, so Only my libraries can be switched off. */}
      {(comingLoading || (coming ?? []).length > 0) && (
        <Row
          id="coming"
          title="Coming this week"
          more={
            <span className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {maxAge === null && (
                <button
                  type="button"
                  aria-pressed={comingMine}
                  onClick={() => setHomeSections({ comingMine: !comingMine })}
                  className={cn('rounded-full px-3 py-1 text-sm whitespace-nowrap transition-colors', comingMine ? 'bg-surface-raised font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}
                >
                  Only my libraries
                </button>
              )}
              <KindToggles setting="comingKinds" />
              <Link to="/calendar" className={link}>
                Show all
              </Link>
            </span>
          }
          tiles={
            comingLoading
              ? SKELETONS
              : comingShown.length === 0
              ? comingMine && comingHere.length === 0
                ? emptyShelf({ icon: CalendarDays, title: 'Nothing for your libraries', hint: 'None of this week’s releases is in them.', action: { label: 'Show every release', run: () => setHomeSections({ comingMine: false }) }, link: { label: 'Browse Discover', to: '/discover' } })
                : emptyShelf({ icon: CalendarDays, title: 'A quiet week', hint: `No ${kindNames(sections.comingKinds)} coming out.`, action: { label: 'Show every kind', run: () => setHomeSections({ comingKinds: [...ROW_KINDS.comingKinds] }) }, link: { label: 'Browse Discover', to: '/discover' } })
              : comingShown.slice(0, sections.perRow).map((r) => (
                  <DiscoverTile
                    key={`${r.date}:${r.title.ref}`}
                    title={r.title}
                    day={dayBadge(r.date, today)}
                    {...comingStatus.status(r.title)}
                    onFeature={featureTitle}
                  />
                ))
          }
        />
      )}

      {(top.length > 0 || sections.topKinds.length < ROW_KINDS.topKinds.length) && (
        <Row
          id="top"
          title="Top watched"
          expanded={expanded.has('top')}
          end={fullEnd('top')}
          more={
            <span className="flex items-center gap-5">
              <KindToggles setting="topKinds" />
              {more('top', top.length)}
            </span>
          }
          tiles={narrowed(
            top.map(({ server, item, badges, viewers }) => (
              <PosterTile
                key={titleRef(item, server)}
                item={item}
                server={server}
                showProgress={false}
                badges={<ViewerBadges badges={badges} viewers={viewers} />}
                onFeature={feature}
              />
            )),
            'topKinds',
          )}
        />
      )}

      {listened.length > 0 && (
        <Row
          id="listened"
          title="Top listened"
          expanded={expanded.has('listened')}
          end={fullEnd('listened')}
          more={more('listened', listened.length)}
          tiles={listened.map(({ server, item, badges, viewers }) => (
            <PosterTile
              key={titleRef(item, server)}
              item={item}
              server={server}
              showProgress={false}
              badges={<ViewerBadges badges={badges} viewers={viewers} verb="Played" />}
              onFeature={feature}
            />
          ))}
        />
      )}

      {(recent.length > 0 || sections.recentKinds.length < 3) && (
        <Row
          id="recent"
          title="Recently added"
          expanded={expanded.has('recent')}
          end={fullEnd('recent')}
          more={
            <span className="flex items-center gap-5">
              <KindToggles setting="recentKinds" />
              {more('recent', recent.length)}
            </span>
          }
          tiles={narrowed(
            recent.map(({ server, item, new_episodes }) => (
              <PosterTile key={titleRef(item, server)} item={item} server={server} subtitle={new_episodes ? plural(new_episodes, 'new episode') : undefined} onFeature={feature} />
            )),
            'recentKinds',
          )}
        />
      )}

      <PlaylistRows onFeature={feature} />
      {shown.map((library) => {
        const ref = libraryRef(library)
        const shelf = shelves[ref]
        const name = signedIn.length > 1 ? `${library.name} · ${signedIn.find((s) => s.key === library.server)?.name ?? ''}` : library.name
        const all = (
          <Link to={`/libraries/${encodeURIComponent(library.server)}/${library.id}`} className={link}>
            Show all {(library.stats.item_count + (library.stats.mix_count ?? 0)).toLocaleString('en-US')}
          </Link>
        )
        if (shelf && !shelf.length)
          return (
            <section key={ref} aria-labelledby={`shelf-${ref}`}>
              <h2 id={`shelf-${ref}`} className="mb-4 text-2xl font-semibold tracking-tight">
                {name}
              </h2>
              <p className="text-muted-foreground">Nothing here yet. Lithium adds items as it finds them.</p>
            </section>
          )
        return (
          <Row
            key={ref}
            id={`shelf-${ref}`}
            title={name}
            more={all}
            tiles={
              shelf
                ? shelf.slice(0, sections.perRow).map((item) => <PosterTile key={item.id} item={item} server={library.server} onFeature={feature} />)
                : [1, 2, 3, 4, 5, 6].map((n) => <PosterTileSkeleton key={n} />)
            }
          />
        )
      })}

      {rediscover.length > 0 && (
        <Row
          id="rediscover"
          title="Rediscover"
          more={
            rediscover.length >= sections.perRow ? (
              <Link to="/rediscover" className={link}>
                Show all
              </Link>
            ) : undefined
          }
          tiles={rediscover.map(({ server, item }) => (
            <PosterTile key={titleRef(item, server)} item={item} server={server} onFeature={feature} />
          ))}
        />
      )}

      {loaded && !libraries.length && (
        <div className="rounded-xl bg-surface p-10">
          <h2 className="text-xl font-semibold">Nothing to watch yet</h2>
          <p className="mt-2 max-w-prose text-muted-foreground">Libraries you can see appear here. Ask the owner of this server to share one with you.</p>
        </div>
      )}

      <HomeSettings open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  )
}
