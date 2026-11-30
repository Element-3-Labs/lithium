import type { Schemas } from '@lithium/api-client'
import { type ApiError, unwrap } from '@lithium/core'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import FocusBackdrop from '@/components/FocusBackdrop'
import PosterTile from '@/components/PosterTile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { type LibraryView, naturalOrder, parseView, SORTS, type Sort, savedView, saveView, viewParams, viewQuery } from '@/lib/librarySort'
import { api } from '@/lib/servers'
import { cn } from '@/lib/utils'

const PAGE = 120

export default function Page() {
  const params = useParams()
  const id = Number(params.id)
  const server = decodeURIComponent(params.server ?? '')
  const [library, setLibrary] = useState<Schemas['Library'] | null>(null)
  const [items, setItems] = useState<Schemas['Item'][]>([])
  const [total, setTotal] = useState(0)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [genres, setGenres] = useState<Schemas['Count'][]>([])
  const [searchParams, setSearchParams] = useSearchParams()
  const ref = `${server}:${id}`
  const view = parseView(searchParams, savedView(ref))
  const viewKey = JSON.stringify(view)
  const filtered = view.unwatched || !!view.genre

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
  /** More than one page was loaded: the end of the grid then says every title is shown. */
  const [paged, setPaged] = useState(false)

  async function load(append = false) {
    const mine = append ? generation.current : ++generation.current
    setLoading(true)
    try {
      const page = await unwrap(
        api(server).GET('/api/v1/libraries/{id}/items', {
          params: { path: { id }, query: { q: debounced || undefined, limit: PAGE, offset: append ? items.length : 0, ...viewQuery(view) } },
        }),
      )
      if (mine !== generation.current) return
      setItems((current) => (append ? [...current, ...page.items] : page.items))
      setTotal(page.total)
      setPaged(append)
    } finally {
      if (mine === generation.current) setLoading(false)
    }
  }

  // Infinite scroll: the next page loads as the end of the grid comes near (scrolling, or a
  // D-pad moving focus down there), one page at a time.
  const end = useRef<HTMLDivElement>(null)
  const more = items.length < total
  useEffect(() => {
    const marker = end.current
    if (!marker || !more || loading) return
    const observer = new IntersectionObserver((entries) => entries[0]?.isIntersecting && void load(true), { rootMargin: '800px 0px' })
    observer.observe(marker)
    return () => observer.disconnect()
  }, [more, loading, items.length])

  async function open() {
    setNotFound(false)
    try {
      setLibrary(await unwrap(api(server).GET('/api/v1/libraries/{id}', { params: { path: { id } } })))
      void unwrap(api(server).GET('/api/v1/libraries/{id}/genres', { params: { path: { id } } })).then(setGenres, () => setGenres([]))
      await load()
    } catch (e) {
      if ((e as ApiError).status === 404) setNotFound(true)
      else throw e
    }
  }

  useEffect(() => {
    void open()
  }, [server, id])

  // A new search or view reloads from the first page; the first load comes from `open`.
  const loaded = useRef(debounced + viewKey)
  useEffect(() => {
    if (debounced + viewKey === loaded.current) return
    loaded.current = debounced + viewKey
    void load()
  }, [debounced, viewKey])

  useEvents((event) => {
    if (event.type === 'metadata.updated' && event.server === server && event.data.library_id === id && !query) void load()
  })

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
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{library?.name}</h1>
          <p className="mt-2 text-muted-foreground">
            {[
              `${total.toLocaleString('en-US')} ${query || filtered ? 'found' : 'items'}`,
              view.genre,
              view.unwatched && 'Unwatched',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center justify-end gap-3 lg:w-auto">
          <Select value={view.sort} onValueChange={(sort) => setView({ sort: sort as Sort, order: naturalOrder(sort as Sort) })}>
            <SelectTrigger className="data-[size=default]:h-11 min-w-44" aria-label="Sort by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORTS.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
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
          <Button
            variant="secondary"
            size="lg"
            aria-pressed={view.unwatched}
            className={cn('h-11 text-sm', view.unwatched && 'bg-primary text-primary-foreground hover:bg-primary/90')}
            onClick={() => setView({ unwatched: !view.unwatched })}
          >
            Unwatched
          </Button>
          {genres.length > 0 && (
            <Select value={view.genre || 'all'} onValueChange={(genre) => setView({ genre: genre === 'all' ? '' : genre })}>
              <SelectTrigger className="data-[size=default]:h-11 min-w-40" aria-label="Genre">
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
        <label className="relative w-full max-w-sm">
          <span className="sr-only">Search {library?.name}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder={`Search ${library?.name ?? ''}`} className="h-11 pl-10" />
        </label>
        </div>
      </header>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10">
        {items.map((item) => (
          <PosterTile key={item.id} item={item} server={server} onFeature={feature} />
        ))}
        {loading && Array.from({ length: items.length ? 6 : 12 }, (_, n) => <Skeleton key={`loading-${n}`} className="aspect-[2/3] rounded-lg" />)}
      </div>
      {!loading && !items.length && (
        <div className="flex flex-col items-start gap-4">
          <p className="text-muted-foreground">
            {query ? `Nothing in ${library?.name} matches “${query}”.` : filtered ? 'Nothing here matches these filters.' : 'Nothing here yet. Lithium adds items as it finds them.'}
          </p>
          {filtered && (
            <Button variant="secondary" onClick={() => setView({ unwatched: false, genre: '' })}>
              Clear filters
            </Button>
          )}
        </div>
      )}
      <div ref={end} aria-hidden="true" />
      {paged && !more && <p className="self-center text-sm text-muted-foreground">All {total.toLocaleString('en-US')} titles shown</p>}
    </div>
  )
}
