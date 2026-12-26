import type { Schemas } from '@lithium/api-client'
import { ApiError, unwrap } from '@lithium/core'
import { toast } from 'sonner'
import { appKind } from './connection'
import { groupFiles, guessEpisode, guessTitle, guessTrack, isMedia, stem } from './importFiles'
import { titlePath } from './requests'
import { api } from './servers'
import { createStore } from './store'
import { uploadFetch } from './uploadFetch'

/** Pieces a file is sent in: a cut loses little, and proxies that limit a request's size take them. */
export const CHUNK = 32 * 1024 * 1024

/** The part of a file to send next, or null when it is all there. */
export const nextPiece = (size: number, received: number): [number, number] | null => (received >= size ? null : [received, Math.min(size, received + CHUNK)])

export type FileFields = { season: string; episode: string; disc: string; track: string; title: string }
/** A title chosen from the provider (`provider_id`) or from the library (`item_id`). */
export type Chosen = { provider_id?: string; item_id?: number; title: string; artist?: string | null; year?: number | null; poster_url?: string | null }
export type ImportForm = {
  mode: 'match' | 'hand'
  chosen: Chosen | null
  title: string
  artist: string
  year: string
  air_date: string
  tagline: string
  overview: string
  genres: string
  studios: string
  poster: File | null
  /** By place in the files. */
  files: FileFields[]
}

/** One title being imported. */
export type MediaImport = {
  key: string
  server: string
  library: { id: number; name: string; kind: string }
  files: File[]
  /** The server's id for it, once it has answered. */
  id: string | null
  /** Bytes received, by file. */
  received: number[]
  form: ImportForm
  /** The form was sent: it goes in the library as soon as the upload ends. */
  described: boolean
  state: 'uploading' | 'uploaded' | 'adding'
  /** The connection was lost; it tries again by itself. */
  waiting: boolean
  /** What stops it: shown in its form. */
  error: string | null
}

export const mediaImports = createStore<MediaImport[]>([])
/** The dialog: open on a server, with the library and files it was opened with. */
export const importDialog = createStore<{ server: string; library?: number; files?: File[] } | null>(null)
export const openImport = (server: string, library?: number, files?: File[]) => importDialog.set({ server, library, files })

/** Libraries are managed from the desktop app or a browser on a computer: that is where the files are too. */
export const canImport = () => ['desktop', 'browser'].includes(appKind())

const controllers = new Map<string, AbortController>()
/** Uploads go one after the other: together they would only slow each other. */
let line: Promise<unknown> = Promise.resolve()

const find = (key: string) => mediaImports.get().find((i) => i.key === key)
function patch(key: string, change: Partial<MediaImport>) {
  mediaImports.set((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i)))
}
export function patchForm(key: string, change: Partial<ImportForm>) {
  mediaImports.set((list) => list.map((i) => (i.key === key ? { ...i, form: { ...i.form, ...change } } : i)))
}

function newForm(kind: string, files: File[]): ImportForm {
  const { title, year } = guessTitle(files[0]!.name)
  const media = files.filter((f) => isMedia(kind, f.name))
  return {
    // Other videos have no provider.
    mode: kind === 'other' ? 'hand' : 'match',
    chosen: null,
    title: kind === 'music' ? '' : title,
    artist: '',
    year: kind === 'music' ? '' : year,
    air_date: '',
    tagline: '',
    overview: '',
    genres: '',
    studios: '',
    poster: null,
    files: files.map((f) => {
      const n = Math.max(0, media.indexOf(f))
      const empty = { season: '', episode: '', disc: '', track: '', title: '' }
      return kind === 'shows' ? { ...empty, ...guessEpisode(f.name, n) } : kind === 'music' ? { ...empty, ...guessTrack(f.name, n) } : empty
    }),
  }
}

/** Starts uploading `files`, one import for each title they make. Returns the files left out. */
export function addFiles(server: string, library: { id: number; name: string; kind: string }, files: File[]): File[] {
  const { groups, skipped } = groupFiles(library.kind, files)
  const added = groups.map((group): MediaImport => ({
    key: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
    server,
    library,
    files: group,
    id: null,
    received: group.map(() => 0),
    form: newForm(library.kind, group),
    described: false,
    state: 'uploading',
    waiting: false,
    error: null,
  }))
  mediaImports.set((list) => [...list, ...added])
  for (const { key } of added) line = line.then(() => upload(key)).catch(() => {})
  return skipped
}

