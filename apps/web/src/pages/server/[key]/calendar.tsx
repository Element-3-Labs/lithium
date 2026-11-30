import type { Schemas } from '@lithium/api-client'
import { addDays, episodeCode, isoDay, providerImage, unwrap, weekStart } from '@lithium/core'
import { ChevronLeft, ChevronRight, Film, Plus, Tv } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import WantedAddDialog from '@/components/WantedAddDialog'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'

const RELEASE: Record<string, string> = { cinema: 'In cinemas', digital: 'Digital release', physical: 'On disc' }
const STATUS: Record<Schemas['CalendarStatus'], { label: string; tone: string }> = {
  upcoming: { label: 'Coming', tone: 'text-muted-foreground' },
  available: { label: 'In your library', tone: 'text-success' },
  downloading: { label: 'Downloading', tone: 'text-info' },
  missing: { label: 'Missing', tone: 'text-warning' },
}
const pill = 'rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground'

const byDay = <T extends { date: string }>(list: T[] | null, day: string) => (list ?? []).filter((e) => e.date === day)

function localDate(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}
const dayLabel = (day: string) => localDate(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const shortDay = (day: string) => localDate(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

export default function Calendar() {
  useTitle('Calendar · Lithium')
  const [searchParams] = useSearchParams()
  const serverKey = useServerKey()
  const view = searchParams.get('view') === 'discover' ? 'discover' : 'mine'
  const kind: 'movie' | 'show' = searchParams.get('kind') === 'movie' ? 'movie' : 'show'
  const today = isoDay(new Date())
  const week = searchParams.get('week')
  const start = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? weekStart(week) : weekStart(today)
  const days = Array.from({ length: 7 }, (_, n) => addDays(start, n))
  const [mine, setMine] = useState<Schemas['CalendarEntry'][] | null>(null)
  const [discover, setDiscover] = useState<Schemas['Upcoming'][] | null>(null)
  const [error, setError] = useState('')
  const [genre, setGenre] = useState('')
  const [network, setNetwork] = useState('')
  const [adding, setAdding] = useState<Schemas['Discovered'] | null>(null)

  async function load() {
    setError('')
    const range = { from: days[0]!, to: days[6]! }
    try {
      if (view === 'mine') {
        setMine(null)
        setMine(await unwrap(api().GET('/api/v1/calendar', { params: { query: range } })))
      } else {
        setDiscover(null)
        setDiscover(await unwrap(api().GET('/api/v1/calendar/discover', { params: { query: { ...range, kind } } })))
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => {
    setGenre('')
    setNetwork('')
    void load()
  }, [view, kind, start])

  const genres = [...new Set((discover ?? []).flatMap((u) => u.genres))].sort()
  const networks = [...new Set((discover ?? []).map((u) => u.network).filter((n): n is string => !!n))].sort()
  const shown = (discover ?? []).filter((u) => (!genre || u.genres.includes(genre)) && (!network || u.network === network))
  const weekLabel = `${shortDay(days[0]!)} – ${shortDay(days[6]!)}`

  /** The current query with `query` merged in; `undefined` removes a key. */
  function to(query: Record<string, string | undefined>) {
    const next = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined) next.delete(key)
      else next.set(key, value)
    }
    return { search: `?${next}` }
  }
  function add(u: Schemas['Upcoming']) {
    setAdding({ provider_id: u.provider_id, title: u.title, year: Number(u.date.slice(0, 4)), overview: u.overview, poster_url: u.poster_url, wanted_id: u.wanted_id })
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Calendar</h2>
          <p className="mt-2 text-muted-foreground">{view === 'mine' ? 'What’s coming for the movies and shows you want.' : 'New movies and episodes coming out, to add to your list.'}</p>
        </div>
        <nav aria-label="Week" className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon" aria-label="Previous week">
            <Link to={to({ week: addDays(start, -7) })}>
              <ChevronLeft />
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm" disabled={start === weekStart(today)}>
            <Link to={to({ week: undefined })}>This week</Link>
          </Button>
          <Button asChild variant="ghost" size="icon" aria-label="Next week">
            <Link to={to({ week: addDays(start, 7) })}>
              <ChevronRight />
            </Link>
          </Button>
          <span className="ml-2 text-sm text-muted-foreground tabular-nums">{weekLabel}</span>
        </nav>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Calendar" className="flex gap-2">
          {[
            { value: 'mine', label: 'Mine' },
            { value: 'discover', label: 'Discover' },
          ].map((v) => (
            <Link key={v.value} to={to({ view: v.value === 'mine' ? undefined : v.value })} className={cn(pill, view === v.value && 'bg-surface-raised text-foreground')} aria-current={view === v.value ? 'page' : undefined}>
              {v.label}
            </Link>
          ))}
        </nav>
        {view === 'discover' && (
          <>
            <span className="mx-2 h-6 w-px bg-border" aria-hidden="true" />
            {[
              { value: 'show', label: 'Shows', icon: Tv },
              { value: 'movie', label: 'Movies', icon: Film },
            ].map((k) => (
              <Link key={k.value} to={to({ kind: k.value })} className={cn('flex items-center gap-2', pill, kind === k.value && 'bg-surface-raised text-foreground')} aria-current={kind === k.value ? 'page' : undefined}>
                <k.icon className="size-4" /> {k.label}
              </Link>
            ))}
            {genres.length > 0 && (
              <select value={genre} onChange={(e) => setGenre(e.target.value)} aria-label="Genre" className="h-9 rounded-md border bg-transparent px-3 text-sm">
                <option value="">All genres</option>
                {genres.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            )}
            {kind === 'show' && networks.length > 0 && (
              <select value={network} onChange={(e) => setNetwork(e.target.value)} aria-label="Network" className="h-9 rounded-md border bg-transparent px-3 text-sm">
                <option value="">All networks</option>
                {networks.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            )}
          </>
        )}
      </div>

      {error ? (
        <p className="text-danger" role="alert">
          {error}
        </p>
      ) : (view === 'mine' ? !mine : !discover) ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          {[1, 2, 3, 4].map((n) => <Skeleton key={n} className="h-20 rounded-xl" />)}
        </div>
      ) : view === 'mine' && !mine?.length ? (
        <p className="max-w-md text-muted-foreground">Nothing this week. Movies and shows you add to Wanted show up here when they air or come out.</p>
      ) : (
        <div className="flex flex-col gap-8">
          {(view === 'mine' ? days.filter((d) => byDay(mine, d).length) : days).map((day) => (
            <section key={day} aria-labelledby={`day-${day}`} className="flex flex-col gap-3">
              <h2 id={`day-${day}`} className={cn('text-lg font-semibold', day === today && 'text-primary')}>
                {dayLabel(day)}
                {day === today && <span className="ml-2 text-sm font-normal">Today</span>}
              </h2>
              {view === 'mine' ? (
                <ul className="flex flex-col gap-2">
                  {byDay(mine, day).map((e) => (
                    <li key={`${e.wanted_id}-${e.release}-${e.season}-${e.episode}`}>
                      <Link to={serverPath(serverKey, `/wanted/${e.wanted_id}`)} className="flex items-center gap-4 rounded-xl bg-surface p-3 pr-5 transition-colors hover:bg-surface-raised focus-visible:bg-surface-raised">
                        {e.poster_url && <img src={providerImage(e.poster_url, 92)} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-[2/3] w-10 shrink-0 rounded object-cover" />}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{e.title}</span>
                          <span className="block truncate text-sm text-muted-foreground">{e.kind === 'episode' ? `${episodeCode(e.season, e.episode)}${e.episode_title ? ` · ${e.episode_title}` : ''}` : RELEASE[e.release]}</span>
                        </span>
                        <span className={cn('shrink-0 text-sm', STATUS[e.status].tone)}>{STATUS[e.status].label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : !byDay(shown, day).length ? (
                <p className="text-sm text-muted-foreground">Nothing.</p>
              ) : (
                <ul className="grid gap-2 lg:grid-cols-2">
                  {byDay(shown, day).map((u) => {
                    const Icon = u.kind === 'movie' ? Film : Tv
                    return (
                      <li key={u.provider_id} className="flex items-center gap-4 rounded-xl bg-surface p-3 pr-4">
                        {u.poster_url ? (
                          <img src={providerImage(u.poster_url, 92)} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-[2/3] w-10 shrink-0 rounded object-cover" />
                        ) : (
                          <span className="grid aspect-[2/3] w-10 shrink-0 place-items-center rounded bg-surface-raised text-muted-foreground">
                            <Icon className="size-4" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">
                            {u.title}
                            {u.premiere && <span className="ml-2 text-xs font-normal text-primary">Premiere</span>}
                          </span>
                          <span className="block truncate text-sm text-muted-foreground">{[u.subtitle, u.network, u.genres.slice(0, 2).join(', ')].filter(Boolean).join(' · ')}</span>
                        </span>
                        {u.wanted_id ? (
                          <Button asChild variant="ghost" size="sm">
                            <Link to={serverPath(serverKey, `/wanted/${u.wanted_id}`)}>Wanted</Link>
                          </Button>
                        ) : (
                          <Button variant="secondary" size="sm" aria-label={`Add ${u.title}`} onClick={() => add(u)}>
                            <Plus /> Add
                          </Button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      <WantedAddDialog open={!!adding} onOpenChange={(v) => !v && setAdding(null)} kind={kind} preset={adding} onAdded={() => void load()} />
    </div>
  )
}
