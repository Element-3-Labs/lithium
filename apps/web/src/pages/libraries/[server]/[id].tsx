import type { Schemas } from '@lithium/api-client'
import { type ApiError, unwrap } from '@lithium/core'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, AudioLines, ListChecks, Play, Plus, Search, Shuffle, Upload } from 'lucide-react'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { usePinch } from '@/hooks/useTrackpad'
import { nextTileScale, tileScale } from '@/lib/tileScale'
import { useParams, useSearchParams } from 'react-router'
import FocusBackdrop from '@/components/FocusBackdrop'
import { ItemMenuButton, queueActions } from '@/components/ItemMenu'
import LibraryCollections from '@/components/collections/LibraryCollections'
import JumpBar from '@/components/JumpBar'
import LibraryLanguages from '@/components/LibraryLanguages'
import PosterTile, { PosterTileSkeleton } from '@/components/PosterTile'
import SelectionBar from '@/components/SelectionBar'
import MadeForYou from '@/components/radio/MadeForYou'
import StationDialog from '@/components/radio/StationDialog'
import StationTile from '@/components/radio/StationTile'
import { ServerDownState } from '@/components/ServerDown'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { RATING_SOURCES, ratingSource } from '@/lib/ratingPrefs'
import { type Group, groupAt, marks } from '@/lib/jumpBar'
import { type LibraryView, naturalOrder, parseView, SORTS, type Sort, savedView, saveView, viewParams, viewQuery } from '@/lib/librarySort'
import { unreachable } from '@/lib/offline/progress'
import { canImport, openImport } from '@/lib/mediaImport'
import { playableOf, playNow, startRadio, toEntries } from '@/lib/queue'
import { useComeback, useReachable } from '@/lib/reachability'
import { useKeep, useSaved } from '@/lib/pageMemory'
import { SelectionContext, useSelection } from '@/lib/selection'
import { api } from '@/lib/servers'
import { useAdministered } from '@/lib/session'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

const PAGE = 120

type LibraryMemory = {
  library: Schemas['Library'] | null
  items: (Schemas['Item'] | undefined)[]
  total: number
  query: string
  genres: Schemas['Count'][]
  index: Group[]
  loadedFor: string
}

