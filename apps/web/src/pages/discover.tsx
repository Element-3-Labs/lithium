import { Search, Star, X } from 'lucide-react'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import FocusBackdrop from '@/components/FocusBackdrop'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { TileGrid, Tiles, useMaxAge } from '@/components/DiscoverGrid'
import DiscoverTile from '@/components/DiscoverTile'
import LoadMore from '@/components/LoadMore'
import Row from '@/components/Row'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useTitle } from '@/lib/head'
import type { Found } from '@/lib/discover/cache'
import { minRating as storedMinRating, setMinRating } from '@/lib/discover/minRating'
import { type DiscoverKind, type DiscoverRow, discoverRows, MIN_RATINGS } from '@/lib/discover/rows'
import { searchTitles } from '@/lib/discover/search'
import { seedsFrom, useTileStatus } from '@/lib/discover/servers'
import { genres as tmdbGenres, useTmdb } from '@/lib/discover/tmdb'
import { Link } from '@/lib/nav'
import { useServers } from '@/lib/servers'
import { cn } from '@/lib/utils'

type Kind = DiscoverKind
type Genre = { id: number; name: string }

const KINDS: { value: Kind; label: string }[] = [
  { value: 'movie', label: 'Movies' },
  { value: 'show', label: 'Shows' },
  { value: 'music', label: 'Music' },
]
const pill = 'rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
const pillOn = 'bg-surface-raised font-medium text-foreground'
const link = 'text-sm text-muted-foreground hover:text-foreground'
const PLACEHOLDER: Record<Kind, string> = { movie: 'Search movies', show: 'Search shows', music: 'Search albums and artists' }