const size = (files: { size: number }[]) => files.reduce((sum, f) => sum + f.size, 0)
/** How much of the uploads is done, 0 to 1. */
export function progress(list: MediaImport[]): number {
  const total = size(list.flatMap((i) => i.files))
  return total ? list.reduce((sum, i) => sum + i.received.reduce((a, b) => a + b, 0), 0) / total : 0
}

/** Whether an unfinished import on the server is of these very files. */
export const sameFiles = (there: { name: string; size: number }[], here: { name: string; size: number }[]) => there.length === here.length && there.every((f, n) => f.size === here[n]!.size && f.name.toLowerCase() === here[n]!.name.toLowerCase())

/** The connection failed or the server is restarting: worth another try. */
const passing = (e: unknown) => e instanceof ApiError && [0, 409, 429, 502, 503, 504].includes(e.status)

/** Runs `step` until it works; what can't pass by itself is thrown. */
async function insist<T>(key: string, signal: AbortSignal, step: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    signal.throwIfAborted()
    try {
      const done = await step()
      if (find(key)?.waiting) patch(key, { waiting: false })
      return done
    } catch (e) {
      if (signal.aborted || !passing(e)) throw e
      patch(key, { waiting: true })
      await new Promise((resolve) => setTimeout(resolve, Math.min(15_000, 1000 * 2 ** tries)))
    }
  }
}

async function upload(key: string) {
  const start = find(key)
  if (!start) return
  const { server, library, files } = start
  const controller = new AbortController()
  controllers.set(key, controller)
  const { signal } = controller
  try {
    const there = await insist(key, signal, async () => {
      // The same files left half sent (the app was closed): they go on from there.
      const used = new Set(mediaImports.get().map((i) => i.id))
      const list = await unwrap(api(server).GET('/api/v1/imports'))
      const left = list.find((i) => i.library_id === library.id && i.state === 'uploading' && !used.has(i.id) && sameFiles(i.files, files))
      return left ?? (await unwrap(api(server).POST('/api/v1/imports', { body: { library_id: library.id, files: files.map((f) => ({ name: f.name, size: f.size })) } })))
    })
    const id = there.id
    patch(key, { id, received: there.files.map((f) => f.received) })
    for (const [n, file] of files.entries()) {
      let received = there.files[n]!.received
      const at = (bytes: number) => patch(key, { received: find(key)?.received.map((r, m) => (m === n ? bytes : r)) ?? [] })
      for (let piece = nextPiece(file.size, received); piece; piece = nextPiece(file.size, received)) {
        let asked = false
        await insist(key, signal, async () => {
          // After a failure, the server says how much came through.
          if (asked) received = (await unwrap(api(server).GET('/api/v1/imports/{id}', { params: { path: { id } } }))).files[n]!.received
          asked = true
          const [from, to] = nextPiece(file.size, received) ?? [file.size, file.size]
          if (from === to) return
          const blob = file.slice(from, to)
          await unwrap(
            api(server).PUT('/api/v1/imports/{id}/files/{n}', {
              params: { path: { id, n }, query: { offset: from } },
              body: blob as never,
              bodySerializer: (b: unknown) => b as Blob,
              headers: { 'Content-Type': 'application/octet-stream' },
              signal,
              fetch: uploadFetch(blob, (fraction) => at(from + Math.floor(fraction * (to - from)))),
            }),
          )
          received = to
        })
        at(received)
      }
    }
    patch(key, { state: 'uploaded' })
    if (library.kind === 'music') await readTags(key, id)
    void add(key)
  } catch (e) {
    if (!signal.aborted) patch(key, { error: (e as Error).message, described: false, waiting: false })
  } finally {
    controllers.delete(key)
  }
}

/** Fills what an album's own tags say, where nothing was typed. */
async function readTags(key: string, id: string) {
  const found = await unwrap(api(find(key)?.server).GET('/api/v1/imports/{id}', { params: { path: { id } } })).catch(() => null)
  const now = find(key)
  if (!found || !now || now.described) return
  const { form } = now
  const first = found.files.find((f) => f.tags?.album || f.tags?.artist)?.tags
  patchForm(key, {
    title: form.title || first?.album || '',
    artist: form.artist || first?.artist || '',
    year: form.year || (first?.year ? String(first.year) : ''),
    genres: form.genres || first?.genre?.replaceAll(';', ',') || '',
    files: form.files.map((fields, n) => {
      const tags = found.files[n]?.tags
      const guess = guessTrack(now.files[n]!.name, n)
      // Typed since: kept.
      if (!tags || fields.title !== guess.title) return fields
      return { ...fields, title: tags.title || fields.title, track: tags.track ? String(tags.track) : fields.track, disc: tags.disc ? String(tags.disc) : fields.disc }
    }),
  })
}

