import type { Schemas } from '@lithium/api-client'
import { plural, unwrap, wantedLine } from '@lithium/core'
import { ChevronLeft, Disc3, Film, MicVocal, Plus, Search, Tv, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import WantedAddDialog from '@/components/WantedAddDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { Link, useNav } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'
import { artistGroups, matchingArtists, wantedMatches, wantedTone, type ArtistGroup, type WantedKind } from '@/lib/wanted'
import { sizedSrc } from '@/lib/image'
import { titlePath } from '@/lib/requests'

const KINDS = [
  { value: 'movie', label: 'Movies', icon: Film },
  { value: 'show', label: 'Shows', icon: Tv },
  { value: 'album', label: 'Music', icon: Disc3 },
] as const

/** A tile's line: a show's missing episodes, unless one couldn't be added to the library. */
function caption(e: Schemas['WantedEntry']) {
  const line = { status: e.status, monitored: e.monitor !== 'none', download: e.download }
  if (e.kind === 'show' && e.missing && e.download?.stage !== 'import_failed') return { text: plural(e.missing, 'episode') + ' missing', tone: wantedTone({ ...line, status: 'missing' }) }
  return { text: wantedLine(line, e.library_name), tone: wantedTone(line) }
}

function EntryGrid({ entries }: { entries: Schemas['WantedEntry'][] }) {
  const key = useServerKey()
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-6 gap-y-8">
      {entries.map((e) => (
        <li key={e.id}>
          <Link to={serverPath(key, `/wanted/${e.id}`)} data-media className="group flex flex-col gap-3 rounded-lg outline-none">
            <div className={cn('relative overflow-hidden rounded-lg bg-surface-raised shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)] transition-transform duration-200 group-hover:scale-[1.03] group-focus-visible:scale-[1.05] group-focus-visible:outline-3 group-focus-visible:outline-offset-3 group-focus-visible:outline-[var(--ring)] group-focus-visible:outline-solid', e.kind === 'album' ? 'aspect-square' : 'aspect-[2/3]')}>
              {e.poster_url ? (
                <img src={sizedSrc(e.poster_url, 160)} alt={e.title} referrerPolicy="no-referrer" loading="lazy" className={cn('size-full object-cover', e.status === 'missing' && 'opacity-60 grayscale-[40%]')} />
              ) : (
                <div className="grid size-full place-items-center p-4 text-center text-sm text-muted-foreground">{e.title}</div>
              )}
            </div>
            <div className="min-w-0 px-0.5">
              <p className="truncate font-medium">
                {e.title} {!!e.year && <span className="font-normal text-muted-foreground">{e.year}</span>}
              </p>
              {e.artist && e.kind !== 'album' && <p className="truncate text-sm text-muted-foreground">{e.artist}</p>}
              <p className={cn('truncate text-sm', caption(e).tone)}>{caption(e).text}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function ArtistGrid({ groups, withQuery }: { groups: ArtistGroup[]; withQuery: (search: string) => string }) {
  return (
    <ul aria-label="Artists" className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-6 gap-y-8">
      {groups.map((g) => (
        <li key={g.name}>
          <Link to={{ search: withQuery(`?kind=album&artist=${encodeURIComponent(g.name)}`) }} data-media className="group flex flex-col items-center gap-3 rounded-lg text-center outline-none">
            <div className="relative aspect-square w-full overflow-hidden rounded-full bg-surface-raised shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)] transition-transform duration-200 group-hover:scale-[1.03] group-focus-visible:scale-[1.05] group-focus-visible:outline-3 group-focus-visible:outline-offset-3 group-focus-visible:outline-[var(--ring)] group-focus-visible:outline-solid">
              {g.poster ? (
                <img src={sizedSrc(g.poster, 160)} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-full object-cover" />
              ) : (
                <div className="grid size-full place-items-center text-muted-foreground">
                  <MicVocal className="size-8" />
                </div>
              )}
            </div>
            <div className="w-full min-w-0">
              <p className="truncate font-medium">{g.name}</p>
              <p className="truncate text-sm text-muted-foreground">
                {g.albums.length ? `${plural(g.albums.length, 'album')} wanted` : g.monitored?.monitor === 'all' ? 'Every album' : 'New albums'}
              </p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** One artist's wanted albums, and their monitoring. */
function ArtistView({ group, onStopped, withQuery }: { group: ArtistGroup; onStopped: () => void; withQuery: (search: string) => string }) {
  const key = useServerKey()
  const m = group.monitored
  async function stop() {
    if (!m) return
    await unwrap(api().DELETE('/api/v1/monitored-artists/{id}', { params: { path: { id: m.id } } }))
    onStopped()
  }
  return (
    <section aria-labelledby="wanted-artist" className="flex flex-col gap-6">
      <Link to={{ search: withQuery('?kind=album') }} className="flex w-fit items-center gap-1 rounded-md text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> All artists
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h3 id="wanted-artist" className="truncate text-xl font-semibold">
            {group.itemId ? <Link to={titlePath(key, group.itemId)} className="hover:underline">{group.name}</Link> : group.name}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {m ? `Monitored: ${m.monitor === 'all' ? 'every album' : 'new albums'} join Wanted.` : 'Not monitored: only the albums added join Wanted.'}
          </p>
        </div>
        {m && (
          <Button variant="secondary" onClick={() => void stop()}>
            <X /> Stop monitoring
          </Button>
        )}
      </div>
      {group.albums.length ? <EntryGrid entries={group.albums} /> : <p className="text-muted-foreground">No albums wanted yet. Their new albums join here as they come out.</p>}
    </section>
  )
}

export default function Wanted() {
  useTitle('Wanted · Lithium')
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNav()
  const key = useServerKey()
  const kind: WantedKind = KINDS.find((k) => k.value === searchParams.get('kind'))?.value ?? 'movie'
  const [entries, setEntries] = useState<Schemas['WantedEntry'][] | null>(null)
  const [adding, setAdding] = useState(false)
  const [addingArtist, setAddingArtist] = useState(false)
  const [monitored, setMonitored] = useState<Schemas['MonitoredArtist'][]>([])
  const artistName = kind === 'album' ? searchParams.get('artist') : null
  /** Wanted's search, kept in the address and across kinds; the field's own state, as the address follows a moment later. */
  const [query, setQuery] = useState(() => searchParams.get('q') ?? '')
  const withQuery = (search: string) => (query ? `${search}&q=${encodeURIComponent(query)}` : search)
  function filter(text: string) {
    setQuery(text)
    const next = new URLSearchParams(searchParams)
    if (text) next.set('q', text)
    else next.delete('q')
    setSearchParams(next, { replace: true })
  }

  const loadArtists = () => void unwrap(api().GET('/api/v1/monitored-artists')).then(setMonitored)
  async function load() {
    if (kind === 'album') loadArtists()
    setEntries(await unwrap(api().GET('/api/v1/wanted', { params: { query: { kind } } })))
  }
  const allGroups = kind === 'album' && entries ? artistGroups(entries, monitored) : []
  const groups = matchingArtists(allGroups, query)
  const shown = entries?.filter((e) => wantedMatches(e, query)) ?? []
  const artist = artistName ? groups.find((g) => g.name.toLocaleLowerCase() === artistName.toLocaleLowerCase()) : undefined
  useEffect(() => {
    setEntries(null)
    void load()
  }, [kind])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEvents((event) => {
    if (event.server !== key || (event.type !== 'wanted.changed' && !event.type.startsWith('download.'))) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void load(), 500)
  })

  async function searchAll() {
    await unwrap(api().POST('/api/v1/wanted/search'))
  }

  const addLabel = <>
    <Plus /> Add {{ movie: 'a movie', show: 'a show', album: 'an album' }[kind]}
  </>

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Wanted</h2>
          <p className="mt-2 text-muted-foreground">Movies, shows and albums Lithium finds and downloads for you.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void searchAll()}>
            <Search /> Search all missing
          </Button>
          {kind === 'album' && (
            <Button variant="secondary" onClick={() => setAddingArtist(true)}>
              <MicVocal /> Add an artist
            </Button>
          )}
          <Button onClick={() => setAdding(true)}>{addLabel}</Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Kind" className="flex gap-2">
          {KINDS.map((k) => (
            <Link
              key={k.value}
              to={{ search: withQuery(`?kind=${k.value}`) }}
              className={cn('flex items-center gap-2 rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground', kind === k.value && 'bg-surface-raised text-foreground')}
              aria-current={kind === k.value ? 'page' : undefined}
            >
              <k.icon className="size-4" /> {k.label}
            </Link>
          ))}
        </nav>
        <div className="relative w-full sm:w-72">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => filter(event.target.value)} type="search" aria-label="Search Wanted" placeholder="Search Wanted" enterKeyHint="search" className="pl-9" />
        </div>
      </div>

      {!entries ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-6">
          {[1, 2, 3, 4, 5, 6].map((n) => <Skeleton key={n} className="aspect-[2/3] rounded-lg" />)}
        </div>
      ) : artist ? (
        <ArtistView group={artist} onStopped={loadArtists} withQuery={withQuery} />
      ) : !entries.length && !allGroups.length ? (
        <div className="flex max-w-md flex-col items-start gap-4">
          <p className="text-muted-foreground">
            {
              {
                movie: 'No movies wanted yet. Add one, and Lithium searches your indexers and downloads it in the quality you chose.',
                show: 'No shows wanted yet. Add one, and Lithium gets its episodes, including new ones as they air.',
                album: 'No albums wanted yet. Add one, or an artist to get their albums, and Lithium searches your indexers for them in the formats you chose.',
              }[kind]
            }
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setAdding(true)}>
              {addLabel}
            </Button>
            {kind === 'album' && (
              <Button variant="secondary" onClick={() => setAddingArtist(true)}>
                <MicVocal /> Add an artist
              </Button>
            )}
          </div>
        </div>
      ) : !(kind === 'album' ? groups.length : shown.length) ? (
        <div className="flex max-w-md flex-col items-start gap-4">
          <p className="text-muted-foreground">Nothing wanted matches “{query}”.</p>
          <Button variant="secondary" onClick={() => filter('')}>
            <X /> Clear search
          </Button>
        </div>
      ) : kind === 'album' ? (
        <ArtistGrid groups={groups} withQuery={withQuery} />
      ) : (
        <EntryGrid entries={shown} />
      )}

      <WantedAddDialog open={adding} onOpenChange={setAdding} kind={kind} onAdded={(e) => void navigate(serverPath(key, `/wanted/${e.id}`))} />
      <WantedAddDialog
        open={addingArtist}
        onOpenChange={setAddingArtist}
        kind="artist"
        onArtistAdded={(a) => {
          loadArtists()
          toast.success(`${a.name} is monitored: their albums join Wanted.`)
        }}
      />
    </div>
  )
}
