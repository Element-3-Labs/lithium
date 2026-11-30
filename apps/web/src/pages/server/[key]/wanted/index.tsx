import type { Schemas } from '@lithium/api-client'
import { plural, providerImage, unwrap } from '@lithium/core'
import { Disc3, Film, Plus, Search, Tv } from 'lucide-react'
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

const KINDS = [
  { value: 'movie', label: 'Movies', icon: Film },
  { value: 'show', label: 'Shows', icon: Tv },
  { value: 'album', label: 'Music', icon: Disc3 },
] as const

function caption(e: Schemas['WantedEntry']) {
  if (e.kind === 'show' && e.missing) return plural(e.missing, 'episode') + ' missing'
  return WANTED_STATUS[e.status].label
}

export default function Wanted() {
  useTitle('Wanted · Lithium')
  const [searchParams] = useSearchParams()
  const navigate = useNav()
  const key = useServerKey()
  const kind: WantedKind = KINDS.find((k) => k.value === searchParams.get('kind'))?.value ?? 'movie'
  const [entries, setEntries] = useState<Schemas['WantedEntry'][] | null>(null)
  const [adding, setAdding] = useState(false)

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
    toast.success('Looking for everything missing. Downloads appear as they are found.')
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
                album: 'No albums wanted yet. Add one, and Lithium searches your indexers for it in the formats you chose.',
              }[kind]
            }
          </p>
          <Button variant="secondary" onClick={() => setAdding(true)}>
            {addLabel}
          </Button>
        </div>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-6 gap-y-8">
          {entries.map((e) => (
            <li key={e.id}>
              <Link to={serverPath(key, `/wanted/${e.id}`)} className="group flex flex-col gap-3 rounded-lg outline-none">
                <div className={cn('relative overflow-hidden rounded-lg bg-surface-raised shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)] transition-transform duration-200 group-hover:scale-[1.03] group-focus-visible:scale-[1.05] group-focus-visible:outline-3 group-focus-visible:outline-offset-3 group-focus-visible:outline-[var(--ring)] group-focus-visible:outline-solid', e.kind === 'album' ? 'aspect-square' : 'aspect-[2/3]')}>
                  {e.poster_url ? (
                    <img src={providerImage(e.poster_url)} alt={e.title} referrerPolicy="no-referrer" loading="lazy" className={cn('size-full object-cover', e.status === 'missing' && 'opacity-60 grayscale-[40%]')} />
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

      <WantedAddDialog open={adding} onOpenChange={setAdding} kind={kind} onAdded={(e) => void navigate(serverPath(key, `/wanted/${e.id}`))} />
    </div>
  )
}
