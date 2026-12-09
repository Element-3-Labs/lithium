import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { type FormEvent, useEffect, useState } from 'react'
import { Link } from '@/lib/nav'
import Choice from '@/components/Choice'
import { NumberField } from '@/components/playlists/RuleEditor'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ServerImg } from '@/lib/image'
import { useLibraries } from '@/lib/libraries'
import { api } from '@/lib/servers'
import { cn } from '@/lib/utils'

type Item = Schemas['Item']
export type MixRules = Schemas['MixRules']

const PLAYED = [
  { value: 'any', label: 'Played or not' },
  { value: 'never', label: 'Never played' },
  { value: 'not_lately', label: 'Not played lately' },
]

/** A toggle chip: pressed or not, reachable with a D-pad. */
function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn('h-9 rounded-full border px-3.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring', pressed ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-surface-raised hover:bg-foreground/10')}
    >
      {children}
    </button>
  )
}

const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value])

/**
 * Makes a radio of a radio library, or edits one (`mix`): its name, which music it plays, the
 * Familiar ↔ New to you dial, and a preview of what it would play now.
 */
export default function MixForm({ server, library, mix, onSaved }: { server: string; library: number; mix?: Item | null; onSaved: (mix: Item) => void }) {
  const { libraries } = useLibraries()
  const music = libraries.filter((l) => l.server === server && l.kind === 'music')
  const [name, setName] = useState(mix?.title ?? '')
  const [rules, setRules] = useState<MixRules>(() => mix?.mix_rules ?? { discovery: 30 })
  const set = (patch: Partial<MixRules>) => setRules((now) => ({ ...now, ...patch }))
  const [genres, setGenres] = useState<string[]>([])
  const [preview, setPreview] = useState<Schemas['Playable'][] | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    unwrap(api(server).GET('/api/v1/radio/genres'))
      .then((found) => live && setGenres(found))
      .catch(() => live && setGenres([]))
    return () => {
      live = false
    }
  }, [server])
  // The preview follows the rules, a moment after the last change.
  const key = JSON.stringify(rules)
  useEffect(() => {
    let live = true
    const timer = setTimeout(() => {
      unwrap(api(server).POST('/api/v1/radio/next', { body: { source: { rules }, exclude: [] } }))
        .then((found) => live && (setPreview(found), setError('')))
        .catch((e: Error) => live && (setPreview(null), setError(e.message)))
    }, 350)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [server, key])

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const saved = mix
        ? await unwrap(api(server).PATCH('/api/v1/mixes/{id}', { params: { path: { id: mix.id } }, body: { name, rules } }))
        : await unwrap(api(server).POST('/api/v1/libraries/{id}/mixes', { params: { path: { id: library } }, body: { name, rules } }))
      onSaved(saved)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const discovery = rules.discovery ?? 30
  const chosenGenres = rules.genres ?? []
  const chosenLibraries = rules.libraries ?? []
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => void save(e)}>
      <div className="flex flex-col gap-2">
        <Label htmlFor="mix-name">Name</Label>
        <Input id="mix-name" data-arrival value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} placeholder="Late night house" className="h-11" />
      </div>
      {music.length > 1 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Libraries</legend>
          <div className="flex flex-wrap gap-2">
            {music.map((l) => (
              <Chip key={l.id} pressed={chosenLibraries.includes(l.id)} onClick={() => set({ libraries: toggle(chosenLibraries, l.id) })}>
                {l.name}
              </Chip>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">None chosen: all of them.</p>
        </fieldset>
      )}
      {genres.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Genres</legend>
          <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto p-1">
            {genres.map((g) => (
              <Chip key={g} pressed={chosenGenres.includes(g)} onClick={() => set({ genres: toggle(chosenGenres, g) })}>
                {g}
              </Chip>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">Any of those chosen; none chosen: every genre.</p>
        </fieldset>
      )}
      <div className="flex flex-wrap gap-4">
        <NumberField label="From year" value={rules.year_from} onChange={(year_from) => set({ year_from })} min={0} max={3000} />
        <NumberField label="To year" value={rules.year_to} onChange={(year_to) => set({ year_to })} min={0} max={3000} />
        <NumberField label="Your rating at least (of 10)" value={rules.min_own_rating} onChange={(min_own_rating) => set({ min_own_rating })} min={0} max={10} />
        <label className="flex flex-col gap-1.5 text-sm">
          Plays
          <Choice aria-label="Plays" value={rules.played ?? 'any'} onChange={(played) => set({ played: played as MixRules['played'] })} options={PLAYED} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!!rules.favorites_only} onChange={(e) => set({ favorites_only: e.target.checked })} className="size-4 accent-[var(--primary)]" />
        Only my favorites
      </label>
      <label className="flex flex-col gap-2 text-sm">
        <span className="font-medium">What it plays</span>
        <input type="range" min={0} max={100} step={10} value={discovery} onChange={(e) => set({ discovery: Number(e.target.value) })} aria-label="Familiar or new to you" aria-valuetext={discovery <= 30 ? 'Familiar' : discovery >= 70 ? 'New to you' : 'A bit of both'} className="w-full accent-primary" />
        <span className="flex justify-between text-muted-foreground" aria-hidden>
          <span>Familiar</span>
          <span>New to you</span>
        </span>
      </label>
      <div aria-live="polite" className="flex flex-col gap-2">
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : (
          preview && (
            <>
              <p className="text-sm font-medium">{preview.length ? 'It would play' : 'Nothing matches yet.'}</p>
              {preview.length > 0 && (
                <ul className="grid gap-1.5 sm:grid-cols-2" aria-label="It would play">
                  {preview.map((track) => (
                    <li key={track.id} className="flex min-w-0 items-center gap-2.5">
                      <span className="size-9 flex-none overflow-hidden rounded bg-surface-raised">
                        {track.poster_url && <ServerImg server={server} src={track.poster_url} width={40} alt="" className="size-full object-cover" />}
                      </span>
                      <span className="min-w-0 text-sm">
                        <Link to={`/title/s-${server}-${track.id}`} className="block truncate rounded-sm hover:underline">
                          {track.title}
                        </Link>
                        {track.artist_id != null && (
                          <Link to={`/title/s-${server}-${track.artist_id}`} className="block truncate rounded-sm text-muted-foreground hover:underline">
                            {track.artist}
                          </Link>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )
        )}
      </div>
      <Button type="submit" className="self-start" disabled={saving}>
        {saving ? 'Saving…' : mix ? 'Save' : 'Make radio'}
      </Button>
    </form>
  )
}
