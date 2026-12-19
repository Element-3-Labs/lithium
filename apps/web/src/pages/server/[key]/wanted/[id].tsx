import type { Schemas } from '@lithium/api-client'
import { episodeCode, mergeScores, plural, providerRef, unwrap, wantedLine } from '@lithium/core'
import { ChevronLeft, Search, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import { DownloadLine } from '@/components/DownloadStats'
import { toastGrabbed } from '@/components/GrabButton'
import ReleaseList from '@/components/ReleaseList'
import ScoreChips from '@/components/ScoreChips'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import type { Detail } from '@/lib/discover/cache'
import { titleDetail } from '@/lib/discover/detail'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { libraries as librariesStore, refreshLibraries, useLibraries } from '@/lib/libraries'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { Link, useNav } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { LIBRARY_KIND, wantedTone, type WantedKind } from '@/lib/wanted'
import Choice from '@/components/Choice'
import { sizedSrc } from '@/lib/image'

function formatDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function WantedEntry() {
  const id = Number(useParams().id)
  const navigate = useNav()
  const [entry, setEntry] = useState<Schemas['WantedEntry'] | null>(null)
  const [profiles, setProfiles] = useState<Schemas['QualityProfile'][]>([])
  const [ladder, setLadder] = useState<Schemas['QualityLevel'][]>([])
  const key = useServerKey()
  const libraries = useLibraries().libraries.filter((l) => l.server === key)
  /** Which manual search is open: "movie", "s1" (season packs) or "s1e2". */
  const [releasesFor, setReleasesFor] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const today = new Date().toISOString().slice(0, 10)

  useTitle(`${entry?.title ?? 'Wanted'} · Lithium`)

  /** Its downloads under way, shown in place of "Downloading". */
  const [downloads, setDownloads] = useState<Schemas['Download'][]>([])
  async function load() {
    const [e, all] = await Promise.all([unwrap(api().GET('/api/v1/wanted/{id}', { params: { path: { id } } })), unwrap(api().GET('/api/v1/downloads'))])
    setEntry(e)
    setDownloads(all.downloads.filter((d) => d.wanted_id === id && ['queued', 'waiting', 'downloading', 'paused'].includes(d.state)))
  }
  /** The download bringing an episode: its own, or its season's pack. */
  const downloadOf = (e: Schemas['TargetStatus']) => downloads.find((d) => d.season === e.season && (!d.episodes.length || d.episodes.includes(e.episode ?? -1)))
  useEffect(() => {
    void (async () => {
      const [p, l] = await Promise.all([
        unwrap(api().GET('/api/v1/quality-profiles')),
        unwrap(api().GET('/api/v1/qualities')),
        load(),
        librariesStore.loaded.get() ? null : refreshLibraries(key),
      ])
      setProfiles(p)
      setLadder(l)
    })()
  }, [])
  // A movie's or show's scores: TMDB's (as Discover reads it), then IMDb, Rotten Tomatoes and Metacritic from this server's OMDb key.
  const [scores, setScores] = useState<Detail['scores']>([])
  const ref = entry && (entry.kind === 'movie' || entry.kind === 'show') ? providerRef({ kind: entry.kind, external_ids: entry.external_ids }) : null
  // titleDetail reads a `tmdb-` reference as a movie: a show known only by its TMDB id gets OMDb's alone.
  const detailRef = entry?.kind === 'show' && ref?.startsWith('tmdb-') ? null : ref
  const imdbId = entry?.external_ids.imdb
  useEffect(() => {
    setScores([])
    if (!detailRef && !imdbId) return
    let live = true
    void (async () => {
      const detail = detailRef ? await titleDetail(detailRef, null).catch(() => null) : null
      const found = typeof detail === 'object' ? detail : null
      const imdb = imdbId ?? found?.imdb
      const omdb = imdb ? await unwrap(api().GET('/api/v1/scores', { params: { query: { imdb } } })).catch(() => []) : []
      if (live) setScores(mergeScores(found?.scores ?? [], omdb))
    })()
    return () => {
      live = false
    }
  }, [detailRef, imdbId])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEvents((event) => {
    if (event.server !== key) return
    if (!(event.type === 'wanted.changed' && event.data.id === id) && !event.type.startsWith('download.')) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void load(), 500)
  })

  const library = libraries.find((l) => l.id === entry?.library_id)
  const fittingLibraries = libraries.filter((l) => entry && l.kind === LIBRARY_KIND[entry.kind as WantedKind])
  const moveTo = (libraryId: number) => update({ library_id: libraryId })
  const libraryProfile = profiles.find((p) => p.id === library?.quality_profile_id)
  const qualityLabel = (q: string | null | undefined) => (q && q !== 'unknown' ? (ladder.find((l) => l.id === q)?.label ?? q) : '')
  const by = new Map<number, Schemas['TargetStatus'][]>()
  for (const e of entry?.episodes ?? []) by.set(e.season ?? 0, [...(by.get(e.season ?? 0) ?? []), e])
  const seasons = [...by.entries()].sort(([a], [b]) => (a === 0 ? 1 : b === 0 ? -1 : a - b))
  function episodeStatus(e: Schemas['TargetStatus']) {
    if (e.status === 'missing' && !e.monitored) return { label: 'Not wanted', tone: 'text-muted-foreground' }
    if (e.status === 'missing' && (!e.air_date || e.air_date > today)) return { label: e.air_date ? `Airs ${formatDate(e.air_date)}` : 'Not aired yet', tone: 'text-muted-foreground' }
    return { label: wantedLine(e, entry?.library_name), tone: wantedTone(e) }
  }
  const line = entry && { status: entry.status, monitored: entry.monitor !== 'none', download: entry.download }
  const [retrying, setRetrying] = useState(false)
  /** Adds a download whose import failed to the library again. */
  async function retryImport(downloadId: number) {
    setRetrying(true)
    try {
      await unwrap(api().POST('/api/v1/downloads/{id}/import', { params: { path: { id: downloadId } } }))
      toast('Adding it to the library again')
      void load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setRetrying(false)
    }
  }

  /** Saves a change; returns the updated entry, or null after showing the error. */
  async function update(body: Schemas['UpdateWanted']) {
    try {
      const updated = await unwrap(api().PATCH('/api/v1/wanted/{id}', { params: { path: { id } }, body }))
      setEntry(updated)
      return updated
    } catch (e) {
      toast.error((e as Error).message)
      return null
    }
  }
  const [searching, setSearching] = useState(false)
  /** Searches the indexers now and says what came of it. */
  async function searchNow() {
    setSearching(true)
    try {
      const { grabbed } = await unwrap(api().POST('/api/v1/wanted/{id}/search', { params: { path: { id } } }))
      if (grabbed.length) toastGrabbed(grabbed.join(', '), () => void navigate(serverPath(key, '/downloads')))
      else toast('Nothing to grab right now', { description: 'No release fits its quality yet, or nothing is missing. Lithium keeps looking.' })
      void load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSearching(false)
    }
  }
  async function remove() {
    await unwrap(api().DELETE('/api/v1/wanted/{id}', { params: { path: { id } } }))
    await navigate({ pathname: serverPath(key, '/wanted'), search: entry ? `?kind=${entry.kind}` : '' })
  }
  function toggleReleases(key: string) {
    setReleasesFor((current) => (current === key ? null : key))
  }


  return (
    <div className="flex flex-col gap-10">
      <Link to={{ pathname: serverPath(key, '/wanted'), search: entry ? `?kind=${entry.kind}` : '' }} className="flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Wanted
      </Link>

      {!entry ? (
        <div className="flex gap-8">
          <Skeleton className="aspect-[2/3] w-44 rounded-lg" />
          <Skeleton className="h-24 flex-1 rounded-lg" />
        </div>
      ) : (
        <>
          <header className="flex flex-col gap-8 sm:flex-row">
            {entry.poster_url && <img src={sizedSrc(entry.poster_url, 176)} alt={entry.title} referrerPolicy="no-referrer" className={cn('w-44 shrink-0 rounded-lg object-cover shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)]', entry.kind === 'album' ? 'aspect-square' : 'aspect-[2/3]')} />}
            <div className="flex min-w-0 flex-1 flex-col gap-6">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight">
                  {entry.title} {!!entry.year && <span className="font-normal text-muted-foreground">{entry.year}</span>}
                </h2>
                {entry.artist && <p className="mt-1 text-lg text-muted-foreground">{entry.artist}</p>}
                {entry.download?.stage === 'import_failed' ? (
                  <div className="mt-2 flex flex-wrap items-center gap-x-1 text-sm">
                    <span className="text-danger" role="alert">
                      {entry.kind === 'show' ? 'An episode downloaded' : 'Downloaded'}, but not added to {entry.download.library_name ?? 'its library'}
                      {entry.download.import_error ? `: ${entry.download.import_error}` : ''}
                    </span>
                    <Button variant="link" size="sm" className="h-auto px-1.5" disabled={retrying} onClick={() => void retryImport(entry.download!.id)}>
                      {retrying ? 'Trying…' : 'Try again'}
                    </Button>
                    <Button variant="link" size="sm" className="h-auto px-1.5" asChild>
                      <Link to={serverPath(key, '/downloads')}>Open Downloads</Link>
                    </Button>
                  </div>
                ) : entry.kind !== 'show' && entry.status === 'downloading' && downloads.length ? (
                  downloads.map((d) => <DownloadLine key={d.id} d={d} className="mt-2 text-base" />)
                ) : entry.kind !== 'show' || !entry.missing ? (
                  <p className={cn('mt-2', wantedTone(line!))}>
                    {wantedLine(line!, entry.library_name)}
                    {qualityLabel(entry.quality) && ` · ${qualityLabel(entry.quality)}`}
                  </p>
                ) : (
                  <p className="mt-2 text-warning">{plural(entry.missing, 'episode')} missing</p>
                )}
                {scores.length > 0 && (
                  <div className="mt-3">
                    <ScoreChips scores={scores} />
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-x-8 gap-y-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="wanted-library">Library</Label>
                  <Choice id="wanted-library" value={String(entry.library_id)} onChange={(v) => void moveTo(Number(v))} options={fittingLibraries.map((l) => ({ value: String(l.id), label: l.name }))} />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="wanted-monitor">{entry.kind === 'show' ? 'Episodes to get' : 'Get it'}</Label>
                  <Choice
                    id="wanted-monitor"
                    value={entry.monitor}
                    onChange={(v) => void update({ monitor: v as Schemas['UpdateWanted']['monitor'] })}
                    options={
                      entry.kind === 'show'
                        ? [
                            { value: 'all', label: 'All episodes' },
                            { value: 'future', label: 'Only new episodes' },
                            { value: 'some', label: 'Only those checked' },
                            { value: 'none', label: 'None' },
                          ]
                        : [
                            { value: 'all', label: entry.kind === 'album' ? 'Yes' : 'Yes, and upgrade it' },
                            { value: 'none', label: 'Not now' },
                          ]
                    }
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="wanted-profile">Quality</Label>
                  <Choice
                    id="wanted-profile"
                    value={String(entry.quality_profile_id ?? '')}
                    onChange={(v) => void update({ quality_profile_id: v ? Number(v) : null })}
                    options={[{ value: '', label: `Library default${libraryProfile ? ` (${libraryProfile.name})` : ''}` }, ...profiles.map((p) => ({ value: String(p.id), label: p.name }))]}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={entry.monitor === 'none' || searching} onClick={() => void searchNow()}>
                  <Search /> {searching ? 'Looking…' : 'Grab the best match'}
                </Button>
                <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setRemoving(true)}>
                  <Trash2 /> Remove from wanted
                </Button>
              </div>
            </div>
          </header>

          {entry.kind !== 'show' && (
            <section aria-labelledby="wanted-releases" className="flex flex-col gap-3">
              <h2 id="wanted-releases" className="text-xl font-semibold">
                Releases
              </h2>
              <div className="rounded-xl bg-surface p-6">
                <ReleaseList wantedId={entry.id} onGrabbed={() => void load()} />
              </div>
            </section>
          )}

          {seasons.map(([season, episodes]) => (
            <section key={season} aria-labelledby={`season-${season}`} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id={`season-${season}`} className="text-xl font-semibold">
                  {season === 0 ? 'Specials' : `Season ${season}`}
                </h2>
                <Button variant="ghost" size="sm" aria-expanded={releasesFor === `s${season}`} onClick={() => toggleReleases(`s${season}`)}>
                  Find season packs
                </Button>
              </div>
              {releasesFor === `s${season}` && (
                <div className="rounded-xl bg-surface p-6">
                  <ReleaseList wantedId={entry.id} season={season} onGrabbed={() => void load()} />
                </div>
              )}
              <ul className="flex flex-col rounded-xl bg-surface">
                {episodes.map((e) => {
                  const status = episodeStatus(e)
                  const download = e.status === 'downloading' ? downloadOf(e) : undefined
                  const key = `s${e.season}e${e.episode}`
                  return (
                    <li key={`${e.season}-${e.episode}`} className="border-b px-5 py-3 last:border-b-0">
                      <div className="flex items-center gap-4">
                        <input
                          type="checkbox"
                          checked={e.monitored}
                          className="size-4 shrink-0 accent-[var(--primary)]"
                          aria-label={`Get ${episodeCode(e.season, e.episode)}`}
                          onChange={(event) => void update({ episodes: [{ season: e.season ?? 0, episode: e.episode ?? 0, monitored: event.target.checked }] })}
                        />
                        <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                          <p className={cn('truncate sm:flex-1', !e.monitored && 'text-muted-foreground')}>
                            <span className="mr-3 text-sm text-muted-foreground tabular-nums">{episodeCode(e.season, e.episode)}</span>
                            {e.title}
                          </p>
                          {download ? (
                            <DownloadLine d={download} />
                          ) : (
                            <p className={cn('text-sm', status.tone)}>
                              {status.label}
                              {qualityLabel(e.quality) && ` · ${qualityLabel(e.quality)}`}
                            </p>
                          )}
                        </div>
                        <Button variant="ghost" size="sm" aria-expanded={releasesFor === key} onClick={() => toggleReleases(key)}>
                          Releases
                        </Button>
                      </div>
                      {releasesFor === key && (
                        <div className="mt-3">
                          <ReleaseList wantedId={entry.id} season={e.season} episode={e.episode} onGrabbed={() => void load()} />
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </>
      )}

      <AlertDialog open={removing} onOpenChange={setRemoving}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Stop wanting {entry?.title}?</AlertDialogTitle>
            <AlertDialogDescription>Lithium stops looking for it. Files in your library and downloads in progress are kept.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void remove()}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
