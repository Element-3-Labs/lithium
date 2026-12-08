import { addDays, isoDay, weekStart } from '@lithium/core'
import { useFocusArtwork } from '@/hooks/useFocusArtwork'
import FocusBackdrop from '@/components/FocusBackdrop'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import Choice from '@/components/Choice'
import CalendarEntry from '@/components/CalendarEntry'
import { useMaxAge } from '@/components/DiscoverGrid'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { type CalendarKind, filterReleases, libraryArtists, type Release, releaseIsMine, weekReleases } from '@/lib/calendar'
import { useTileStatus } from '@/lib/discover/servers'
import { locale } from '@/lib/discover/tmdb'
import { useTitle } from '@/lib/head'
import { useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { queue } from '@/lib/queue'
import { cn } from '@/lib/utils'

const KINDS: { value: CalendarKind; label: string }[] = [
  { value: 'both', label: 'All' },
  { value: 'show', label: 'Shows' },
  { value: 'movie', label: 'Movies' },
  { value: 'music', label: 'Music' },
]
const pill = 'rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
const pillOn = 'bg-surface-raised font-medium text-foreground'
/** Slides the strip (only the strip, not the page) just enough to show a whole day. */
function revealColumn(box: HTMLElement, column: HTMLElement) {
  const style = getComputedStyle(box)
  const area = box.getBoundingClientRect()
  const [left, right] = [area.left + parseFloat(style.paddingLeft), area.right - parseFloat(style.paddingRight)]
  const r = column.getBoundingClientRect()
  if (r.left < left) box.scrollBy({ left: r.left - left })
  else if (r.right > right) box.scrollBy({ left: r.right - right })
}

/** The last "Only my libraries" choice on this device. */
const MINE_KEY = 'lithium.calendar.mine'

function savedMine(): boolean {
  try {
    return localStorage.getItem(MINE_KEY) !== '0'
  } catch {
    return true
  }
}

function localDate(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}
const dayLabel = (day: string) => localDate(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const weekday = (day: string) => localDate(day).toLocaleDateString(undefined, { weekday: 'short' })
const dayOfMonth = (day: string) => localDate(day).getDate()
const shortDay = (day: string) => localDate(day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/** Movies and episodes coming out, a week at a time: from the person's libraries, or everything. */
export default function Page() {
  const { featured, featuredServer, featuredImage, featureTitle } = useFocusArtwork()
  useTitle('Calendar · Lithium')
  const [params, setParams] = useSearchParams()
  const maxAge = useMaxAge()
  const today = isoDay(new Date())
  const week = params.get('week')
  const start = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? weekStart(week) : weekStart(today)
  const kind = KINDS.find((k) => k.value === params.get('kind'))?.value ?? 'both'
  const genre = params.get('genre') ?? ''
  const network = params.get('network') ?? ''
  // Kids profiles see only what's here: the providers' schedules have no age ratings.
  const mine = maxAge !== null || (params.get('mine') ? params.get('mine') !== '0' : savedMine())
  /** The releases of the week and kind they were loaded for: a render with another week waits for its own. */
  const [fetched, setFetched] = useState<{ releases: Release[]; needsKey: boolean; key: string } | undefined>(undefined)
  const loaded = fetched?.key === `${start} ${kind}` ? fetched : undefined
  const titles = loaded?.releases.map((r) => r.title) ?? []
  const { status, checked } = useTileStatus(titles)
  /** Albums are "mine" by artist: a new album is never in a library yet. */
  const { libraries } = useLibraries()
  const [artists, setArtists] = useState<{ key: string; ids: Set<string> }>()
  const artistsKey = libraries.map((l) => `${l.server}:${l.id}:${l.kind}`).join(' ')
  const needArtists = mine && kind !== 'movie' && kind !== 'show'
  useEffect(() => {
    if (!needArtists) return
    let live = true
    void libraryArtists(libraries).then((ids) => live && setArtists({ key: artistsKey, ids }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the libraries
  }, [needArtists, artistsKey])
  const myArtists = artists?.key === artistsKey ? artists.ids : undefined

  useEffect(() => {
    let live = true
    void weekReleases(start, kind, locale().region).then((week) => live && setFetched({ ...week, key: `${start} ${kind}` }))
    return () => {
      live = false
    }
  }, [start, kind])

  /** The current address with `query` merged in; `undefined` removes a key. */
  function to(query: Record<string, string | undefined>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === '') next.delete(key)
      else next.set(key, value)
    }
    return { search: `?${next}` }
  }
  function setMine(on: boolean) {
    try {
      localStorage.setItem(MINE_KEY, on ? '1' : '0')
    } catch {
      // Not remembered on this device; the address still holds it.
    }
    setParams(to({ mine: on ? '1' : '0' }).search)
  }

  const releases = loaded?.releases ?? []
  const genres = [...new Set(releases.flatMap((r) => r.genres))].sort()
  const networks = [...new Set(releases.flatMap((r) => r.network ?? []))].sort()
  const shown = filterReleases(releases, { here: (r) => releaseIsMine(r, (t) => status(t).here, myArtists ?? new Set()), mine, genre, network })
  const days = Array.from({ length: 7 }, (_, n) => addDays(start, n))
  const waiting = !loaded || (mine && (!checked || (needArtists && !myArtists)))
  /** The days, side by side: they slide left and right, starting on today. */
  const strip = useRef<HTMLDivElement>(null)
  /** Where focus goes once a week reached with the arrow keys has loaded: its first or last day. */
  const pending = useRef<'first' | 'last' | null>(null)
  /** The side a new week slides in from. */
  const [slide, setSlide] = useState<'left' | 'right' | null>(null)
  const previous = useRef(start)
  useEffect(() => {
    setSlide(start > previous.current ? 'right' : start < previous.current ? 'left' : null)
    previous.current = start
  }, [start])
  useEffect(() => {
    if (waiting) return
    const box = strip.current
    const want = pending.current
    pending.current = null
    if (!box) return
    const columns = [...box.querySelectorAll<HTMLElement>('section[data-day]')]
    const target = want === 'first' ? columns[0] : want === 'last' ? columns.at(-1) : columns.find((c) => c.dataset.day === today)
    // The week isn't shown (nothing found at all): the week button the person was heading to, so the remote goes on.
    if (!target) return void (want && document.querySelector<HTMLElement>(`a[aria-label="${want === 'first' ? 'Next week' : 'Previous week'}"]`)?.focus())
    // Only the strip scrolls (scrollIntoView would also shift the page), at once, not smoothly.
    box.scrollTo({ left: target.offsetLeft - columns[0]!.offsetLeft, behavior: 'instant' })
    if (want) (target.querySelector<HTMLElement>('li a') ?? target).focus({ preventScroll: true })
  }, [waiting, start, today])
  /**
   * Left and Right move between days here, not by the page's spatial navigation (which would jump to
   * the sidebar when the next day is scrolled out of sight): to the neighbouring day, on its title at
   * the same height (an empty day takes focus itself), sliding it into view. Right from Sunday opens
   * next week; Left from Monday, the week before.
   */
  function onStripKey(event: React.KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return
    const from = event.target as HTMLElement
    const column = from.closest<HTMLElement>('section[data-day]')
    const box = strip.current
    if (!column || !box) return
    event.preventDefault()
    const forward = event.key === 'ArrowRight'
    const columns = [...box.querySelectorAll<HTMLElement>('section[data-day]')]
    const next = columns[columns.indexOf(column) + (forward ? 1 : -1)]
    if (!next) {
      pending.current = forward ? 'first' : 'last'
      setParams(to({ week: addDays(start, forward ? 7 : -7) }).search)
      return
    }
    const y = from.getBoundingClientRect().top
    const entries = [...next.querySelectorAll<HTMLElement>('li a')]
    const target = entries.length
      ? entries.reduce((best, e) => (Math.abs(e.getBoundingClientRect().top - y) < Math.abs(best.getBoundingClientRect().top - y) ? e : best))
      : next
    target.focus({ preventScroll: true })
    // Within its day's list only: scrollIntoView would also shift the page sideways.
    const list = target.closest('ul')
    if (list) {
      const [l, t] = [list.getBoundingClientRect(), target.getBoundingClientRect()]
      if (t.top < l.top) list.scrollTop -= l.top - t.top
      else if (t.bottom > l.bottom) list.scrollTop += t.bottom - l.bottom
    }
    revealColumn(box, next)
  }
  /** The strip reaches the bottom of the window; each day scrolls on its own. */
  const [height, setHeight] = useState<number>()
  // The music bar takes the bottom of the window while there's a queue.
  const playing = !!queue.use()
  useEffect(() => {
    const fit = () => {
      const box = strip.current
      // Down to <main>'s bottom padding, which grows to leave room for the music bar; never shorter than 20rem.
      const below = box && parseFloat(getComputedStyle(box.closest('main') ?? document.body).paddingBottom)
      if (box) setHeight(Math.max(320, window.innerHeight - (box.getBoundingClientRect().top + window.scrollY) - (below || 48)))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [waiting, loaded?.needsKey, playing])

  return (
    <div className="flex flex-col gap-8">
      <FocusBackdrop item={featured} server={featuredServer} image={featuredImage} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Calendar</h1>
          <p className="mt-2 text-muted-foreground">{mine ? 'New episodes, movies and albums from your libraries.' : 'Everything coming out, most popular first.'}</p>
        </div>
        <nav aria-label="Week" className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon" aria-label="Previous week">
            <Link to={to({ week: addDays(start, -7) })}>
              <ChevronLeft />
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link to={to({ week: undefined })} aria-current={start === weekStart(today) ? 'date' : undefined}>
              This week
            </Link>
          </Button>
          <Button asChild variant="ghost" size="icon" aria-label="Next week">
            <Link to={to({ week: addDays(start, 7) })}>
              <ChevronRight />
            </Link>
          </Button>
          <span className="ml-2 text-sm text-muted-foreground tabular-nums">
            {shortDay(start)} – {shortDay(addDays(start, 6))}
          </span>
        </nav>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Kind" className="flex gap-2">
          {KINDS.map((k) => (
            <Link key={k.value} to={to({ kind: k.value === 'both' ? undefined : k.value, genre: undefined, network: undefined })} className={cn(pill, kind === k.value && pillOn)} aria-current={kind === k.value ? 'page' : undefined}>
              {k.label}
            </Link>
          ))}
        </nav>
        {genres.length > 0 && (
          <Choice value={genre} onChange={(g) => setParams(to({ genre: g }).search)} aria-label="Genre" options={[{ value: '', label: 'All genres' }, ...genres.map((g) => ({ value: g, label: g }))]} />
        )}
        {kind !== 'movie' && kind !== 'music' && networks.length > 0 && (
          <Choice value={network} onChange={(n) => setParams(to({ network: n }).search)} aria-label="Network" options={[{ value: '', label: 'All networks' }, ...networks.map((n) => ({ value: n, label: n }))]} />
        )}
        {maxAge === null && (
          <label className="ml-auto flex cursor-pointer items-center gap-3 text-sm text-muted-foreground">
            Only my libraries
            <Switch checked={mine} onCheckedChange={setMine} />
          </label>
        )}
      </div>

      {loaded?.needsKey && (
        <div className="max-w-2xl rounded-xl bg-surface p-6">
          <p className="font-medium">Movies need a TMDB key.</p>
          <p className="mt-1 text-sm text-muted-foreground">Add a TMDB key in your server’s settings, under Posters and info (or ask the person who runs it). Until then, the calendar lists shows only.</p>
        </div>
      )}

      {waiting ? (
        <div className="bleed flex gap-2 overflow-x-hidden" aria-busy="true">
          {days.map((d) => (
            <Skeleton key={d} className="h-40 w-[18.75rem] flex-none rounded-xl" />
          ))}
        </div>
      ) : !shown.length && !mine ? (
        <div className="max-w-xl rounded-xl bg-surface p-6">
          <p className="font-medium">Nothing found for this week.</p>
          <p className="mt-1 text-sm text-muted-foreground">The providers may be out of reach; try again later.</p>
        </div>
      ) : (
        <>
          {!shown.length && (
            <div className="-mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
              <p>Nothing coming for your libraries this week.</p>
              {maxAge === null && (
                <Button variant="secondary" size="sm" onClick={() => setMine(false)}>
                  Show everything
                </Button>
              )}
            </div>
          )}
          <div
            key={start}
            ref={strip}
            style={{ height }}
            onKeyDown={onStripKey}
            className={cn(
              'bleed relative flex snap-x snap-mandatory gap-2 overflow-x-auto pb-3 motion-safe:scroll-smooth motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300',
              slide === 'right' && 'motion-safe:slide-in-from-right-8',
              slide === 'left' && 'motion-safe:slide-in-from-left-8',
            )}
          >
            {days.map((day) => {
              const list = shown.filter((r) => r.date === day)
              return (
                <section
                  key={day}
                  data-day={day}
                  // A new page starts on today's first entry (see focusFirstMedia).
                  data-arrival={day === today || undefined}
                  aria-labelledby={`day-${day}`}
                  // An empty day takes focus itself, so the arrow keys walk through the whole week.
                  tabIndex={list.length ? undefined : 0}
                  className={cn('flex min-h-0 w-[18.75rem] flex-none snap-start flex-col rounded-xl bg-surface p-1.5 outline-offset-[-3px]', day === today && 'ring-1 ring-primary/60 ring-inset')}
                >
                  <h2 id={`day-${day}`} className="flex items-baseline gap-2 px-2.5 pt-1.5 pb-2">
                    <span className={cn('text-xs font-medium tracking-wide text-muted-foreground uppercase', day === today && 'text-primary')}>{weekday(day)}</span>
                    <span className={cn('text-lg font-semibold tabular-nums', day === today && 'text-primary')}>{dayOfMonth(day)}</span>
                    <span className="sr-only">{dayLabel(day)}</span>
                  </h2>
                  {list.length ? (
                    <ul className="flex min-h-0 flex-col gap-1 overflow-y-auto p-1">
                      {list.map((r) => (
                        <li key={r.title.ref}>
                          <CalendarEntry title={r.title} {...status(r.title)} onFeature={featureTitle} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-2.5 pb-1 text-sm text-muted-foreground">Nothing</p>
                  )}
                </section>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
