// What the admins' Plex connection (Server → Settings → Connections) and a person's own Plex (Watch
// history) share: what comes over, how a run's counts read, and the playlists to choose.
import type { Schemas } from '@lithium/api-client'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'

export const PLEX_SYNC = [
  { key: 'watched', label: 'Watched and where each person stopped' },
  { key: 'history', label: 'Play history, with its dates' },
  { key: 'playlists', label: 'Playlists and collections' },
  { key: 'ratings', label: 'Ratings' },
] as const

/** The server's message as a sentence (it sends lowercase fragments). */
export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.')

export const when = (at: string) =>
  new Date(at).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })

/** Plex playlists (and collections) to copy, loaded by `load`; none are chosen on a new connection. */
export function PlaylistPicker({ load, chosen, onChoose, empty }: { load: () => Promise<Schemas['PlexPlaylist'][]>; chosen: string[] | undefined; onChoose: (keys: string[]) => void; empty: string }) {
  const [choices, setChoices] = useState<Schemas['PlexPlaylist'][] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    void load().then(setChoices, (e: Error) => setError(e.message))
    // Read once (a new choice remounts it): Plex can be slow to ask twice.
  }, [])
  if (error) return <p className="text-sm text-warning">{sentence(error)}</p>
  if (!choices) return <p className="text-sm text-muted-foreground">Reading Plex’s playlists…</p>
  if (!choices.length) return <p className="text-sm text-muted-foreground">{empty}</p>
  // No choice saved (a connection from before the choice existed): all of them.
  const on = new Set(chosen ?? choices.map((c) => c.key))
  const toggle = (key: string, checked: boolean) => onChoose(choices.map((c) => c.key).filter((k) => (k === key ? checked : on.has(k))))
  return (
    <fieldset className="flex flex-col gap-2 pl-1">
      <legend className="sr-only">Playlists to copy</legend>
      {on.size === 0 && <p className="text-sm text-muted-foreground">None chosen yet: no playlist comes over.</p>}
      <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
        {choices.map((choice) => (
          <li key={choice.key}>
            <label className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-foreground/5">
              <input type="checkbox" className="size-4 accent-primary" checked={on.has(choice.key)} onChange={(e) => toggle(choice.key, e.target.checked)} />
              <span className="min-w-0 flex-1 truncate">{choice.title}</span>
              <span className="shrink-0 text-muted-foreground">
                {choice.collection ? `Collection · ${choice.from}` : choice.from} · {choice.count}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={() => onChoose(choices.map((c) => c.key))}>
          All
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onChoose([])}>
          None
        </Button>
      </div>
    </fieldset>
  )
}
