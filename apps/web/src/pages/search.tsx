import { formatDuration, plural, unwrap } from '@lithium/core'
import { onPlatform, type Platform, regionPlatforms } from '@lithium/core/src/discover/watch'
import { DECADES, filterParams, foundInYears, offeredKinds, PLATFORM_KINDS, parseFilters, providerKinds, SEARCH_KINDS, type SearchFilters, type SearchSection, searchQueries, tmdbOf, yearRange } from '@lithium/core/src/searchFilters'
import { ListChecks, Pause, Play, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import DiscoverTile from '@/components/DiscoverTile'
import { useMaxAge } from '@/components/DiscoverGrid'
import FocusBackdrop from '@/components/FocusBackdrop'
import LoadMore from '@/components/LoadMore'
import PosterTile, { PosterTileSkeleton } from '@/components/PosterTile'
import SelectionBar from '@/components/SelectionBar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import type { Found } from '@/lib/discover/cache'
import { providerTitles } from '@/lib/discover/search'
import { useTitle } from '@/lib/head'
import { useLibraries } from '@/lib/libraries'
import { isCurrent, playNow, queue as playQueue, toEntries } from '@/lib/queue'
import { searchSections } from '@/lib/searchSections'
import { SelectionContext, useSelection } from '@/lib/selection'
import { api, useServers } from '@/lib/servers'
import { mergeTitles, type Source, titleRef } from '@/lib/titles'
import { cn } from '@/lib/utils'

/** Results asked of each server at a time. */
const PAGE = 40
const grid = 'grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10'
const pill = 'rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
const pillOn = 'bg-surface-raised font-medium text-foreground'

/** A server's results for a section from `offset`, or null when it didn't answer. */
const pageOf = (server: string, q: string, section: SearchSection, year: string | null, offset: number) =>
  unwrap(api(server).GET('/api/v1/search', { params: { query: { q, limit: section.rows ?? PAGE, offset, ...(section.kind && { kind: section.kind }), ...yearRange(year) } } })).then(
    (items) => items.map((item): Source => ({ server, item })),
    () => null,
  )

/** Songs found: each plays, and names its artist and album with links to them. */
function Songs({ sources }: { sources: Source[] }) {
  const playing = playQueue.use()
  const entries = sources.map(
    ({ server, item }) => toEntries(server, [item], { album: item.album_title ?? undefined, albumId: item.parent_id ?? undefined, artist: item.artist_name ?? undefined, artistId: item.artist_id ?? undefined })[0]!,
  )
  return (
    <ol className="flex flex-col gap-1">
      {entries.map((entry, index) => {
        const { server, item } = entry
        const current = isCurrent(playing, entry)
        const sounding = current && !playing?.paused
        const Icon = sounding ? Pause : Play
        return (
          <li key={titleRef(item, server)} className={cn('flex items-center gap-4 rounded-lg px-3 py-2', current ? 'bg-surface-raised' : 'bg-surface/80')}>
            <button
              type="button"
              aria-pressed={current}
              aria-label={`${sounding ? 'Pause' : 'Play'} ${item.title}`}
              onClick={() => playNow(entries, index)}
              className="grid size-9 flex-none place-items-center rounded-full text-primary transition-colors outline-none hover:bg-foreground/10 focus-visible:outline-3 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            >
              <Icon className="size-4 fill-current" aria-hidden />
            </button>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{item.title}</span>
              <span className="block truncate text-sm text-muted-foreground">
                {item.artist_id != null && (
                  <Link to={`/title/s-${server}-${item.artist_id}`} className="hover:text-foreground hover:underline">
                    {item.artist_name}
                  </Link>
                )}
                {item.artist_id != null && item.parent_id != null && ' · '}
                {item.parent_id != null && (
                  <Link to={`/title/s-${server}-${item.parent_id}`} className="hover:text-foreground hover:underline">
                    {item.album_title}
                  </Link>
                )}
              </span>
            </span>
            {(item.length ?? 0) >= 1 && <span className="flex-none text-sm text-muted-foreground tabular-nums">{formatDuration(item.length!)}</span>}
          </li>
        )
      })}
    </ol>
  )
}

export default function Page() {
  useTitle('Search · Lithium')
  const [params, setParams] = useSearchParams()
  const filters = parseFilters(params)
  const signedIn = useServers()
  const { featured, featuredServer, featuredImage, feature, featureTitle } = useFocusArtwork()
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [searched, setSearched] = useState(query.trim())
  const asked = searchQueries(filters.kind)
  const titlesSection = asked[0]!
  /** Each section's results; null while they load. */
  const [lists, setLists] = useState<Record<string, Source[]> | null>(null)
  /** Servers that didn't answer the last search. */
  const [failed, setFailed] = useState<string[]>([])
  const run = useRef(0)
  /** Per section, the servers with more results: how many each gave so far. */
  const [next, setNext] = useState<Record<string, Record<string, number>>>({})
  const [loadingMore, setLoadingMore] = useState<string | null>(null)
  const [moreFailed, setMoreFailed] = useState<string | null>(null)
  const { libraries } = useLibraries()
  const maxAge = useMaxAge()
  /** The providers' titles for the last search; null while they load. */
  const [found, setFound] = useState<Found[] | null>(null)
  /** The providers that didn't answer the last search (MusicBrainz sheds load when it's busy). */
  const [unanswered, setUnanswered] = useState<string[]>([])
  /** The region's streaming services (none without TMDB: then no platform filter). */
  const [platforms, setPlatforms] = useState<Platform[]>([])
  /** With a platform: the titles on it (own titles by their ref, the providers' by theirs); null while checking. */
  const [onIt, setOnIt] = useState<Set<string> | null>(null)
  const kinds = offeredKinds([...new Set(libraries.map((l) => String(l.kind)))], filters.platform)
  const choose = (change: Partial<SearchFilters>) => setParams(filterParams(searched, { ...filters, ...change }), { replace: true })

  const titleSources = lists?.[titlesSection.key] ?? null
  const groupKey = (group: Source[]) => titleRef(group[0]!.item, group[0]!.server)
  const merged = titleSources && mergeTitles(titleSources)
  const checking = !!filters.platform && !onIt
  const groups = merged && (onIt ? merged.filter((g) => onIt.has(groupKey(g))) : merged)
  const foundShown = found && foundInYears(found, filters.year).filter((f) => !onIt || onIt.has(f.ref))
  const isStream = (s: Source) => libraries.find((l) => l.server === s.server && l.id === s.item.library_id)?.source === 'indexers'
  const sections = groups && !checking ? searchSections(groups, isStream, foundShown ?? []) : null
  // The tiles of this server's titles, in the order shown: what can be selected.
  const ownTile = (group: Source[]) => group.find((s) => !isStream(s)) ?? group[0]!
  const selection = useSelection([
    ...(sections?.own.map(ownTile) ?? []),
    ...(sections?.more.flatMap((tile) => ('title' in tile ? [] : [tile.group[0]!])) ?? []),
  ])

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
    setParams(filterParams(searched, filters), { replace: true })
    const current = ++run.current
    setNext({})
    setMoreFailed(null)
    setLists(null)
    if (!searched) return setFound(null)
    lookFurther(current)
    // Every section of every server in parallel; a server that fails is left out and named below.
    void Promise.all(asked.map((section) => Promise.all(signedIn.map((server) => pageOf(server.key, searched, section, filters.year, 0))))).then((bySection) => {
      if (current !== run.current) return
      setFailed(signedIn.filter((_, i) => !bySection[0]![i]).map((s) => s.name || 'A server'))
      setLists(Object.fromEntries(asked.map((section, n) => [section.key, bySection[n]!.flatMap((list) => list ?? [])])))
      setNext(
        Object.fromEntries(asked.map((section, n) => [section.key, section.rows ? {} : Object.fromEntries(signedIn.flatMap((s, i) => (bySection[n]![i]?.length === PAGE ? [[s.key, PAGE]] : [])))])),
      )
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searched, filters.kind, filters.year])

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
    const pages = await Promise.all(servers.map(([server, offset]) => pageOf(server, searched, section, filters.year, offset)))
    setLoadingMore(null)
    if (current !== run.current) return
    if (pages.some((page) => !page)) return setMoreFailed(section.key)
    setLists((all) => ({ ...all, [section.key]: [...(all?.[section.key] ?? []), ...pages.flatMap((p) => p ?? [])] }))
    setNext((all) => ({ ...all, [section.key]: Object.fromEntries(servers.flatMap(([server, offset], i) => (pages[i]!.length === PAGE ? [[server, offset + PAGE]] : []))) }))
  }

  const loadMore = (section: SearchSection) => (
    <LoadMore more={Object.keys(next[section.key] ?? {}).length > 0} loading={loadingMore === section.key} failed={moreFailed === section.key} onMore={() => void more(section)} />
  )
  const allFailed = lists !== null && failed.length === signedIn.length
  // Albums and songs aren't on streaming services: a platform leaves them out.
  const others = filters.platform ? [] : asked.slice(1).filter((section) => (lists?.[section.key]?.length ?? 0) > 0)
  const nothing = !!sections && !sections.own.length && !sections.more.length && !others.length
  const filtered = filters.kind !== 'all' || !!filters.year || !!filters.platform

  return (
    <div className="flex flex-col gap-10">
      <FocusBackdrop item={featured} server={featuredServer} image={featuredImage} />
      <header className="flex flex-col gap-6">
        <h1 className="text-3xl font-semibold tracking-tight">Search</h1>
        <div className="flex flex-wrap items-center gap-3">
          <form
            role="search"
            className="w-full max-w-xl"
            onSubmit={(event) => {
              event.preventDefault()
              setSearched(query.trim())
            }}
          >
            <label className="relative block w-full max-w-xl">
              <span className="sr-only">Search every library</span>
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder="Movies, shows, artists, songs…" autoFocus enterKeyHint="search" className="h-11 pl-10" />
            </label>
          </form>
          {!!sections && (sections.own.length > 0 || sections.more.some((tile) => !('title' in tile))) && (
            <Button variant="secondary" className="h-11" aria-pressed={selection.selecting} onClick={selection.selecting ? selection.stop : selection.start}>
              <ListChecks /> {selection.selecting ? 'Done' : 'Select'}
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          {kinds.length > 2 && (
            <div role="group" aria-label="Kind" className="flex flex-wrap gap-1">
              {SEARCH_KINDS.filter((k) => kinds.includes(k.value)).map((k) => (
                <button key={k.value} type="button" className={cn(pill, k.value === filters.kind && pillOn)} aria-pressed={k.value === filters.kind} onClick={() => choose({ kind: k.value })}>
                  {k.label}
                </button>
              ))}
            </div>
          )}
          <Select value={filters.year ?? 'any'} onValueChange={(value) => choose({ year: value === 'any' ? null : value })}>
            <SelectTrigger className="h-9 w-36" aria-label="Year">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">Any year</SelectItem>
              {DECADES.map((d) => (
                <SelectItem key={d.value} value={d.value}>
                  {d.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {platforms.length > 0 && (
            <Select
              value={filters.platform ? String(filters.platform) : 'any'}
              onValueChange={(value) => choose(value === 'any' ? { platform: null } : { platform: Number(value), kind: PLATFORM_KINDS.includes(filters.kind) ? filters.kind : 'all' })}
            >
              <SelectTrigger className="h-9 w-52" aria-label="Streaming on">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any streaming service</SelectItem>
                {platforms.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    <span className="flex items-center gap-2">
                      {p.logo && <img src={p.logo} alt="" className="size-5 rounded" />}
                      {p.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </header>
      <SelectionContext.Provider value={selection}>
        {allFailed ? (
          <p className="text-danger" role="alert">
            Search didn’t work: {signedIn.length > 1 ? 'no server answered' : 'the server didn’t answer'}. Try again in a moment.
          </p>
        ) : (
          <>
            {failed.length > 0 && <p className="text-sm text-muted-foreground">Not searched: {failed.join(', ')} didn’t answer.</p>}
            {searched && (!lists || checking) && (
              // As the first section will be: its heading, then tiles.
              <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading">
                {checking && lists ? <p className="text-muted-foreground">Checking where these stream…</p> : <Skeleton className="h-7 w-44" />}
                <div className={grid}>
                  {Array.from({ length: 12 }, (_, n) => (
                    <PosterTileSkeleton key={n} />
                  ))}
                </div>
              </div>
            )}
            {sections && sections.own.length > 0 && (
              <section aria-labelledby="own" className="flex flex-col gap-5">
                <h2 id="own" className="text-xl font-semibold tracking-tight">
                  {titlesSection.title}
                </h2>
                <div className={grid}>
                  {sections.own.map((group) => {
                    // The person's own copy stands for the title; a stream is one more source.
                    const { server, item } = ownTile(group)
                    const caption = [item.year, group.length > 1 ? plural(group.length, 'source') : null].filter(Boolean).join(' · ')
                    return <PosterTile key={titleRef(item, server)} item={item} server={server} subtitle={caption || undefined} onFeature={feature} />
                  })}
                </div>
                {/* shortcut: with a platform, only the first page is checked; checking each further page would allow Load more. */}
                {!filters.platform && loadMore(titlesSection)}
              </section>
            )}
            {sections && sections.more.length > 0 && (
              <section aria-labelledby="more" className="flex flex-col gap-5">
                <h2 id="more" className="text-xl font-semibold tracking-tight">
                  More titles
                </h2>
                <div className={grid}>
                  {sections.more.map((tile) =>
                    'title' in tile ? (
                      <DiscoverTile key={tile.title.ref} title={tile.title} here={false} stream={tile.stream} onFeature={featureTitle} />
                    ) : (
                      <PosterTile key={titleRef(tile.group[0]!.item, tile.group[0]!.server)} item={tile.group[0]!.item} server={tile.group[0]!.server} onFeature={feature} />
                    ),
                  )}
                </div>
              </section>
            )}
            {others.map((section) => (
              <section key={section.key} aria-labelledby={`found-${section.key}`} className="flex flex-col gap-5">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 id={`found-${section.key}`} className="text-xl font-semibold tracking-tight">
                    {section.title}
                  </h2>
                  {section.rows && kinds.includes('music') && (
                    <button type="button" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => choose({ kind: 'music' })}>
                      All music results
                    </button>
                  )}
                </div>
                {section.songs ? (
                  <Songs sources={lists![section.key]!} />
                ) : (
                  <div className={grid}>
                    {lists![section.key]!.map(({ server, item }) => (
                      <PosterTile key={titleRef(item, server)} item={item} server={server} subtitle={item.artist_name ?? undefined} onFeature={feature} />
                    ))}
                  </div>
                )}
                {!section.rows && loadMore(section)}
              </section>
            ))}
            {filters.platform && sections && <p className="text-xs text-muted-foreground">Where titles stream: JustWatch, through TMDB.</p>}
            {sections && found === null && nothing && <p className="text-muted-foreground">Looking further…</p>}
            {sections && found !== null && nothing && !unanswered.length && (
              <p className="text-muted-foreground">
                Nothing matches “{searched}”{filtered ? ' with these filters' : ''}.
              </p>
            )}
            {sections && found !== null && unanswered.length > 0 && (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-muted-foreground">
                {nothing ? `Nothing matches “${searched}” on your ${signedIn.length > 1 ? 'servers' : 'server'}. ` : ''}
                {unanswered.join(' and ')} didn’t answer ({unanswered.length > 1 ? 'they’re' : 'it’s'} busy right now), so titles you could add aren’t shown.
                <Button variant="outline" size="sm" onClick={() => lookFurther(run.current)}>
                  Try again
                </Button>
              </p>
            )}
            {!searched && <p className="text-muted-foreground">Search {signedIn.length > 1 ? 'all your servers' : 'your server'}, then titles you could add or stream.</p>}
          </>
        )}
      </SelectionContext.Provider>
      <SelectionBar selection={selection} />
    </div>
  )
}
