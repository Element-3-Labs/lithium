import type { Schemas } from '@lithium/api-client'
import { providerImage, unwrap } from '@lithium/core'
import { Film, Tv } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { libraries as librariesStore, refreshLibraries, useLibraries } from '@/lib/libraries'
import { useServerKey } from '@/lib/serverPaths'

type Monitor = 'all' | 'future' | 'none'

/** Find a movie (TMDB) or show (TVmaze) and put it on the wanted list. */
export default function WantedAddDialog({
  open,
  onOpenChange,
  kind,
  preset,
  onAdded,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: 'movie' | 'show'
  preset?: Schemas['Discovered'] | null
  onAdded?: (entry: Schemas['WantedEntry']) => void
}) {
  const key = useServerKey()
  const libraries = useLibraries().libraries.filter((l) => l.server === key)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Schemas['Discovered'][] | null>(null)
  const [searching, setSearching] = useState(false)
  const [chosen, setChosen] = useState<Schemas['Discovered'] | null>(null)
  const [libraryId, setLibraryId] = useState<number | null>(null)
  const [monitor, setMonitor] = useState<Monitor>('all')
  const [searchNow, setSearchNow] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const libraryKind = kind === 'movie' ? 'movies' : 'shows'
  const fitting = libraries.filter((l) => l.kind === libraryKind)
  const noun = kind === 'movie' ? 'movie' : 'show'

  useEffect(() => {
    if (!open) return
    setLibraryId(null)
    setMonitor('all')
    setSearchNow(true)
    setQuery('')
    setResults(null)
    setChosen(preset ?? null)
    setError('')
    void (async () => {
      if (!librariesStore.loaded.get()) await refreshLibraries(key)
      setLibraryId(librariesStore.list.get().find((l) => l.server === key && l.kind === libraryKind)?.id ?? null)
    })()
  }, [open])

  async function search() {
    setSearching(true)
    setError('')
    try {
      setResults(await unwrap(api().GET('/api/v1/discover/search', { params: { query: { kind, q: query.trim() } } })))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSearching(false)
    }
  }

  async function add() {
    if (!chosen || libraryId == null) return
    setSaving(true)
    setError('')
    try {
      const entry = await unwrap(
        api().POST('/api/v1/wanted', {
          body: { kind, provider_id: chosen.provider_id, library_id: libraryId, monitor, search: searchNow },
        }),
      )
      toast.success(searchNow && monitor !== 'none' ? `${entry.title} added. Lithium is looking for it.` : `${entry.title} added.`)
      onAdded?.(entry)
      onOpenChange(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const Icon = kind === 'movie' ? Film : Tv

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-8 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{chosen ? `Add ${chosen.title}` : `Add a ${noun}`}</DialogTitle>
          <DialogDescription>{chosen ? 'Choose where it goes and what to look for.' : kind === 'movie' ? 'Search TMDB by title.' : 'Search TVmaze by name.'}</DialogDescription>
        </DialogHeader>

        {!chosen ? (
          <>
            <form
              className="flex gap-3"
              onSubmit={(e) => {
                e.preventDefault()
                void search()
              }}
            >
              <Input value={query} onChange={(e) => setQuery(e.target.value)} required aria-label={`${noun} title`} placeholder={kind === 'movie' ? 'The Matrix' : 'Breaking Bad'} className="h-11" />
              <Button type="submit" variant="secondary" className="h-11" disabled={searching}>
                Search
              </Button>
            </form>
            {results && !results.length ? (
              <p className="text-muted-foreground">Nothing found. Try the original title, or fewer words.</p>
            ) : results ? (
              <ul className="flex flex-col gap-1">
                {results.map((r) => (
                  <li key={r.provider_id}>
                    <button
                      type="button"
                      className="flex w-full items-start gap-4 rounded-lg p-2 text-left transition-colors hover:bg-surface-raised focus-visible:bg-surface-raised disabled:opacity-60"
                      disabled={r.wanted_id != null}
                      onClick={() => setChosen(r)}
                    >
                      {r.poster_url ? (
                        <img src={providerImage(r.poster_url, 92)} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-[2/3] w-12 shrink-0 rounded object-cover" />
                      ) : (
                        <span className="grid aspect-[2/3] w-12 shrink-0 place-items-center rounded bg-surface-raised text-muted-foreground">
                          <Icon className="size-5" />
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="font-medium">{r.title}</span>
                        {!!r.year && <span className="text-muted-foreground"> ({r.year})</span>}
                        {r.wanted_id != null && <span className="ml-2 text-sm text-muted-foreground">Already wanted</span>}
                        {r.overview && <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">{r.overview}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : (
          <form
            id="wanted-form"
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault()
              void add()
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="wanted-library">Library</Label>
              {!fitting.length ? (
                <p className="text-sm text-danger">Add a {kind === 'movie' ? 'Movies' : 'TV Shows'} library first.</p>
              ) : (
                <select
                  id="wanted-library"
                  value={libraryId ?? ''}
                  onChange={(e) => setLibraryId(Number(e.target.value))}
                  required
                  className="h-11 rounded-md border bg-transparent px-3 text-base md:text-sm"
                >
                  {fitting.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {kind === 'show' && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">Episodes to get</legend>
                {(
                  [
                    { value: 'all', label: 'All episodes' },
                    { value: 'future', label: 'Only new episodes, from now on' },
                    { value: 'none', label: 'None for now' },
                  ] as const
                ).map((m) => (
                  <label key={m.value} className="flex cursor-pointer items-center gap-3 py-1">
                    <input type="radio" name="wanted-monitor" value={m.value} checked={monitor === m.value} onChange={() => setMonitor(m.value)} className="accent-[var(--primary)]" />
                    {m.label}
                  </label>
                ))}
              </fieldset>
            )}
            {monitor !== 'none' && (
              <label className="flex cursor-pointer items-center gap-3 text-sm">
                <input type="checkbox" checked={searchNow} onChange={(e) => setSearchNow(e.target.checked)} className="size-4 accent-[var(--primary)]" /> Start looking right away
              </label>
            )}
          </form>
        )}

        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        {chosen && (
          <DialogFooter>
            {!preset && (
              <Button variant="ghost" onClick={() => setChosen(null)}>
                Back
              </Button>
            )}
            <Button type="submit" form="wanted-form" disabled={saving || !fitting.length}>
              Add {noun}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
