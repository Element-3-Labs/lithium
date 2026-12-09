import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import Choice from '@/components/Choice'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'
import { cn } from '@/lib/utils'

type Filters = Schemas['Filters']
type Announce = Schemas['Announce']
type Library = Pick<Schemas['Library'], 'id' | 'name'>

/** What counts as new, in the server's order, and its default (all but specials). */
const PARTS: { key: keyof Announce; label: string; hint?: string }[] = [
  { key: 'movies', label: 'Movies' },
  { key: 'shows', label: 'New shows' },
  { key: 'seasons', label: 'New seasons', hint: 'Of shows already in the library' },
  { key: 'specials', label: 'Specials', hint: 'Season 0: extras, behind the scenes' },
  { key: 'albums', label: 'Albums' },
  { key: 'videos', label: 'Videos' },
]
export const DEFAULT_ANNOUNCE: Announce = { movies: true, shows: true, seasons: true, specials: false, albums: true, videos: true }

/** Genres shown to choose from: the most common ones. */
const GENRES_SHOWN = 40

/** The genres of `libraries`, most titles first. */
export function useGenres(libraries: Library[]): string[] {
  const [genres, setGenres] = useState<string[]>([])
  const ids = libraries.map((l) => l.id).join(',')
  useEffect(() => {
    if (!ids) return
    void Promise.all(
      ids.split(',').map((id) => unwrap(api().GET('/api/v1/libraries/{id}/genres', { params: { path: { id: Number(id) } } })).catch(() => [])),
    ).then((lists) => {
      const counts = new Map<string, number>()
      for (const { label, count } of lists.flat()) counts.set(label, (counts.get(label) ?? 0) + count)
      setGenres([...counts].sort((a, b) => b[1] - a[1]).map(([label]) => label))
    })
  }, [ids])
  return genres
}

const SAME = [
  { value: 'same', label: 'As above' },
  { value: 'own', label: 'Choose' },
]

/**
 * Which new titles are told: libraries, genres to skip, what counts as new. With `inherit` (a
 * channel), each part is "As above" (the person's) or chosen here.
 */
export default function NewTitleFilters({
  // A server from before these filters sends none: everything new, as there.
  filters = {},
  onChange,
  libraries,
  genres,
  inherit,
  name,
  disabled,
}: {
  filters?: Filters
  onChange: (filters: Filters) => void
  /** Libraries to choose from; none: no library choice here (server channels have their own). */
  libraries?: Library[]
  genres: string[]
  inherit?: Filters
  /** Ends each control's label: "on Telegram". */
  name?: string
  disabled?: boolean
}) {
  const on = name ? ` on ${name}` : ''
  /** A part, chosen here or as above (`inherit`). */
  function part<K extends keyof Filters>(key: K, title: string, body: (value: NonNullable<Filters[K]>) => React.ReactNode, fallback: NonNullable<Filters[K]>) {
    const own = filters[key] != null
    const value = (filters[key] ?? inherit?.[key] ?? fallback) as NonNullable<Filters[K]>
    return (
      <fieldset className="flex flex-col gap-3" disabled={disabled}>
        <div className="flex items-center justify-between gap-6">
          <legend className="text-sm font-medium text-muted-foreground">{title}</legend>
          {inherit && (
            <Choice
              value={own ? 'own' : 'same'}
              options={SAME}
              onChange={(choice) => onChange({ ...filters, [key]: choice === 'own' ? value : null })}
              aria-label={`${title}${on}`}
            />
          )}
        </div>
        {(!inherit || own) && body(value)}
      </fieldset>
    )
  }

  const shown = genres.slice(0, GENRES_SHOWN)
  return (
    <div className="flex flex-col gap-6">
      {libraries &&
        part(
          'libraries',
          'Libraries',
          (chosen) => <LibraryChoice libraries={libraries} chosen={chosen.length ? chosen : null} on={on} onChange={(ids) => onChange({ ...filters, libraries: ids ?? (inherit ? [] : null) })} />,
          [],
        )}
      {part(
        'skip_genres',
        'Genres to skip',
        (skipped) =>
          shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">No genres yet: they come with the titles’ details.</p>
          ) : (
            <ul className="flex flex-wrap gap-2" aria-label={`Genres to skip${on}`}>
              {[...new Set([...skipped, ...shown])].map((genre) => {
                const skip = skipped.some((s) => s.toLowerCase() === genre.toLowerCase())
                return (
                  <li key={genre}>
                    <button
                      type="button"
                      aria-pressed={skip}
                      onClick={() => onChange({ ...filters, skip_genres: skip ? skipped.filter((s) => s.toLowerCase() !== genre.toLowerCase()) : [...skipped, genre] })}
                      className={cn(
                        'rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-3 focus-visible:outline-ring',
                        skip ? 'border-danger/40 bg-danger/15 text-foreground line-through decoration-danger/70' : 'border-border text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {genre}
                    </button>
                  </li>
                )
              })}
            </ul>
          ),
        [],
      )}
      {part(
        'announce',
        'What counts as new',
        (announce) => (
          <div className="flex flex-col gap-3">
            {PARTS.map(({ key, label, hint }) => (
              <label key={key} className="flex cursor-pointer items-start justify-between gap-6 text-sm">
                <span>
                  <span className="block">{label}</span>
                  {hint && <span className="block text-muted-foreground">{hint}</span>}
                </span>
                <Switch checked={announce[key]} onCheckedChange={(v) => onChange({ ...filters, announce: { ...announce, [key]: v } })} aria-label={`${label}${on}`} />
              </label>
            ))}
          </div>
        ),
        DEFAULT_ANNOUNCE,
      )}
    </div>
  )
}

/** "Every library", or chosen ones (at least one). `null`: every library. */
export function LibraryChoice({ libraries, chosen, on, onChange }: { libraries: Library[]; chosen: number[] | null; on: string; onChange: (ids: number[] | null) => void }) {
  const every = chosen === null
  return (
    <div className="flex flex-col gap-3">
      <label className="flex cursor-pointer items-start justify-between gap-6 text-sm">
        <span>
          <span className="block">Every library</span>
          <span className="block text-muted-foreground">Turn off to choose.</span>
        </span>
        <Switch checked={every} onCheckedChange={(v) => onChange(v ? null : libraries.map((l) => l.id))} aria-label={`Every library${on}`} />
      </label>
      {!every &&
        libraries.map((library) => (
          <label key={library.id} className="flex cursor-pointer items-center justify-between gap-6 pl-4 text-sm">
            <span>{library.name}</span>
            <Switch
              checked={chosen.includes(library.id)}
              // The last one off means none: keep at least one (every library is the switch above).
              disabled={chosen.length === 1 && chosen.includes(library.id)}
              onCheckedChange={(v) => onChange(v ? [...chosen, library.id] : chosen.filter((id) => id !== library.id))}
              aria-label={`${library.name}${on}`}
            />
          </label>
        ))}
    </div>
  )
}