const words = (text: string) =>
  text
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean)
const number = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : undefined)

/** What the form says, as the server takes it. */
export function finishBody(kind: string, files: { name: string }[], form: ImportForm): Schemas['FinishImport'] {
  const rows = files.flatMap((f, n): Schemas['FileInfo'][] => {
    if (!isMedia(kind, f.name)) return []
    const { season, episode, disc, track, title } = form.files[n]!
    if (kind === 'shows') return [{ file: n, season: number(season), episode: number(episode), title: title.trim() || undefined }]
    if (kind === 'music') return [{ file: n, disc: number(disc), track: number(track), title: title.trim() || undefined }]
    return []
  })
  const { chosen } = form
  if (form.mode === 'match' && chosen) return chosen.item_id ? { item_id: chosen.item_id, files: rows } : { provider_id: chosen.provider_id, artist: chosen.artist ?? undefined, files: rows }
  return {
    artist: kind === 'music' ? form.artist.trim() : undefined,
    files: rows,
    details: {
      title: form.title,
      year: number(form.year),
      air_date: form.air_date || undefined,
      tagline: form.tagline,
      overview: form.overview,
      genres: words(form.genres),
      studios: words(form.studios),
    },
  }
}

/** The form is done: the title goes in the library now, or once it is uploaded. */
export function describe(key: string) {
  const now = find(key)
  patch(key, { described: true, error: null })
  // Its upload was refused: tried again.
  if (now?.state === 'uploading' && now.error) line = line.then(() => upload(key)).catch(() => {})
  void add(key)
}

async function add(key: string) {
  const now = find(key)
  if (!now?.described || now.state !== 'uploaded' || !now.id) return
  patch(key, { state: 'adding' })
  const { server, library, form } = now
  const path = { params: { path: { id: now.id } } }
  try {
    if (form.mode === 'hand' && form.poster)
      await unwrap(
        api(server).PUT('/api/v1/imports/{id}/poster', { ...path, body: form.poster as never, bodySerializer: (b: unknown) => b as Blob, headers: { 'Content-Type': form.poster.type } }),
      )
    await unwrap(api(server).POST('/api/v1/imports/{id}/finish', { ...path, body: finishBody(library.kind, now.files, form) }))
    // Copying to a network share takes minutes: asked until it ends, through a lost connection too.
    for (;;) {
      const import_ = await unwrap(api(server).GET('/api/v1/imports/{id}', path)).catch((e: unknown) => {
        if (passing(e)) return null
        throw e
      })
      if (import_?.state === 'failed') throw new Error(import_.error ?? 'It could not be added.')
      // A restart in the middle: everything is there, to add again.
      if (import_?.state === 'uploading') throw new Error('The server restarted while adding it. Add it again.')
      if (import_?.state === 'done') {
        const title = (form.mode === 'match' && form.chosen?.title) || form.title
        const open = import_.item_id
        toast.success(`${title} is in ${library.name}`, open ? { action: { label: 'Open', onClick: () => goTo(titlePath(server, open)) } } : undefined)
        mediaImports.set((list) => list.filter((i) => i.key !== key))
        void api(server).DELETE('/api/v1/imports/{id}', path).catch(() => {})
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  } catch (e) {
    const message = (e as Error).message
    patch(key, { state: 'uploaded', described: false, error: message })
    if (!importDialog.get()) toast.error(`${stem(now.files[0]!.name)} wasn’t added: ${message}`, { action: { label: 'Fix it', onClick: () => openImport(server) } })
  }
}

/** Opens a page from outside React; set by the dialog's host. */
let goTo = (path: string) => location.assign(path)
export const setImportNav = (nav: (path: string) => void) => void (goTo = nav)

/** Stops an import and deletes what was uploaded. */
export async function cancelImport(key: string) {
  const now = find(key)
  if (!now) return
  controllers.get(key)?.abort(new DOMException('Aborted', 'AbortError'))
  mediaImports.set((list) => list.filter((i) => i.key !== key))
  if (now.id) await unwrap(api(now.server).DELETE('/api/v1/imports/{id}', { params: { path: { id: now.id } } })).catch((e: Error) => toast.error(e.message))
}

/** Asks before the window closes while something is being uploaded. */
export function guardUploads() {
  const ask = (e: BeforeUnloadEvent) => {
    if (mediaImports.get().some((i) => i.state === 'uploading' && !i.error)) e.preventDefault()
  }
  addEventListener('beforeunload', ask)
  return () => removeEventListener('beforeunload', ask)
}
