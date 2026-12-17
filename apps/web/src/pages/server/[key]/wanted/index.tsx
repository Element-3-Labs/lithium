import type { Schemas } from '@lithium/api-client'
import { plural, unwrap } from '@lithium/core'
import { Disc3, Film, MicVocal, Plus, Search, Tv, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import WantedAddDialog from '@/components/WantedAddDialog'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { Link, useNav } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'
import { WANTED_STATUS, type WantedKind } from '@/lib/wanted'
import { sizedSrc } from '@/lib/image'

const KINDS = [
  { value: 'movie', label: 'Movies', icon: Film },
  { value: 'show', label: 'Shows', icon: Tv },
  { value: 'album', label: 'Music', icon: Disc3 },
] as const

function caption(e: Schemas['WantedEntry']) {
  if (e.kind === 'show' && e.missing) return plural(e.missing, 'episode') + ' missing'
  return WANTED_STATUS[e.status].label
}

/** The artists followed for new albums (Add an artist, Monitored on an artist, or a Lidarr import), on the Music tab. */
function MonitoredArtists({ version }: { version: number }) {
  const [artists, setArtists] = useState<Schemas['MonitoredArtist'][]>([])
  const load = () => void unwrap(api().GET('/api/v1/monitored-artists')).then(setArtists)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` asks for the list again
  useEffect(load, [version])
  async function remove(artist: Schemas['MonitoredArtist']) {
    await unwrap(api().DELETE('/api/v1/monitored-artists/{id}', { params: { path: { id: artist.id } } }))
    load()
  }
  if (!artists.length) return null
  return (
    <section aria-labelledby="monitored-artists" className="flex flex-col gap-4">
      <div>
        <h3 id="monitored-artists" className="text-lg font-semibold">
          Monitored artists
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">Their new albums join Wanted. Albums already wanted stay when you stop.</p>
      </div>
      <ul className="flex flex-col gap-1">
        {artists.map((artist) => (
          <li key={artist.id} className="flex items-center justify-between gap-4 rounded-lg px-3 py-2 hover:bg-surface-raised">
            <span className="min-w-0 truncate">
              {artist.name} <span className="text-sm text-muted-foreground">{artist.monitor === 'all' ? 'every album' : 'new albums'}</span>
            </span>
            <Button variant="ghost" size="icon" aria-label={`Stop monitoring ${artist.name}`} onClick={() => void remove(artist)}>
              <X />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function Wanted() {
  useTitle('Wanted · Lithium')
  const [searchParams] = useSearchParams()
  const navigate = useNav()
  const key = useServerKey()
  const kind: WantedKind = KINDS.find((k) => k.value === searchParams.get('kind'))?.value ?? 'movie'
  const [entries, setEntries] = useState<Schemas['WantedEntry'][] | null>(null)
  const [adding, setAdding] = useState(false)
  const [addingArtist, setAddingArtist] = useState(false)
  /** Bumped when an artist is followed, to list them again. */
  const [artistsVersion, setArtistsVersion] = useState(0)

  async function load() {
    setEntries(await unwrap(api().GET('/api/v1/wanted', { params: { query: { kind } } })))
  }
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

      <nav aria-label="Kind" className="flex gap-2">
        {KINDS.map((k) => (
          <Link
            key={k.value}
            to={{ search: `?kind=${k.value}` }}
            className={cn('flex items-center gap-2 rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground', kind === k.value && 'bg-surface-raised text-foreground')}
            aria-current={kind === k.value ? 'page' : undefined}
          >
            <k.icon className="size-4" /> {k.label}
          </Link>
        ))}
      </nav>

      {!entries ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-6">
          {[1, 2, 3, 4, 5, 6].map((n) => <Skeleton key={n} className="aspect-[2/3] rounded-lg" />)}
        </div>
      ) : !entries.length ? (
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
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-6 gap-y-8">
          {entries.map((e) => (
            <li key={e.id}>
              <Link to={serverPath(key, `/wanted/${e.id}`)} className="group flex flex-col gap-3 rounded-lg outline-none">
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
                  {e.artist && <p className="truncate text-sm text-muted-foreground">{e.artist}</p>}
                  <p className={cn('truncate text-sm', e.monitor === 'none' ? 'text-muted-foreground' : WANTED_STATUS[e.status].tone)}>{e.monitor === 'none' && e.status === 'missing' ? 'Not wanted for now' : caption(e)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {kind === 'album' && <MonitoredArtists version={artistsVersion} />}

      <WantedAddDialog open={adding} onOpenChange={setAdding} kind={kind} onAdded={(e) => void navigate(serverPath(key, `/wanted/${e.id}`))} />
      <WantedAddDialog
        open={addingArtist}
        onOpenChange={setAddingArtist}
        kind="artist"
        onArtistAdded={(a) => {
          setArtistsVersion((v) => v + 1)
          toast.success(`${a.name} is monitored: their albums join Wanted.`)
        }}
      />
    </div>
  )
}
