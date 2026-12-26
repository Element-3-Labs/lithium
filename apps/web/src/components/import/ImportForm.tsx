import type { Schemas } from '@lithium/api-client'
import { formatBytes, unwrap } from '@lithium/core'
import { ImageUp, Plus, Search } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import MatchResults, { type MatchResult } from '@/components/MatchResults'
import MetadataFields from '@/components/title/MetadataFields'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { isMedia } from '@/lib/importFiles'
import { cancelImport, type Chosen, describe, type FileFields, importDialog, type MediaImport, patchForm, progress } from '@/lib/mediaImport'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
import { api } from '@/lib/servers'
import { cn } from '@/lib/utils'

const PROVIDER: Record<string, string> = { movies: 'TMDB', shows: 'TVmaze', music: 'MusicBrainz' }
const WORD: Record<string, string> = { movies: 'movie', shows: 'show', music: 'album', other: 'video' }
const SEARCH: Record<string, 'movie' | 'show' | 'album'> = { movies: 'movie', shows: 'show', music: 'album' }
const TYPING_MS = 400
const MAX_POSTER = 10 * 1024 * 1024

/** What one import is: matched to its provider's title, or described by hand; and its episodes or tracks. */
export default function ImportForm({ item, position, total, onMore, onDone }: { item: MediaImport; position: number; total: number; onMore: () => void; onDone: () => void }) {
  const { form, library } = item
  const word = WORD[library.kind]!
  const set = (change: Partial<MediaImport['form']>) => patchForm(item.key, change)
  const byHand = form.mode === 'hand'
  const grouped = library.kind === 'shows' || library.kind === 'music'
  const ready = byHand ? !!form.title.trim() && (library.kind !== 'music' || !!form.artist.trim()) : !!form.chosen
  const bytes = item.files.reduce((sum, f) => sum + f.size, 0)

  // The search field that had the focus is gone: on to the episodes or tracks, else the button.
  const root = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (form.chosen) root.current?.querySelector<HTMLElement>('fieldset input, button[type=submit]')?.focus()
  }, [form.chosen])

  return (
    <form
      ref={root}
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        describe(item.key)
        onDone()
      }}
    >
      <DialogHeader>
        <DialogTitle className="text-xl">
          What is this {word}?{total > 1 && <span className="ml-2 text-base font-normal text-muted-foreground tabular-nums">{`${position} of ${total}`}</span>}
        </DialogTitle>
        <DialogDescription className="break-all">
          {item.files[0]!.name}
          {item.files.length > 1 && ` and ${item.files.length - 1} more`} · {formatBytes(bytes)} · into {library.name}
        </DialogDescription>
      </DialogHeader>

      <UploadLine item={item} />
      {item.error && (
        <p className="text-sm text-danger" role="alert">
          {item.error}
        </p>
      )}

      {PROVIDER[library.kind] && (
        <Tabs value={form.mode} onValueChange={(mode) => set({ mode: mode as 'match' | 'hand' })}>
          <TabsList>
            <TabsTrigger value="match">Find it on {PROVIDER[library.kind]}</TabsTrigger>
            <TabsTrigger value="hand">Describe it myself</TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      {byHand ? <ByHand item={item} /> : <Match item={item} />}
      {grouped && (byHand || form.chosen) && <FileRows item={item} />}

      <DialogFooter className="items-center">
        <Button type="button" variant="ghost" size="lg" className="sm:mr-auto" onClick={() => void cancelImport(item.key)}>
          Don’t import {total > 1 ? 'this one' : 'it'}
        </Button>
        <Button type="button" variant="ghost" size="lg" onClick={onMore}>
          <Plus /> More files
        </Button>
        <Button type="submit" size="lg" disabled={!ready}>
          Add to {library.name}
        </Button>
      </DialogFooter>
    </form>
  )
}

function UploadLine({ item }: { item: MediaImport }) {
  const percent = Math.floor(progress([item]) * 100)
  const failed = item.state === 'uploading' && !!item.error
  const text = failed ? 'The upload stopped' : item.state !== 'uploading' ? 'Uploaded' : item.waiting ? 'Connection lost. The upload goes on by itself when the server answers.' : item.id ? `Uploading… ${percent} %` : 'Waiting for its turn to upload'
  return (
    <div className="flex flex-col gap-2">
      <Progress value={percent} aria-label="Upload" />
      <p className="text-sm text-muted-foreground tabular-nums">{text}</p>
    </div>
  )
}

