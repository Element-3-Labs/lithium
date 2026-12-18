// Props: `open` + `onOpenChange` (Vue `v-model:open`), `name`, `skipLabel`, `confirmLabel?`, `step?` ("2 of 3"); `onChoose(destination | null)` (Vue `@choose`).
import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Disc3, Film, Tv } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { libraries as librariesStore, refreshLibraries, useLibraries } from '@/lib/libraries'
import { useServerKey } from '@/lib/serverPaths'
import Choice from '@/components/Choice'
import { sizedSrc } from '@/lib/image'

type Kind = 'movie' | 'show' | 'album'

/** Each kind's library kind, and its name in "Add a … library first". */
const LIBRARY: Record<Kind, { kind: string; name: string }> = {
  movie: { kind: 'movies', name: 'Movies' },
  show: { kind: 'shows', name: 'TV Shows' },
  album: { kind: 'music', name: 'Music' },
}

/** The library last used for each kind, so the usual one is preselected. */
const LAST = 'lithium.download-library'
function lastLibrary(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(LAST) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

const fittingFor = (list: Schemas['Library'][], kind: Kind) => list.filter((l) => l.kind === LIBRARY[kind].kind)

/** "2", "2, 3" or "1-3" → episode numbers; empty means the whole season. */
function parseEpisodes(episodes: string): number[] | null {
  const out: number[] = []
  for (const part of episodes.split(',').map((p) => p.trim()).filter(Boolean)) {
    const [from, to] = part.split('-').map((n) => Number(n.trim()))
    if (!Number.isInteger(from) || (to !== undefined && !Number.isInteger(to))) return null
    for (let n = from!; n <= (to ?? from!); n++) out.push(n)
  }
  return out
}

/**
 * Where a download's files go: a library, and the movie, show or album it is (guessed from the release
 * name, changeable). Emits the destination, or null for "don't add to a library".
 */
export default function DownloadDestinationDialog({
  open,
  onOpenChange,
  name,
  skipLabel,
  confirmLabel,
  step,
  onChoose,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  name: string
  skipLabel: string
  confirmLabel?: string
  /** Where it is in a series of downloads placed in turn: "2 of 3". */
  step?: string
  onChoose: (destination: Schemas['Destination'] | null) => void
}) {
  const key = useServerKey()
  const libraries = useLibraries().libraries.filter((l) => l.server === key)
  const [kind, setKind] = useState<Kind>('movie')
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Schemas['Discovered'][] | null>(null)
  const [chosen, setChosen] = useState<Schemas['Discovered'] | null>(null)
  const [libraryId, setLibraryId] = useState<number | null>(null)
  const [season, setSeason] = useState('')
  const [episodes, setEpisodes] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const fitting = fittingFor(libraries, kind)
  const library = fitting.find((l) => l.id === libraryId)
  const episodeList = parseEpisodes(episodes)

  // Reads the store directly: the list may have just been refreshed.
  function pickLibrary(k: Kind) {
    const candidates = fittingFor(librariesStore.list.get().filter((l) => l.server === key), k)
    const last = lastLibrary()[k]
    setLibraryId(candidates.find((l) => l.id === last)?.id ?? candidates[0]?.id ?? null)
  }

  useEffect(() => {
    if (!open) return
    void (async () => {
      setError('')
      setChosen(null)
      setMatches(null)
      if (!librariesStore.loaded.get()) await refreshLibraries(key)
      setBusy(true)
      let k = kind
      try {
        const found = await unwrap(api().GET('/api/v1/releases/identify', { params: { query: { name } } }))
        k = found.kind === 'show' || found.kind === 'album' ? found.kind : 'movie'
        setKind(k)
        setQuery(found.title)
        setSeason(found.season == null ? '' : String(found.season))
        setEpisodes(found.episodes.join(', '))
        setMatches(found.matches)
        setChosen(found.matches[0] ?? null)
      } catch (e) {
        setQuery(name)
        setError((e as Error).message)
      } finally {
        setBusy(false)
        pickLibrary(k)
      }
    })()
  }, [open])

  async function search(k: Kind = kind) {
    setBusy(true)
    setError('')
    try {
      const found = await unwrap(api().GET('/api/v1/discover/search', { params: { query: { kind: k, q: query.trim() } } }))
      setMatches(found)
      setChosen(found[0] ?? null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function changeKind(k: Kind) {
    setKind(k)
    pickLibrary(k)
    void search(k)
  }

  function confirm() {
    if (!chosen || libraryId == null) return
    if (kind === 'show' && (season === '' || episodeList === null)) {
      setError(season === '' ? 'Choose the season.' : 'Write episodes like 2, 3 or 1-3.')
      return
    }
    try {
      localStorage.setItem(LAST, JSON.stringify({ ...lastLibrary(), [kind]: libraryId }))
    } catch {
      // Remembering the library is a convenience only.
    }
    onChoose({
      library_id: libraryId,
      title: { kind, provider_id: chosen.provider_id },
      season: kind === 'show' ? Number(season) : undefined,
      episodes: kind === 'show' ? (episodeList ?? []) : undefined,
    })
  }

  const summary = (() => {
    if (!chosen || !library) return ''
    const what =
      kind === 'show' && season !== ''
        ? `${chosen.title}, season ${season}${episodeList?.length ? `, episode${episodeList.length > 1 ? 's' : ''} ${episodes}` : ''}`
        : chosen.title
    return `${what} → ${library.name}`
  })()

  const KindIcon = { movie: Film, show: Tv, album: Disc3 }[kind]
  // Album covers are square; posters are 2:3.
  const cover = kind === 'album' ? 'aspect-square' : 'aspect-[2/3]'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-8 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">Add to a library{step && <span className="font-normal text-muted-foreground"> · {step}</span>}</DialogTitle>
          <DialogDescription className="break-all">{name}</DialogDescription>
        </DialogHeader>

        <form
          id="destination-form"
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            confirm()
          }}
        >
          <fieldset className="flex gap-2">
            <legend className="mb-2 text-sm font-medium">It’s a</legend>
            {(
              [
                { v: 'movie', l: 'Movie' },
                { v: 'show', l: 'TV show' },
                { v: 'album', l: 'Music' },
              ] as const
            ).map((k) => (
              <label
                key={k.v}
                className="cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring"
              >
                <input type="radio" value={k.v} checked={kind === k.v} className="sr-only" onChange={() => changeKind(k.v)} />
                {k.l}
              </label>
            ))}
          </fieldset>

          <div className="flex flex-col gap-2">
            <Label htmlFor="destination-query">{kind === 'album' ? 'Album' : 'Title'}</Label>
            <div className="flex gap-3">
              <Input
                id="destination-query"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-11"
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  void search()
                }}
              />
              <Button type="button" variant="secondary" className="h-11" disabled={busy || !query.trim()} onClick={() => void search()}>
                Search
              </Button>
            </div>
            {busy && !matches ? (
              <p className="text-sm text-muted-foreground">Looking it up…</p>
            ) : matches && !matches.length ? (
              <p className="text-sm text-muted-foreground">Nothing found. Try the original title, or fewer words.</p>
            ) : matches ? (
              <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto" role="radiogroup" aria-label="Matches">
                {matches.slice(0, 8).map((m) => (
                  <li key={m.provider_id}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={chosen?.provider_id === m.provider_id}
                      className="flex w-full items-center gap-4 rounded-lg border border-transparent p-2 text-left transition-colors hover:bg-foreground/10 aria-checked:border-primary aria-checked:bg-surface-raised"
                      onClick={() => setChosen(m)}
                    >
                      {m.poster_url ? (
                        <img
                          src={sizedSrc(m.poster_url, 40)}
                          alt=""
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          // Many albums have no cover (a 404): an empty tile, not a broken image.
                          onError={(e) => e.currentTarget.removeAttribute('src')}
                          className={`${cover} w-10 shrink-0 rounded bg-surface-raised object-cover`}
                        />
                      ) : (
                        <span className={`grid ${cover} w-10 shrink-0 place-items-center rounded bg-surface-raised text-muted-foreground`}>
                          <KindIcon className="size-4" />
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="font-medium">{m.title}</span>
                        {m.artist ? <span className="text-muted-foreground"> · {m.artist}</span> : null}
                        {m.year ? <span className="text-muted-foreground"> ({m.year})</span> : null}
                        {m.wanted_id != null && <span className="ml-2 text-sm text-muted-foreground">On your wanted list</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {kind === 'show' && (
            <div className="flex flex-wrap gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="destination-season">Season</Label>
                <Input id="destination-season" value={season} onChange={(e) => setSeason(e.target.value)} type="number" min="0" className="h-11 w-24" />
              </div>
              <div className="flex min-w-48 flex-1 flex-col gap-2">
                <Label htmlFor="destination-episodes">Episodes</Label>
                <Input id="destination-episodes" value={episodes} onChange={(e) => setEpisodes(e.target.value)} placeholder="Whole season" className="h-11" />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor="destination-library">Library</Label>
            {!fitting.length ? (
              <p className="text-sm text-danger">Add a {LIBRARY[kind].name} library first.</p>
            ) : (
              <Choice
                id="destination-library"
                value={String(libraryId ?? '')}
                onChange={(v) => setLibraryId(Number(v))}
                options={fitting.map((l) => ({ value: String(l.id), label: l.name }))}
              />
            )}
            {library && (
              <p className="text-sm text-muted-foreground">
                Files are named with this library’s naming.
              </p>
            )}
          </div>
          {summary && <p className="text-sm">{summary}</p>}
        </form>

        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onChoose(null)}>
            {skipLabel}
          </Button>
          <Button type="submit" form="destination-form" disabled={!chosen || libraryId == null}>
            {confirmLabel ?? 'Add to library'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
