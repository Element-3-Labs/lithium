import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'

type Connection = Schemas['AppConnection']
type Person = Schemas['OverridePerson']

/** What the override does, per app. */
const ERASES: Record<Connection['kind'], string> = {
  plex: 'For each person linked to Plex, Lithium erases their watch state, history, ratings and the playlists copied from Plex (what this connection syncs), then syncs everything again.',
  jellyfin: 'For each person linked to Jellyfin, Lithium erases their music plays, ratings, favorite tracks and the playlists copied from Jellyfin, then imports them again. Listening history stays.',
  navidrome: 'For each person linked to Navidrome, Lithium erases their music plays, ratings, favorite tracks and the playlists copied from Navidrome, then imports them again. Listening history stays.',
  sonarr: 'Lithium’s wanted shows are replaced by every show Sonarr monitors. Files and downloads stay, and nothing is searched now.',
  radarr: 'Lithium’s wanted movies are replaced by every movie Radarr monitors. Files and downloads stay, and nothing is searched now.',
  lidarr: 'The artists Lithium follows are replaced by every artist Lidarr monitors. Files and downloads stay.',
}

const PARTS: [keyof Person, string, string][] = [
  ['states', 'play state', 'play states'],
  ['plays', 'play', 'plays'],
  ['ratings', 'rating', 'ratings'],
  ['favorites', 'favorite', 'favorites'],
  ['playlists', 'playlist', 'playlists'],
]

const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** "1,240 play states, 312 plays, 3 playlists"; "nothing to erase" */
function personLine(person: Person): string {
  const parts = PARTS.filter(([key]) => (person[key] as number) > 0).map(([key, one, many]) => count(person[key] as number, one, many))
  return parts.length ? parts.join(', ') : 'nothing to erase'
}

/** Confirms an override: what goes, per person, then the connection's name typed. */
export default function OverrideDialog({ connection, onClose, onDone }: { connection: Connection; onClose: () => void; onDone: () => void }) {
  const [plan, setPlan] = useState<Schemas['OverridePlan'] | null>(null)
  const [error, setError] = useState('')
  const [typed, setTyped] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const path = { params: { path: { id: connection.id } } }
  useEffect(() => {
    void unwrap(api().GET('/api/v1/integrations/{id}/override', { params: { path: { id: connection.id } } })).then(setPlan, (e: Error) => setError(e.message))
  }, [connection.id])
  const matches = typed.trim() === connection.name.trim()
  // The *arr apps replace the wanted list while asked; the others run in the background.
  const arr = connection.kind === 'sonarr' || connection.kind === 'radarr' || connection.kind === 'lidarr'

  async function run() {
    const id = arr ? toast.loading(`Importing ${connection.name}’s list…`) : undefined
    try {
      await unwrap(api().POST('/api/v1/integrations/{id}/override', { ...path, body: { confirm: typed } }))
      toast(arr ? `${connection.name}’s list imported.` : `Overriding with ${connection.name}…`, { id })
    } catch (e) {
      toast.error((e as Error).message, { id })
    }
    onDone()
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent
        className="p-8"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          input.current?.focus()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Replace Lithium’s data with {connection.name}?</AlertDialogTitle>
          <AlertDialogDescription>{ERASES[connection.kind]}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p className="text-sm text-warning">{error}</p>}
        {!plan && !error && <p className="text-sm text-muted-foreground">Counting what goes…</p>}
        {plan && (
          <div className="flex flex-col gap-3 text-sm">
            {plan.wanted != null && <p>{count(plan.wanted, `wanted ${connection.kind === 'sonarr' ? 'show' : 'movie'}`, `wanted ${connection.kind === 'sonarr' ? 'shows' : 'movies'}`)} will be replaced.</p>}
            {plan.artists != null && <p>{count(plan.artists, 'followed artist', 'followed artists')} will be replaced.</p>}
            {!arr &&
              (plan.people.length ? (
                <ul className="flex flex-col gap-1" aria-label="What is erased">
                  {plan.people.map((person) => (
                    <li key={person.user_id}>
                      <span className="font-medium">{person.name}</span>: {personLine(person)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No one is linked to {connection.name}: nothing is erased.</p>
              ))}
            <p className="text-muted-foreground">
              This can’t be undone. A copy of the database is kept first in <span className="break-all font-mono text-xs">{plan.copy_folder}</span>.{' '}
              {!arr && `People not linked to ${connection.name} keep everything.`}
            </p>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="override-confirm">Type {connection.name} to confirm</Label>
          <Input id="override-confirm" ref={input} data-arrival autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep Lithium’s</AlertDialogCancel>
          <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" disabled={!matches || !plan} onClick={() => void run()}>
            Erase and import
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
