import { plural, unwrap } from '@lithium/core'
import { ListChecks, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import DiscoverTile from '@/components/DiscoverTile'
import { useMaxAge } from '@/components/DiscoverGrid'
import FocusBackdrop from '@/components/FocusBackdrop'
import LoadMore from '@/components/LoadMore'
import PosterTile, { PosterTileSkeleton } from '@/components/PosterTile'
import SelectionBar from '@/components/SelectionBar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import type { Found } from '@/lib/discover/cache'
import { searchTitles } from '@/lib/discover/search'
import { useTitle } from '@/lib/head'
import { useLibraries } from '@/lib/libraries'
import { searchSections } from '@/lib/searchSections'
import { SelectionContext, useSelection } from '@/lib/selection'
import { api, useServers } from '@/lib/servers'
import { mergeTitles, type Source, titleRef } from '@/lib/titles'

/** Results asked of each server at a time. */
const PAGE = 40
const grid = 'grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10'

/** Movies and shows from the providers, taking turns (each list in its own order); none when they don't answer. */
async function providerTitles(query: string, maxAge: number | null): Promise<Found[]> {
  const [movies, shows] = await Promise.all((['movie', 'show'] as const).map((kind) => searchTitles(kind, query, maxAge).then((p) => p.items, () => [])))
  return Array.from({ length: Math.max(movies!.length, shows!.length) }, (_, i) => [movies![i], shows![i]]).flat().filter((t): t is Found => !!t)
}

/** A server's results for `q` from `offset`, or null when it didn't answer. */
const pageOf = (server: string, q: string, offset: number) =>
  unwrap(api(server).GET('/api/v1/search', { params: { query: { q, limit: PAGE, offset } } })).then(
    (items) => items.map((item): Source => ({ server, item })),
    () => null,
  )

export default function Page() {
  useTitle('Search · Lithium')
  const [params, setParams] = useSearchParams()
  const signedIn = useServers()
  const { featured, featuredServer, featuredImage, feature, featureTitle } = useFocusArtwork()
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [searched, setSearched] = useState(query.trim())
  const [sources, setSources] = useState<Source[] | null>(null)
  /** Servers that didn't answer the last search. */
  const [failed, setFailed] = useState<string[]>([])
  const run = useRef(0)
  /** Per server with more results: how many it gave so far. */
  const [next, setNext] = useState<Record<string, number>>({})
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  const { libraries } = useLibraries()
  const maxAge = useMaxAge()
  /** The providers' titles for the last search; null while they load. */
  const [found, setFound] = useState<Found[] | null>(null)
  const results = sources && mergeTitles(sources)
  const isStream = (s: Source) => libraries.find((l) => l.server === s.server && l.id === s.item.library_id)?.source === 'indexers'
  const sections = results && searchSections(results, isStream, found ?? [])
  // The tiles of this server's titles, in the order shown: what can be selected.
  const ownTile = (group: Source[]) => group.find((s) => !isStream(s)) ?? group[0]!
  const selection = useSelection([
    ...(sections?.own.map(ownTile) ?? []),
    ...(sections?.more.flatMap((tile) => ('title' in tile ? [] : [tile.group[0]!])) ?? []),
  ])

  useEffect(() => {
    const timer = setTimeout(() => setSearched(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    setParams(searched ? { q: searched } : {}, { replace: true })
    const current = ++run.current
    setNext({})
    setMoreFailed(false)
    setFound(null)
    if (!searched) return setSources(null)
    setSources(null)
    void providerTitles(searched, maxAge).then((titles) => current === run.current && setFound(titles))
    // Every server in parallel; one that fails is left out and named below.
    void Promise.all(signedIn.map((server) => pageOf(server.key, searched, 0))).then((lists) => {
      if (current !== run.current) return
      setFailed(signedIn.filter((_, i) => !lists[i]).map((s) => s.name || 'A server'))
      setSources(lists.flatMap((list) => list ?? []))
      setNext(Object.fromEntries(signedIn.flatMap((s, i) => (lists[i]?.length === PAGE ? [[s.key, PAGE]] : []))))
    })
  }, [searched])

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
    setSources((list) => [...(list ?? []), ...lists.flatMap((l) => l ?? [])])
    setNext(Object.fromEntries(asked.flatMap(([server, offset], i) => (lists[i]!.length === PAGE ? [[server, offset + PAGE]] : []))))
  }

  const allFailed = results !== null && failed.length === signedIn.length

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
            <Input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder="Movies, shows, artists…" autoFocus enterKeyHint="search" className="h-11 pl-10" />
          </label>
        </form>
        {!!sections && (sections.own.length > 0 || sections.more.some((tile) => !('title' in tile))) && (
          <Button variant="secondary" className="h-11" aria-pressed={selection.selecting} onClick={selection.selecting ? selection.stop : selection.start}>
            <ListChecks /> {selection.selecting ? 'Done' : 'Select'}
          </Button>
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
          {searched && !results && (
            // As the first section will be: its heading, then tiles.
            <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading">
              <Skeleton className="h-7 w-44" />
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
                In your libraries
              </h2>
              <div className={grid}>
                {sections.own.map((group) => {
                  // The person's own copy stands for the title; a stream is one more source.
                  const { server, item } = ownTile(group)
                  const caption = [item.year, group.length > 1 ? plural(group.length, 'source') : null].filter(Boolean).join(' · ')
                  return <PosterTile key={titleRef(item, server)} item={item} server={server} subtitle={caption || undefined} onFeature={feature} />
                })}
              </div>
              <LoadMore more={Object.keys(next).length > 0} loading={loadingMore} failed={moreFailed} onMore={() => void more()} />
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
          {sections && found === null && !sections.own.length && !sections.more.length && <p className="text-muted-foreground">Looking further…</p>}
          {sections && found !== null && !sections.own.length && !sections.more.length && <p className="text-muted-foreground">Nothing matches “{searched}”.</p>}
          {!searched && <p className="text-muted-foreground">Search {signedIn.length > 1 ? 'all your servers' : 'your server'}, then titles you could add or stream.</p>}
        </>
      )}
      </SelectionContext.Provider>
      <SelectionBar selection={selection} />
    </div>
  )
}