/** The provider's titles, and for a show or an album those the library has already: new files join them. */
function Match({ item }: { item: MediaImport }) {
  const { server, library, form } = item
  const kind = SEARCH[library.kind]!
  const [query, setQuery] = useState([form.title, form.year].filter(Boolean).join(' '))
  const [results, setResults] = useState<(MatchResult & Chosen & { here?: boolean; provider_id: string })[] | null>(null)
  const [highlighted, setHighlighted] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const latest = useRef(0)
  const typing = useRef<ReturnType<typeof setTimeout> | null>(null)
  const typed = useRef(false)
  const field = useRef<HTMLInputElement>(null)

  async function search(text = query) {
    if (typing.current) clearTimeout(typing.current)
    typing.current = null
    const call = ++latest.current
    const q = text.trim()
    if (!q) return setResults(null)
    setBusy(true)
    setError('')
    // A year at the end ranks the results: the providers search titles only.
    const year = q.match(/^(.+?)\s+\(?((?:19|20)\d{2})\)?$/)
    const title = year?.[1] ?? q
    const local = kind === 'movie' ? Promise.resolve([]) : unwrap(api(server).GET('/api/v1/search', { params: { query: { q: title, kind, limit: 20 } } })).catch(() => [] as Schemas['Item'][])
    try {
      const [mine, found] = await Promise.all([local, unwrap(api(server).GET('/api/v1/discover/search', { params: { query: { kind, q: title } } }))])
      if (call !== latest.current) return
      setResults([...here(mine), ...found.sort((a, b) => Number(String(b.year) === year?.[2]) - Number(String(a.year) === year?.[2]))])
    } catch (e) {
      const mine = await local
      if (call !== latest.current) return
      setError((e as Error).message)
      setResults(here(mine))
    }
    setHighlighted(0)
    setBusy(false)
  }
  const here = (items: Schemas['Item'][]) =>
    items.filter((i) => i.library_id === library.id).map((i) => ({ provider_id: `here-${i.id}`, item_id: i.id, title: i.title, artist: i.artist_name, year: i.year, poster_url: null, overview: i.overview, here: true }))

  // An album's title comes with its tags, once uploaded: searched unless something was typed.
  useEffect(() => {
    if (typed.current || form.chosen) return
    const text = [form.artist && kind === 'album' ? form.artist : '', form.title, kind === 'album' ? '' : form.year].filter(Boolean).join(' ')
    setQuery(text)
    void search(text)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.title, form.artist, form.chosen])
  useEffect(
    () => () => {
      latest.current++
      if (typing.current) clearTimeout(typing.current)
    },
    [],
  )
  useEffect(() => {
    if (!form.chosen) field.current?.focus()
  }, [form.chosen])

  function choose(r: NonNullable<typeof results>[number]) {
    patchForm(item.key, { chosen: { ...(r.item_id ? { item_id: r.item_id } : { provider_id: r.provider_id }), title: r.title, artist: r.artist, year: r.year, poster_url: r.poster_url } })
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const count = results?.length ?? 0
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) {
      event.preventDefault()
      const next = (highlighted + (event.key === 'ArrowDown' ? 1 : count - 1)) % count
      setHighlighted(next)
      document.getElementById(`match-result-${next}`)?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (typing.current || !count) void search()
      else if (!busy && results?.[highlighted]) choose(results[highlighted])
    }
  }

  if (form.chosen) {
    const { chosen } = form
    return (
      <div className="flex items-center gap-4 rounded-lg bg-surface p-3">
        {chosen.poster_url ? <img src={chosen.poster_url} alt="" referrerPolicy="no-referrer" className="aspect-[2/3] w-14 flex-none rounded object-cover" /> : <span className="aspect-[2/3] w-14 flex-none rounded bg-surface-raised" />}
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {chosen.title} {chosen.year && <span className="font-normal text-muted-foreground">{chosen.year}</span>}
          </p>
          {chosen.artist && <p className="text-sm text-muted-foreground">{chosen.artist}</p>}
          <p className="text-sm text-muted-foreground">{chosen.item_id ? `Already in ${library.name}: these files join it.` : `Its info and artwork come from ${PROVIDER[library.kind]}.`}</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => patchForm(item.key, { chosen: null })}>
          Change
        </Button>
      </div>
    )
  }
  const shown = !!results?.length
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="import-query">Title</Label>
        <div className="flex gap-3">
          <Input
            ref={field}
            id="import-query"
            value={query}
            onChange={(event) => {
              typed.current = true
              const text = event.target.value
              setQuery(text)
              if (typing.current) clearTimeout(typing.current)
              typing.current = setTimeout(() => void search(text), TYPING_MS)
            }}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={shown}
            aria-controls="match-results"
            aria-activedescendant={shown ? `match-result-${highlighted}` : undefined}
            className="h-11 flex-1"
          />
          <Button type="button" variant="secondary" size="lg" className="h-11" disabled={busy} onClick={() => void search()}>
            <Search /> Search
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">↓ and ↑ pick a result, Enter chooses it.</p>
      </div>
      <div className="-mx-2 max-h-80 min-h-16 overflow-y-auto px-2" aria-live="polite" aria-busy={busy}>
        {error && (
          <p className="mb-3 text-sm text-danger" role="alert">
            {error}{' '}
            {kind === 'movie' && /key/i.test(error) && (
              <Link to={serverPath(server, '/settings/metadata')} className="text-foreground underline underline-offset-4" onClick={() => importDialog.set(null)}>
                Posters and info
              </Link>
            )}
          </p>
        )}
        {busy && !shown && <p className="text-sm text-muted-foreground">Searching…</p>}
        {results?.length === 0 && !busy && !error && <p className="text-sm text-muted-foreground">Nothing found. Try another title, or describe it yourself.</p>}
        {results && shown && <MatchResults results={results} highlighted={highlighted} busy={busy} note={(r) => (r.here ? `In ${library.name}` : null)} onHighlight={setHighlighted} onChoose={choose} />}
      </div>
    </div>
  )
}

