import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import Choice from '@/components/Choice'
import KindPicker from '@/components/playlists/KindPicker'
import { Input } from '@/components/ui/input'
import { ServerImg } from '@/lib/image'
import { useLibraries } from '@/lib/libraries'
import { api } from '@/lib/servers'

export type SmartRules = Schemas['SmartRules']
export const NEW_RULES: SmartRules = { kinds: ['movie'], unwatched: true, sort: 'added', limit: 100 }
const ALL_KINDS = ['music', 'movie', 'episode', 'video']
const SORTS = [
  { value: 'added', label: 'Newest added first' },
  { value: 'title', label: 'By title' },
  { value: 'year', label: 'Newest year first' },
  { value: 'rating', label: 'Best rated first' },
  { value: 'random', label: 'In random order' },
]

/** A number field that's empty for "no limit". */
function NumberField({ label, value, onChange, min, max }: { label: string; value: number | null | undefined; onChange: (value: number | null) => void; min: number; max: number }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      {label}
      <Input type="number" inputMode="numeric" min={min} max={max} value={value ?? ''} onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))} className="h-10 w-32" />
    </label>
  )
}

/**
 * What fills a smart playlist, with a live answer: how many titles match on `server` and the first
 * ones. Every field is optional but the kinds.
 */
export default function RuleEditor({ server, value, onChange }: { server: string; value: SmartRules; onChange: (rules: SmartRules) => void }) {
  const { libraries } = useLibraries()
  const own = libraries.filter((l) => l.server === server)
  const [genres, setGenres] = useState<string[]>([])
  const [preview, setPreview] = useState<Schemas['SmartPreview'] | null>(null)
  const [error, setError] = useState('')
  const set = (patch: Partial<SmartRules>) => onChange({ ...value, ...patch })

  useEffect(() => {
    let live = true
    void Promise.all(own.map((l) => unwrap(api(server).GET('/api/v1/libraries/{id}/genres', { params: { path: { id: l.id } } })).catch(() => [])))
      .then((lists) => live && setGenres([...new Set(lists.flat().map((g) => g.label))].sort()))
    return () => {
      live = false
    }
  }, [server, own.length])
  // The answer follows the rules, a moment after the last change.
  const key = JSON.stringify(value)
  useEffect(() => {
    const timer = setTimeout(() => {
      unwrap(api(server).POST('/api/v1/playlists/smart/preview', { body: value }))
        .then((found) => (setPreview(found), setError('')))
        .catch((e: Error) => (setPreview(null), setError(e.message)))
    }, 350)
    return () => clearTimeout(timer)
  }, [server, key])

  return (
    <div className="flex flex-col gap-5">
      <KindPicker value={value.kinds.length === ALL_KINDS.length ? null : value.kinds} onChange={(kinds) => set({ kinds: kinds ?? ALL_KINDS })} />
      <div className="flex flex-wrap gap-4">
        <Choice aria-label="Library" value={String(value.libraries?.[0] ?? '')} onChange={(v) => set({ libraries: v ? [Number(v)] : [] })} options={[{ value: '', label: 'Every library' }, ...own.map((l) => ({ value: String(l.id), label: l.name }))]} />
        <Choice aria-label="Genre" value={value.genres?.[0] ?? ''} onChange={(v) => set({ genres: v ? [v] : [] })} options={[{ value: '', label: 'Any genre' }, ...genres.map((g) => ({ value: g, label: g }))]} />
        <Choice aria-label="Order" value={value.sort ?? 'added'} onChange={(sort) => set({ sort })} options={SORTS} />
      </div>
      <div className="flex flex-wrap gap-4">
        <NumberField label="From year" value={value.year_from} onChange={(year_from) => set({ year_from })} min={1800} max={3000} />
        <NumberField label="To year" value={value.year_to} onChange={(year_to) => set({ year_to })} min={1800} max={3000} />
        <NumberField label="Added in the last … days" value={value.added_within_days} onChange={(added_within_days) => set({ added_within_days })} min={1} max={36500} />
        <NumberField label="Rated at least (of 10)" value={value.min_rating} onChange={(min_rating) => set({ min_rating })} min={0} max={10} />
        <NumberField label="At most … minutes" value={value.max_length_minutes} onChange={(max_length_minutes) => set({ max_length_minutes })} min={1} max={10000} />
        <NumberField label="At most … titles" value={value.limit} onChange={(limit) => set({ limit: limit ?? 100 })} min={1} max={500} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!!value.unwatched} onChange={(event) => set({ unwatched: event.target.checked })} className="size-4 accent-[var(--primary)]" />
        Only what I haven’t watched or played
      </label>
      <div aria-live="polite" className="flex flex-col gap-3">
        {error ? (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        ) : (
          preview && (
            <>
              <p className="text-sm font-medium">{preview.count === 1 ? '1 title matches' : `${preview.count} titles match`}</p>
              <ul className="flex gap-3 overflow-x-auto pb-1" aria-label="First titles">
                {preview.items.map((item) => (
                  <li key={item.id} className="w-16 flex-none" title={item.title}>
                    <span className="block aspect-[2/3] overflow-hidden rounded-md bg-surface-raised">
                      {(item.poster_url ?? item.parent_id) != null && <ServerImg server={server} src={`${item.poster_url ?? `/api/v1/items/${item.parent_id}/images/poster?v=0`}&width=160`} alt={item.title} className="size-full object-cover" />}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )
        )}
      </div>
    </div>
  )
}

/** The rules as short phrases, for a smart playlist's page. */
export function ruleChips(rules: SmartRules, libraryName: (id: number) => string | undefined): string[] {
  const kinds: Record<string, string> = { music: 'Music', movie: 'Movies', episode: 'Episodes', video: 'Video clips' }
  return [
    rules.kinds.map((k) => kinds[k]).join(', '),
    ...(rules.libraries ?? []).map((id) => libraryName(id) ?? 'A library'),
    ...(rules.genres ?? []),
    rules.year_from != null && rules.year_to != null ? `${rules.year_from}–${rules.year_to}` : rules.year_from != null ? `From ${rules.year_from}` : rules.year_to != null ? `Up to ${rules.year_to}` : '',
    rules.added_within_days != null ? `Added in the last ${rules.added_within_days} days` : '',
    rules.unwatched ? 'Not watched yet' : '',
    rules.min_rating != null ? `Rated ${rules.min_rating}+` : '',
    rules.max_length_minutes != null ? `Up to ${rules.max_length_minutes} min` : '',
    SORTS.find((s) => s.value === rules.sort)?.label ?? '',
  ].filter(Boolean)
}