export default function Page() {
  const params = useParams()
  const id = Number(params.id)
  const server = decodeURIComponent(params.server ?? '')
  const down = !useReachable(server)
  // Opens again when its server answers again.
  const back = useComeback([server])
  // Back to a library: its titles as they were loaded and its search, without starting over.
  const saved = useSaved<LibraryMemory>('library')
  const [library, setLibrary] = useState<Schemas['Library'] | null>(saved?.library ?? null)
  /** One entry per title in the list; `undefined` until its page has loaded. */
  const [items, setItems] = useState<(Schemas['Item'] | undefined)[]>(saved?.items ?? [])
  const [total, setTotal] = useState(saved?.total ?? 0)
  const [query, setQuery] = useState(saved?.query ?? '')
  const [debounced, setDebounced] = useState(saved?.query ?? '')
  const [loading, setLoading] = useState(!saved)
  const [notFound, setNotFound] = useState(false)
  const [genres, setGenres] = useState<Schemas['Count'][]>(saved?.genres ?? [])
  const [searchParams, setSearchParams] = useSearchParams()
  const ref = `${server}:${id}`
  const radio = library?.kind === 'radio'
  // Music and radio aren't "watched": no Unwatched filter there.
  const music = library?.kind === 'music' || radio
  // Rotten Tomatoes scores movies and shows only.
  const scored = library?.kind === 'movies' || library?.kind === 'shows'
  const asked = parseView(searchParams, savedView(ref))
  const view = {
    ...asked,
    ...(music && { unwatched: false }),
    ...(!scored && { fresh: false, ...(asked.sort === 'rotten_tomatoes' && { sort: 'title' as const, order: 'asc' as const }) }),
  }
  // Admins of a streaming library can list its titles without a release (address only, not saved).
  const admin = useAdministered().some((s) => s.key === server)
  const streaming = library?.source === 'indexers'
  const unavailable = admin && streaming && searchParams.get('unavailable') === '1'
  const source = ratingSource.use()
  const viewKey = JSON.stringify(view) + unavailable + source
  const filtered = view.unwatched || view.fresh || !!view.genre
  /** Radio: the station dialog, to add stations or make a radio (`null`, on `tab`), or edit a station or a radio. */
  const [stationDialog, setStationDialog] = useState<{ station: Schemas['Item'] | null; tab?: 'radio' } | null>(null)
  const shownItems = items.filter((item): item is Schemas['Item'] => !!item)
  const selection = useSelection(shownItems.map((item) => ({ server, item })))
  const stations = shownItems.filter((item) => item.kind === 'station')
  const mixes = shownItems.length - stations.length
  /** Plays a station, the loaded stations around it (next and previous move between them), or a radio. */
  const playTile = (item: Schemas['Item']) => (item.kind === 'mix' ? startRadio(server, { mix: item.id }, item.title) : playNow(toEntries(server, stations), stations.indexOf(item)))
  async function removeStation(station: Schemas['Item']) {
    try {
      await unwrap(station.kind === 'mix' ? api(server).DELETE('/api/v1/mixes/{id}', { params: { path: { id: station.id } } }) : api(server).DELETE('/api/v1/stations/{id}', { params: { path: { id: station.id } } }))
      toast(`${station.title} removed`)
      void load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  /** Changes the view: kept in the address (Back and links keep it) and remembered for this library. */
  function setView(change: Partial<LibraryView>) {
    const next = { ...view, ...change }
    saveView(ref, next)
    setSearchParams(viewParams(next), { replace: true })
  }
  const { featured, featuredServer, feature } = useFocusArtwork()

  useTitle(`${library?.name ?? 'Library'} · Lithium`)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 250)
    return () => clearTimeout(timer)
  }, [query])

  /** Bumped by every fresh load, so a page that arrives for an older view or search is dropped. */
  const generation = useRef(0)
  /** Pages asked for in the current generation. */
  const requested = useRef(new Set<number>())
  const [index, setIndex] = useState<Group[]>(saved?.index ?? [])
  const [current, setCurrent] = useState<string | null>(null)
  /** A jump waiting for its page: the position to focus once its title is there. */
  const [pendingFocus, setPendingFocus] = useState<number | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  // A pinch on the grid makes its tiles bigger or smaller, remembered for this library on this device.
  const scaleKey = `lithium-tile-scale:${server}:${id}`
  const [scale, setScale] = useState(() => tileScale(localStorage.getItem(scaleKey)))
  usePinch(grid, (way) => {
    const next = nextTileScale(scale, way)
    setScale(next)
    localStorage.setItem(scaleKey, String(next))
  })

  /** Loads page `n` (120 titles) of the current list into its place; `fresh` replaces the whole list. */
  async function loadPage(n: number, mine = generation.current, fresh = false) {
    if (requested.current.has(n)) return
    requested.current.add(n)
    try {
      const page = await unwrap(
        api(server).GET('/api/v1/libraries/{id}/items', {
          params: { path: { id }, query: { q: debounced || undefined, limit: PAGE, offset: n * PAGE, ...viewQuery(view, source), unavailable: unavailable || undefined } },
        }),
      )
      if (mine !== generation.current) return
      setTotal(page.total)
      setItems((list) => {
        const next = !fresh && list.length === page.total ? [...list] : Array.from({ length: page.total }, (_, i) => (fresh ? undefined : list[i]))
        page.items.forEach((item, i) => (next[n * PAGE + i] = item))
        return next
      })
    } catch (e) {
      requested.current.delete(n)
      throw e
    }
  }

  /** Starts the list over (new library, view or search): its first page and its jump bar groups. */
  async function load() {
    const mine = ++generation.current
    requested.current = new Set()
    setLoading(true)
    // The current titles stay on screen until the new first page replaces them.
    void unwrap(api(server).GET('/api/v1/libraries/{id}/items/index', { params: { path: { id }, query: { q: debounced || undefined, ...viewQuery(view, source), unavailable: unavailable || undefined } } })).then(
      (groups) => mine === generation.current && setIndex(groups),
      () => setIndex([]),
    )
    try {
      await loadPage(0, mine, true)
    } finally {
      if (mine === generation.current) setLoading(false)
    }
  }

  // Pages load as their first cell comes near the screen (scrolling, a D-pad, or a jump).
  useEffect(() => {
    const container = grid.current
    if (!container) return
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((entry) => entry.isIntersecting && void loadPage(Number((entry.target as HTMLElement).dataset.loadPage))),
      { rootMargin: '800px 0px' },
    )
    container.querySelectorAll<HTMLElement>('[data-load-page]').forEach((cell) => observer.observe(cell))
    return () => observer.disconnect()
  }, [items])

  // The jump bar follows the group of the top row in view, read at its last title: a group that
  // starts mid-row (where a jump lands) is the one shown.
  useEffect(() => {
    let frame = 0
    const follow = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const box = grid.current?.getBoundingClientRect()
        if (!box) return
        // Below the scroll padding (the header over the page), where a jump puts its row.
        const top = Math.max(box.top, parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0)
        const cells = grid.current!.querySelectorAll<HTMLElement>('[data-index]')
        const columns = Math.max(1, getComputedStyle(grid.current!).gridTemplateColumns.split(' ').length)
        // Binary search for the first row still in view (rows are in order), then its last cell.
        let low = 0
        let high = Math.max(0, Math.ceil(cells.length / columns) - 1)
        while (low < high) {
          const middle = (low + high) >> 1
          if (cells[middle * columns]!.getBoundingClientRect().bottom <= top) low = middle + 1
          else high = middle
        }
        const cell = cells[Math.min(cells.length - 1, low * columns + columns - 1)]
        if (cell) setCurrent(groupAt(index, Number(cell.dataset.index)))
      })
    }
    follow()
    window.addEventListener('scroll', follow, { passive: true })
    return () => {
      window.removeEventListener('scroll', follow)
      cancelAnimationFrame(frame)
    }
  }, [index, items.length])

  /** Brings the title at `offset` into view, loads its page if needed, and focuses it. */
  function jump(offset: number) {
    grid.current?.querySelector(`[data-index="${offset}"]`)?.scrollIntoView({ block: 'start' })
    void loadPage(Math.floor(offset / PAGE))
    setPendingFocus(offset)
  }
  useEffect(() => {
    if (pendingFocus === null || !items[pendingFocus]) return
    grid.current?.querySelector<HTMLElement>(`[data-index="${pendingFocus}"] a`)?.focus({ preventScroll: true })
    setPendingFocus(null)
  }, [pendingFocus, items])

  async function open() {
    setNotFound(false)
    try {
      setLibrary(await unwrap(api(server).GET('/api/v1/libraries/{id}', { params: { path: { id } } })))
      void unwrap(api(server).GET('/api/v1/libraries/{id}/genres', { params: { path: { id } } })).then(setGenres, () => setGenres([]))
      await load()
    } catch (e) {
      if ((e as ApiError).status === 404) setNotFound(true)
      // Its server doesn't answer: the page says so (`down`).
      else if (!unreachable(e)) throw e
    }
  }

  // Once per library (and when its server is back): a phone's page kept under another, shown
  // again, keeps its titles and where they were loaded rather than starting its list over.
  const opened = useRef(saved?.loadedFor === debounced + viewKey ? `${server}/${id}/${back}` : '')
  useEffect(() => {
    if (opened.current === `${server}/${id}/${back}`) return
    opened.current = `${server}/${id}/${back}`
    void open()
  }, [server, id, back])

  // A new search or view reloads from the first page; the first load comes from `open`.
  const loaded = useRef(debounced + viewKey)
  useKeep<LibraryMemory>('library', { library, items, total, query, genres, index, loadedFor: loaded.current })
  useEffect(() => {
    if (debounced + viewKey === loaded.current) return
    loaded.current = debounced + viewKey
    void load()
  }, [debounced, viewKey])

  // Updates arrive in bursts (a new library sends hundreds): reload once things settle.
  const refresh = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(refresh.current), [])
  useEvents((event) => {
    // New posters and info, or a finished scan (a library opened mid-scan fills in when it ends).
    const finished = event.type === 'library.scan' && event.data.state === 'finished'
    if ((event.type !== 'metadata.updated' && !finished) || event.server !== server || event.data.library_id !== id || query) return
    clearTimeout(refresh.current)
    refresh.current = setTimeout(() => void load(), 1500)
  })

  if (down && !library) return <ServerDownState server={server} what="This library" />
  if (notFound)
    return (
      <div className="rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">This library isn’t available</h1>
        <p className="mt-2 text-muted-foreground">It may have been removed, or it isn’t shared with you.</p>
      </div>
    )

  return (
    <div className="flex flex-col gap-10">
      <FocusBackdrop item={featured} server={featuredServer} />
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="w-full sm:w-auto">
          <h1 className="text-3xl font-semibold tracking-tight">{library?.name ?? <span aria-label="Loading" className="inline-block h-8 w-40 animate-pulse rounded-md bg-foreground/10 align-middle" />}</h1>
          <p className="mt-2 text-muted-foreground">
            {[
              radio && !query && !filtered && mixes
                ? [stations.length && `${stations.length} ${stations.length === 1 ? 'station' : 'stations'}`, `${mixes} ${mixes === 1 ? 'radio' : 'radios'}`].filter(Boolean).join(' · ')
                : `${total.toLocaleString('en-US')} ${query || filtered ? 'found' : radio ? (total === 1 ? 'station' : 'stations') : 'items'}`,
              view.genre,
              view.unwatched && 'Unwatched',
              view.fresh && 'Fresh',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {radio && admin && (
            <div className="mt-5 flex gap-3">
              <Button size="lg" data-arrival={!total || undefined} onClick={() => setStationDialog({ station: null })}>
                <Plus /> Add stations
              </Button>
              <Button size="lg" variant="secondary" onClick={() => setStationDialog({ station: null, tab: 'radio' })}>
                <AudioLines /> Make a radio
              </Button>
            </div>
          )}
          {(library?.kind === 'music' || library?.kind === 'other') && total > 0 && (
            <div className="mt-5 flex gap-3">
              <Button size="lg" className="flex-1 sm:flex-none" onClick={() => void playableOf(server, { library: id }).then((entries) => playNow(entries))}>
                <Play className="fill-current" /> Play
              </Button>
              <Button size="lg" variant="secondary" className="flex-1 sm:flex-none" onClick={() => void playableOf(server, { library: id }, true).then((entries) => playNow(entries))}>
                <Shuffle /> Shuffle
              </Button>
              <ItemMenuButton size="lg" label={`More for ${library.name}`} actions={queueActions((shuffle) => playableOf(server, { library: id }, shuffle)).slice(1)} />
            </div>
          )}
        </div>
        <div className="flex w-full flex-wrap items-center gap-3 lg:w-auto lg:justify-end">
          <Select value={view.sort} onValueChange={(sort) => setView({ sort: sort as Sort, order: naturalOrder(sort as Sort) })}>
            <SelectTrigger className="min-w-44 flex-1 data-[size=default]:h-11 lg:flex-none" aria-label="Sort by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORTS.filter((s) => scored || s.value !== 'rotten_tomatoes').map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {music && s.value === 'played' ? 'Recently played' : s.value === 'rating' && source !== 'best' ? `Rating (${RATING_SOURCES.find((r) => r.value === source)?.label})` : s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="secondary"
            size="icon-lg"
            className="size-11"
            aria-label={view.order === 'asc' ? 'Ascending' : 'Descending'}
            title={view.order === 'asc' ? 'Ascending' : 'Descending'}
            onClick={() => setView({ order: view.order === 'asc' ? 'desc' : 'asc' })}
          >
            {view.order === 'asc' ? <ArrowUpNarrowWide /> : <ArrowDownWideNarrow />}
          </Button>
          {!music && (
            <Button
              variant="secondary"
              size="lg"
              aria-pressed={view.unwatched}
              className={cn('h-11 text-sm', view.unwatched && 'bg-primary text-primary-foreground hover:bg-primary/90')}
              onClick={() => setView({ unwatched: !view.unwatched })}
            >
              Unwatched
            </Button>
          )}
          {scored && (
            <Button
              variant="secondary"
              size="lg"
              aria-pressed={view.fresh}
              title="Rotten Tomatoes 60% or more"
              className={cn('h-11 text-sm', view.fresh && 'bg-primary text-primary-foreground hover:bg-primary/90')}
              onClick={() => setView({ fresh: !view.fresh })}
            >
              Fresh only
            </Button>
          )}
          {streaming && library && <LibraryLanguages server={server} id={id} offered={library.languages} onChange={() => void load()} />}
          {admin && streaming && (
            <Button
              variant="secondary"
              size="lg"
              aria-pressed={unavailable}
              className={cn('h-11 text-sm', unavailable && 'bg-primary text-primary-foreground hover:bg-primary/90')}
              onClick={() => {
                const next = new URLSearchParams(searchParams)
                if (unavailable) next.delete('unavailable')
                else next.set('unavailable', '1')
                setSearchParams(next, { replace: true })
              }}
            >
              Not available
            </Button>
          )}
          {genres.length > 0 && (
            <Select value={view.genre || 'all'} onValueChange={(genre) => setView({ genre: genre === 'all' ? '' : genre })}>
              <SelectTrigger className="min-w-40 flex-1 data-[size=default]:h-11 lg:flex-none" aria-label="Genre">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All genres</SelectItem>
                {genres.map((g) => (
                  <SelectItem key={g.label} value={g.label}>
                    {g.label} ({g.count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        {admin && !radio && !streaming && library && canImport() && (
          <Button variant="secondary" className="h-11" onClick={() => openImport(server, id)}>
            <Upload /> Import media
          </Button>
        )}
        {!radio && total > 0 && (
          <Button variant="secondary" className="h-11" aria-pressed={selection.selecting} onClick={selection.selecting ? selection.stop : selection.start}>
            <ListChecks /> {selection.selecting ? 'Done' : 'Select'}
          </Button>
        )}
        <label className="relative w-full sm:w-64">
          <span className="sr-only">Search {library?.name}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder={`Search ${library?.name ?? ''}`} className="h-11 pl-10" />
        </label>
        </div>
      </header>

      {radio && <MadeForYou server={server} library={id} admin={admin} onSaved={() => void load()} onFeature={feature} />}
      {library && ['movies', 'shows', 'other'].includes(library.kind) && !query && !filtered && <LibraryCollections server={server} library={id} kind={library.kind} admin={admin} />}
      {/* Clips (16:9 frames) get tiles half again as wide as posters. */}
      <SelectionContext.Provider value={radio ? null : selection}>
      <div
        ref={grid}
        style={{ '--tile': scale } as CSSProperties}
        className={cn('grid gap-x-6 gap-y-10', library?.kind === 'other' ? 'grid-cols-[repeat(auto-fill,minmax(calc(14.25rem*var(--tile)),1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(calc(9.5rem*var(--tile)),1fr))]')}
      >
        {items.map((item, i) =>
          item ? (
            <div key={item.id} data-index={i}>
              {radio ? (
                <StationTile
                  station={item}
                  server={server}
                  onPlay={() => playTile(item)}
                  onEdit={admin ? () => setStationDialog({ station: item }) : undefined}
                  onRemove={admin ? () => void removeStation(item) : undefined}
                  onFeature={feature}
                />
              ) : (
                <PosterTile item={item} server={server} onFeature={feature} />
              )}
            </div>
          ) : (
            // Same size as a tile; the first of each unloaded page loads it when near the screen. Still, not
            // pulsing: a large library has hundreds of these, each animating every frame.
            <div key={`cell-${i}`} data-index={i} data-load-page={i % PAGE === 0 ? i / PAGE : undefined} className="flex flex-col gap-3" aria-hidden="true">
              <div className={cn('rounded-lg bg-foreground/10', music ? 'aspect-square' : 'aspect-[2/3]')} />
              <div className="h-11" />
            </div>
          ),
        )}
        {loading && !items.length && Array.from({ length: 12 }, (_, n) => <PosterTileSkeleton key={`loading-${n}`} shape={music ? 'aspect-square' : 'aspect-[2/3]'} />)}
      </div>
      </SelectionContext.Provider>
      <SelectionBar selection={selection} />
      <JumpBar marks={marks(index, view.sort, view.order)} current={current} onJump={jump} />
      {stationDialog && (
        <StationDialog
          // A new dialog for each station: the form starts from it.
          key={stationDialog.station?.id ?? `new-${stationDialog.tab ?? ''}`}
          server={server}
          library={id}
          stations={stations}
          station={stationDialog.station?.kind === 'station' ? stationDialog.station : null}
          mix={stationDialog.station?.kind === 'mix' ? stationDialog.station : null}
          tab={stationDialog.tab}
          open
          onOpenChange={(open) => !open && setStationDialog(null)}
          onSaved={() => void load()}
        />
      )}
      {!loading && !total && (
        <div className="flex flex-col items-start gap-4">
          <p className="text-muted-foreground">
            {query
              ? `Nothing in ${library?.name} matches “${query}”.`
              : filtered
                ? 'Nothing here matches these filters.'
                : radio
                  ? admin
                    ? 'No stations yet. Add some from the station directory, or by their address.'
                    : 'No stations yet.'
                  : 'Nothing here yet. Lithium adds items as it finds them.'}
          </p>
          {filtered && (
            <Button variant="secondary" onClick={() => setView({ unwatched: false, fresh: false, genre: '' })}>
              Clear filters
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
