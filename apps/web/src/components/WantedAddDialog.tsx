import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Disc3, Film, MicVocal, Tv } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { libraries as librariesStore, refreshLibraries, useLibraries } from '@/lib/libraries'
import { useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'
import { LIBRARY_KIND, type WantedKind } from '@/lib/wanted'
import Choice from '@/components/Choice'
import { sizedSrc } from '@/lib/image'

type Monitor = 'all' | 'future' | 'none'

/** Find a movie (TMDB), show (TVmaze) or album (MusicBrainz) and put it on the wanted list; or an artist (MusicBrainz) to follow for their albums. */
export default function WantedAddDialog({
  open,
  onOpenChange,
  kind,
  preset,
  onAdded,
  onArtistAdded,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: WantedKind | 'artist'
  preset?: Schemas['Discovered'] | null
  onAdded?: (entry: Schemas['WantedEntry']) => void
  onArtistAdded?: (artist: Schemas['MonitoredArtist']) => void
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
  const [profiles, setProfiles] = useState<Schemas['QualityProfile'][]>([])
  const [profileId, setProfileId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const artist = kind === 'artist'
  const libraryKind = LIBRARY_KIND[artist ? 'album' : kind]
  const fitting = libraries.filter((l) => l.kind === libraryKind)
  const noun = kind
  const libraryProfile = profiles.find((p) => p.id === fitting.find((l) => l.id === libraryId)?.quality_profile_id)

  useEffect(() => {
    if (!open) return
    setLibraryId(null)
    setMonitor('all')
    setSearchNow(true)
    setProfileId(null)
    setQuery('')
    setResults(null)
    setChosen(preset ?? null)
    setError('')
    void unwrap(api().GET('/api/v1/quality-profiles'))
      .then(setProfiles)
      .catch(() => setProfiles([]))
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
      if (kind === 'artist') {
        if (monitor === 'none') return
        onArtistAdded?.(await unwrap(api().POST('/api/v1/monitored-artists', { body: { mbid: chosen.provider_id, library_id: libraryId, monitor, quality_profile_id: profileId } })))
      } else {
        onAdded?.(
          await unwrap(
            api().POST('/api/v1/wanted', {
              body: { kind, provider_id: chosen.provider_id, library_id: libraryId, monitor, search: searchNow, quality_profile_id: profileId },
            }),
          ),
        )
      }
      onOpenChange(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const Icon = { movie: Film, show: Tv, album: Disc3, artist: MicVocal }[kind]
  const article = kind === 'album' || artist ? 'an' : 'a'
  const thumb = kind === 'album' ? 'aspect-square' : artist ? 'aspect-square rounded-full' : 'aspect-[2/3]'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-8 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{chosen ? `Add ${chosen.title}` : `Add ${article} ${noun}`}</DialogTitle>
          <DialogDescription>
            {chosen ? (artist ? 'Choose where their albums go and which to get.' : 'Choose where it goes and what to look for.') : { movie: 'Search TMDB by title.', show: 'Search TVmaze by name.', album: 'Search MusicBrainz by album or artist.', artist: 'Search MusicBrainz for an artist or a band.' }[kind]}
          </DialogDescription>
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
              <Input value={query} onChange={(e) => setQuery(e.target.value)} required aria-label={artist ? 'Artist name' : `${noun} title`} placeholder={{ movie: 'The Matrix', show: 'Breaking Bad', album: 'Sia 1000 Forms of Fear', artist: 'Daft Punk' }[kind]} className="h-11" />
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
                      className="flex w-full items-start gap-4 rounded-lg p-2 text-left transition-colors hover:bg-foreground/10 focus-visible:bg-surface-raised disabled:opacity-60"
                      disabled={r.wanted_id != null}
                      onClick={() => setChosen(r)}
                    >
                      {r.poster_url ? (
                        <img
                          src={sizedSrc(r.poster_url, 56)}
                          alt=""
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          onError={(e) => e.currentTarget.removeAttribute('src')}
                          className={cn('w-12 shrink-0 rounded bg-surface-raised object-cover', thumb)}
                        />
                      ) : (
                        <span className={cn('grid w-12 shrink-0 place-items-center rounded bg-surface-raised text-muted-foreground', thumb)}>
                          <Icon className="size-5" />
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="font-medium">{r.title}</span>
                        {!!r.year && <span className="text-muted-foreground"> ({r.year})</span>}
                        {r.artist && <span className="block text-sm text-muted-foreground">{r.artist}</span>}
                        {r.wanted_id != null && <span className="ml-2 text-sm text-muted-foreground">{artist ? 'Already monitored' : 'Already wanted'}</span>}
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
                <p className="text-sm text-danger">Add a {{ movie: 'Movies', show: 'TV Shows', album: 'Music', artist: 'Music' }[kind]} library first.</p>
              ) : (
                <Choice
                  id="wanted-library"
                  value={String(libraryId ?? '')}
                  onChange={(v) => setLibraryId(Number(v))}
                  required
                  options={fitting.map((l) => ({ value: String(l.id), label: l.name }))}
                />
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="wanted-profile">Quality</Label>
              <Choice
                id="wanted-profile"
                value={String(profileId ?? '')}
                onChange={(v) => setProfileId(v ? Number(v) : null)}
                options={[{ value: '', label: `Library default${libraryProfile ? ` (${libraryProfile.name})` : ''}` }, ...profiles.map((p) => ({ value: String(p.id), label: p.name }))]}
              />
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
            {artist && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">Albums to get</legend>
                {(
                  [
                    { value: 'all', label: 'All their albums' },
                    { value: 'future', label: 'Only new albums, from now on' },
                  ] as const
                ).map((m) => (
                  <label key={m.value} className="flex cursor-pointer items-center gap-3 py-1">
                    <input type="radio" name="wanted-monitor" value={m.value} checked={monitor === m.value} onChange={() => setMonitor(m.value)} className="accent-[var(--primary)]" />
                    {m.label}
                  </label>
                ))}
              </fieldset>
            )}
            {/* An artist's albums are searched as they join Wanted. */}
            {monitor !== 'none' && !artist && (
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
