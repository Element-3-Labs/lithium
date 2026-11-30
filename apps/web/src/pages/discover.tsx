import type { Schemas } from '@lithium/api-client'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import DiscoverTile from '@/components/DiscoverTile'
import Row from '@/components/Row'
import { Skeleton } from '@/components/ui/skeleton'
import { useTitle } from '@/lib/head'
import type { Found } from '@/lib/discover/cache'
import { type DiscoverKind, type DiscoverRow, discoverRows } from '@/lib/discover/rows'
import { hereOn, requestKey, requestsOn, seedsFrom } from '@/lib/discover/servers'
import { genres as tmdbGenres, tmdbKey } from '@/lib/discover/tmdb'
import { canRequest } from '@/lib/requests'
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

/** Trending, best rated, new and recommended movies, shows and music, from the providers. */
export default function Page() {
  useTitle('Discover · Lithium')
  const servers = useServers()
  const keys = servers.map((s) => s.key).join(' ')
  const [params, setParams] = useSearchParams()
  const kind = (KINDS.find((k) => k.value === params.get('kind'))?.value ?? 'movie') as Kind
  const genre = kind !== 'music' && params.get('genre') ? Number(params.get('genre')) : undefined
  const [result, setResult] = useState<{ rows: DiscoverRow[]; needsKey: boolean } | undefined>(undefined)
  const [here, setHere] = useState<Set<string>>(new Set())
  const [requests, setRequests] = useState<Map<string, Schemas['TitleRequest']>>(new Map())
  const [genres, setGenres] = useState<Genre[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  // A kids profile anywhere limits Discover to its age.
  const ages = servers.map((s) => s.user?.max_age).filter((a): a is number => a != null)
  const maxAge = ages.length ? Math.min(...ages) : null

  useEffect(() => {
    let live = true
    const list = keys.split(' ').filter(Boolean)
    setResult(undefined)
    setExpanded(new Set())
    setHere(new Set())
    void (async () => {
      const seeds = await seedsFrom(list)
      const found = await discoverRows(kind, { genre, maxAge, seeds })
      if (!live) return
      setResult(found)
      const titles = found.rows.flatMap((r) => r.items)
      const asker = servers.find(canRequest)?.key
      const [inLibraries, asked] = await Promise.all([hereOn(list, titles), asker ? requestsOn(asker) : new Map<string, Schemas['TitleRequest']>()])
      if (!live) return
      setHere(inLibraries)
      setRequests(asked)
    })()
    if (kind !== 'music' && tmdbKey()) {
      tmdbGenres(kind === 'movie' ? 'movie' : 'tv')
        .then((g) => live && setGenres(g))
        .catch(() => live && setGenres([]))
    } else setGenres([])
    return () => {
      live = false
    }
  }, [keys, kind, genre, maxAge])

  const choose = (next: { kind?: Kind; genre?: number }) => {
    const query = new URLSearchParams({ kind: next.kind ?? kind })
    if (next.genre !== undefined) query.set('genre', String(next.genre))
    setParams(query, { replace: true })
  }
  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  // "For you" leaves out what's here.
  const rows = (result?.rows ?? []).map((r) => (r.forYou ? { ...r, items: r.items.filter((t) => !here.has(t.ref)) } : r)).filter((r) => r.items.length)
  const needsKey = !!result?.needsKey
  const status = (t: Found) => {
    const key = requestKey(t)
    return { here: here.has(t.ref), request: key ? requests.get(key)?.state : undefined }
  }

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">Discover</h1>
          <p className="max-w-2xl text-muted-foreground">What’s popular, best rated and new. Open a title to watch it, or to ask for it when it isn’t here.</p>
        </div>
        <nav aria-label="Kind" className="flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <button key={k.value} type="button" className={cn(pill, k.value === kind && pillOn)} aria-pressed={k.value === kind} onClick={() => choose({ kind: k.value })}>
              {k.label}
            </button>
          ))}
        </nav>
        {genres.length > 0 && (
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
      </header>

      <div aria-live="polite" aria-busy={result === undefined} className="flex flex-col gap-12">
        {result === undefined ? (
          [1, 2, 3].map((n) => (
            <div key={n} className="flex flex-col gap-4">
              <Skeleton className="h-7 w-48" />
              <div className="flex gap-6 overflow-hidden">
                {[1, 2, 3, 4, 5, 6].map((m) => (
                  <Skeleton key={m} className="aspect-[2/3] w-40 flex-none rounded-lg" />
                ))}
              </div>
            </div>
          ))
        ) : (
          <>
            {needsKey && (
              <div className="max-w-2xl rounded-xl bg-surface p-6">
                <p className="font-medium">{kind === 'movie' ? 'Movies need a TMDB key in this app.' : 'More shows need a TMDB key in this app.'}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  This build of Lithium was made without one{kind === 'show' ? ', so shows come from TVmaze’s schedule' : ''}.
                </p>
              </div>
            )}
            {rows.map((row) => (
              <Row
                key={row.id}
                id={`row-${row.id}`}
                title={row.title}
                expanded={expanded.has(row.id)}
                tiles={row.items.map((t) => (
                  <DiscoverTile key={t.ref} title={t} {...status(t)} />
                ))}
                more={
                  row.items.length > 6 && (
                    <button type="button" className={link} onClick={() => toggle(row.id)}>
                      {expanded.has(row.id) ? 'Show less' : 'Show all'}
                    </button>
                  )
                }
              />
            ))}
            {!rows.length && !(needsKey && kind === 'movie') && (
              <p className="text-muted-foreground">Nothing to show right now. The providers may be out of reach; try again later.</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