/** Name, info and picture, kept in an NFO file beside the media. */
function ByHand({ item }: { item: MediaImport }) {
  const { form, library } = item
  const music = library.kind === 'music'
  const { title, artist, year, air_date, tagline, overview, genres, studios } = form
  const fields = music ? { title, artist, year, overview, genres } : { title, year, air_date, tagline, overview, genres, studios }
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">Lithium saves this in a file beside the media, and never replaces it with another title’s info.</p>
      <Poster item={item} music={music} />
      <MetadataFields id="import" fields={fields} show={library.kind === 'shows'} autoFocus set={(name) => (value) => patchForm(item.key, { [name]: value })} />
    </div>
  )
}

function Poster({ item, music }: { item: MediaImport; music: boolean }) {
  const { poster } = item.form
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!poster) return setPreview(null)
    const url = URL.createObjectURL(poster)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [poster])
  const word = music ? 'cover' : 'poster'
  return (
    <div className="flex items-center gap-4">
      <span className={cn('grid w-20 flex-none place-items-center overflow-hidden rounded-lg bg-surface-raised text-muted-foreground', music ? 'aspect-square' : 'aspect-[2/3]')}>
        {preview ? <img src={preview} alt={`The ${word} chosen`} className="size-full object-cover" /> : <ImageUp className="size-6" aria-hidden />}
      </span>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-import-poster
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          if (file.size > MAX_POSTER) return setError('A picture is at most 10 MB.')
          setError('')
          patchForm(item.key, { poster: file })
        }}
      />
      <div className="flex flex-col items-start gap-1">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => input.current?.click()}>
            {poster ? `Change the ${word}…` : `Add a ${word}…`}
          </Button>
          {poster && (
            <Button type="button" variant="ghost" onClick={() => patchForm(item.key, { poster: null })}>
              Remove
            </Button>
          )}
        </div>
        <span className={cn('text-sm text-muted-foreground', error && 'text-danger')} role={error ? 'alert' : undefined}>
          {error || `JPEG, PNG or WebP, ${music ? 'square' : 'upright (2:3)'}.`}
        </span>
      </div>
    </div>
  )
}

/** Each episode's or track's number and title. */
function FileRows({ item }: { item: MediaImport }) {
  const { form, library, files } = item
  const shows = library.kind === 'shows'
  const matched = form.mode === 'match' && !form.chosen?.item_id
  const set = (n: number, change: Partial<FileFields>) => patchForm(item.key, { files: form.files.map((f, m) => (m === n ? { ...f, ...change } : f)) })
  const number = (n: number, name: 'season' | 'episode' | 'disc' | 'track', label: string, required: boolean) => (
    <label className="flex w-20 flex-none flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <Input value={form.files[n]![name]} onChange={(e) => set(n, { [name]: e.target.value.replace(/\D/g, '').slice(0, 4) })} inputMode="numeric" required={required} aria-label={`${label} of ${files[n]!.name}`} className="h-10 text-foreground" />
    </label>
  )
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-3 font-medium">{shows ? 'Episodes' : 'Tracks'}</legend>
      {files.map((file, n) =>
        isMedia(library.kind, file.name) ? (
          <div key={`${n}-${file.name}`} className="flex flex-col gap-2">
            <span className="truncate text-sm" title={file.name}>
              {file.name}
            </span>
            <div className="flex flex-wrap items-end gap-3">
              {shows ? (
                <>
                  {number(n, 'season', 'Season', true)}
                  {number(n, 'episode', 'Episode', true)}
                </>
              ) : (
                <>
                  {number(n, 'disc', 'Disc', false)}
                  {number(n, 'track', 'Track', false)}
                </>
              )}
              {/* A matched show's episodes have the provider's titles. */}
              {!(shows && matched) && (
                <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-muted-foreground">
                  Title
                  <Input value={form.files[n]!.title} onChange={(e) => set(n, { title: e.target.value })} maxLength={500} aria-label={`Title of ${file.name}`} className="h-10 text-foreground" />
                </label>
              )}
            </div>
          </div>
        ) : null,
      )}
    </fieldset>
  )
}