/** Trending, best rated, new and recommended movies, shows and music, from the providers; or a search of them. */
export default function Page() {
  useTitle('Discover · Lithium')
  const servers = useServers()
  const { featured, featuredServer, featuredImage, featureTitle } = useFocusArtwork()
  const keys = servers.map((s) => s.key).join(' ')
  const [params, setParams] = useSearchParams()
  const kind = (KINDS.find((k) => k.value === params.get('kind'))?.value ?? 'movie') as Kind
  const genre = kind !== 'music' && params.get('genre') ? Number(params.get('genre')) : undefined
  const query = params.get('q')?.trim() ?? ''
  const [typed, setTyped] = useState(query)
  const [result, setResult] = useState<{ rows: DiscoverRow[]; needsKey: boolean } | undefined>(undefined)
  const [found, setFound] = useState<Found[] | undefined>(undefined)
  const [genres, setGenres] = useState<Genre[]>([])
  const tmdb = useTmdb()
  const maxAge = useMaxAge()
  const minRating = storedMinRating.use()

  useEffect(() => {
    if (query) return
    let live = true
    setResult(undefined)
    void (async () => {
      const seeds = await seedsFrom(keys.split(' ').filter(Boolean))
      const rows = await discoverRows(kind, { genre, maxAge, seeds, minRating })
      if (live) setResult(rows)
    })()
    return () => {
      live = false
    }
  }, [keys, kind, genre, maxAge, minRating, query])

  const [more, setMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  // The search the results are for, and its last page loaded.
  const searched = useRef({ key: '', page: 1 })
  useEffect(() => {
    if (!query) return setFound(undefined)
    let live = true
    searched.current = { key: `${kind} ${maxAge} ${query}`, page: 1 }
    setFound(undefined)
    setMore(false)
    setMoreFailed(false)
    searchTitles(kind, query, maxAge)
      .catch(() => ({ items: [], more: false }))
      .then((first) => {
        if (!live) return
        setFound(first.items)
        setMore(first.more)
      })
    return () => {
      live = false
    }
  }, [kind, query, maxAge])

  async function searchMore() {
    const { key, page } = searched.current
    setLoadingMore(true)
    setMoreFailed(false)
    try {
      const next = await searchTitles(kind, query, maxAge, page + 1)
      if (searched.current.key !== key) return
      searched.current.page = page + 1
      // Pages can repeat a title; keep its first place.
      setFound((current) => [...(current ?? []), ...next.items.filter((t) => !current?.some((c) => c.ref === t.ref))])
      setMore(next.more)
    } catch {
      if (searched.current.key === key) setMoreFailed(true)
    } finally {
      setLoadingMore(false)
    }
  }

  useEffect(() => {
    let live = true
    if (kind !== 'music' && tmdb) {
      tmdbGenres(kind === 'movie' ? 'movie' : 'tv')
        .then((g) => live && setGenres(g))
        .catch(() => live && setGenres([]))
    } else setGenres([])
    return () => {
      live = false
    }
  }, [kind, tmdb])

  // Typing searches once the person pauses.
  useEffect(() => {
    if (typed.trim() === query) return
    const timer = setTimeout(() => choose({ q: typed.trim() }), 400)
    return () => clearTimeout(timer)
  }, [typed])

  function choose(next: { kind?: Kind; genre?: number; q?: string }) {
    const search = new URLSearchParams({ kind: next.kind ?? kind })
    if (next.genre !== undefined) search.set('genre', String(next.genre))
    const q = next.q ?? query
    if (q) search.set('q', q)
    setParams(search, { replace: true })
  }

  const titles = query ? (found ?? []) : (result?.rows ?? []).flatMap((r) => r.items)
  const { status, missing, checked } = useTileStatus(titles)
  // "For you" waits for the servers' answer rather than briefly showing titles that are here.
  const waiting = result === undefined || (!checked && result.rows.some((r) => r.forYou))
  const rows = (result?.rows ?? []).map((r) => (r.forYou ? { ...r, items: r.items.filter(missing) } : r)).filter((r) => r.items.length)
  const needsKey = !!result?.needsKey
  const rowLink = (row: string) => `/discover/${row}?${new URLSearchParams({ kind, ...(genre !== undefined ? { genre: String(genre) } : {}) })}`

  return (
    <div className="flex flex-col gap-10">
      <FocusBackdrop item={featured} server={featuredServer} image={featuredImage} />
      <header className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">Discover</h1>
          <p className="max-w-2xl text-muted-foreground">What’s popular, best rated and new. Open a title to watch it, or to ask for it when it isn’t here.</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <nav aria-label="Kind" className="flex flex-wrap gap-2">
            {KINDS.map((k) => (
              <button key={k.value} type="button" className={cn(pill, k.value === kind && pillOn)} aria-pressed={k.value === kind} onClick={() => choose({ kind: k.value })}>
                {k.label}
              </button>
            ))}
          </nav>
          <form
            role="search"
            className="relative w-full max-w-md"
            onSubmit={(e) => {
              e.preventDefault()
              choose({ q: typed.trim() })
            }}
          >
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label={PLACEHOLDER[kind]} placeholder={PLACEHOLDER[kind]} className="h-11 pr-11 pl-9 [&::-webkit-search-cancel-button]:hidden" />
            {typed && (
              <button
                type="button"
                aria-label="Clear search"
                className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setTyped('')
                  choose({ q: '' })
                }}
              >
                <X className="size-4" />
              </button>
            )}
          </form>
        </div>
        {!query && genres.length > 0 && (
          <nav aria-label="Genre" className="flex flex-wrap gap-2">
            <button type="button" className={cn(pill, genre === undefined && pillOn)} aria-pressed={genre === undefined} onClick={() => choose({})}>
              All genres
            </button>
            {genres.map((g) => (
              <button key={g.id} type="button" className={cn(pill, g.id === genre && pillOn)} aria-pressed={g.id === genre} onClick={() => choose({ genre: g.id })}>
                {g.name}
              </button>
            ))}
          </nav>
        )}
        {!query && kind !== 'music' && (
          <nav aria-label="Minimum rating" className="flex flex-wrap gap-2">
            <button type="button" className={cn(pill, minRating === undefined && pillOn)} aria-pressed={minRating === undefined} onClick={() => setMinRating(undefined)}>
              Any rating
            </button>
            {MIN_RATINGS.map((r) => (
              <button key={r} type="button" className={cn(pill, 'inline-flex items-center gap-1.5', r === minRating && pillOn)} aria-pressed={r === minRating} onClick={() => setMinRating(r)}>
                <Star aria-hidden className="size-3.5 fill-current text-warning" />
                {r}+
              </button>
            ))}
          </nav>
        )}
      </header>

      {query ? (
        <section aria-labelledby="results" aria-live="polite" aria-busy={found === undefined} className="flex flex-col gap-6">
          <h2 id="results" className="text-xl font-semibold">
            Results for “{query}”
          </h2>
          {found === undefined ? (
            <Tiles />
          ) : found.length ? (
            <>
              <TileGrid titles={found} status={status} onFeature={featureTitle} />
              <LoadMore more={more} loading={loadingMore} failed={moreFailed} onMore={() => void searchMore()} />
            </>
          ) : (
            <p className="text-muted-foreground">
              {kind === 'movie' && !tmdb ? 'Searching movies needs a TMDB key: add one in your server’s settings, under Posters and info.' : 'Nothing found. Try the original title, or fewer words.'}
            </p>
          )}
        </section>
      ) : (
        <div aria-live="polite" aria-busy={waiting} className="flex flex-col gap-12">
          {waiting ? (
            [1, 2, 3].map((n) => (
              <div key={n} className="flex flex-col gap-4">
                <Skeleton className="h-7 w-48" />
                <Tiles row />
              </div>
            ))
          ) : (
            <>
              {needsKey && (
                <div className="max-w-2xl rounded-xl bg-surface p-6">
                  <p className="font-medium">{kind === 'movie' ? 'Movies need a TMDB key.' : 'More shows need a TMDB key.'}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Add a TMDB key in your server’s settings, under Posters and info (or ask the person who runs it){kind === 'show' ? '. Until then, shows come from TVmaze’s schedule' : ''}.
                  </p>
                </div>
              )}
              {rows.map((row) => (
                <Row
                  key={row.id}
                  id={`row-${row.id}`}
                  title={row.title}
                  tiles={row.items.map((t) => (
                    <DiscoverTile key={t.ref} title={t} {...status(t)} onFeature={featureTitle} />
                  ))}
                  more={
                    <Link to={rowLink(row.id)} className={link} aria-label={`Show all: ${row.title}`}>
                      Show all
                    </Link>
                  }
                />
              ))}
              {!rows.length && !(needsKey && kind === 'movie') && (
                <p className="text-muted-foreground">{minRating !== undefined && kind !== 'music' ? `Nothing rated ${minRating} or more here. Try a lower minimum.` : 'Nothing to show right now. The providers may be out of reach; try again later.'}</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
