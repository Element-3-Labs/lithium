import type { Schemas } from '@lithium/api-client'
import { ApiError, resultSummary, unwrap } from '@lithium/core'
import { MonitorPlay } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import { PLEX_SYNC, PlaylistPicker, sentence, when } from '@/components/connections/plex'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'

type MyPlex = Schemas['MyPlex']

/** Each label as it reads for one person's own account. */
const LABELS: Record<(typeof PLEX_SYNC)[number]['key'], string> = {
  watched: 'Watched, and where you stopped',
  history: 'Play history, with its dates (from your own server)',
  playlists: 'Your playlists',
  ratings: 'Your ratings',
}

function status(plex: MyPlex | null | undefined): string {
  if (!plex) return 'Not connected'
  if (!plex.server_id) return 'Choose your Plex server'
  if (plex.syncing) return 'Importing now…'
  if (plex.last_error) return `Last import failed: ${sentence(plex.last_error)}`
  if (plex.last_sync_at) return `Imported ${when(plex.last_sync_at)}: ${resultSummary(plex.last_result)}`
  return 'Not imported yet'
}

/** Your own Plex: sign in, pick one of its servers (yours or shared with you) and what comes over, to your account only. */
export function PlexImport() {
  const [plex, setPlex] = useState<MyPlex | null | undefined>(undefined)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = () =>
    unwrap(api().GET('/api/v1/me/plex')).then(setPlex, (e: Error) => {
      // A server from before this card doesn't know the route.
      if (e instanceof ApiError && e.status === 404) setMissing(true)
      else toast.error(e.message)
    })
  useEffect(() => void load(), [])
  // An import runs on the server: look again until it's done.
  useEffect(() => {
    if (!plex?.syncing) return
    const every = setInterval(() => void load(), 2000)
    return () => clearInterval(every)
  }, [plex?.syncing])

  async function run(call: () => Promise<MyPlex | null | undefined | void>, done?: string) {
    setBusy(true)
    try {
      const next = await call()
      if (next !== undefined) setPlex(next)
      if (done) toast(done)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const change = (body: Schemas['MyPlexChange']) => run(() => unwrap(api().PATCH('/api/v1/me/plex', { body })))

  if (missing) return null
  return (
    <SettingsSection icon={MonitorPlay} title="Plex" scope="account" status={status(plex)} warning={!!plex?.last_error}>
      <p className="text-sm text-muted-foreground">
        Bring what you watched on Plex, with your ratings and playlists, to your account here. It comes over now and every hour after, until you disconnect. Nothing is written to Plex.
      </p>
      {plex === null && <SignIn onSignedIn={setPlex} />}
      {plex && (
        <div className="flex flex-col gap-4">
          <p className="text-sm">
            Signed in to Plex as <span className="font-medium">{plex.account}</span>.
          </p>
          <Servers plex={plex} busy={busy} onChoose={(server_id) => void change({ server_id })} />
          {plex.server_id && (
            <>
              <div className="flex flex-col gap-2">
                <h4 className="text-sm font-medium">What comes over</h4>
                {PLEX_SYNC.map(({ key }) => (
                  <div key={key} className="flex flex-col gap-2">
                    <label className="flex items-center justify-between gap-4 text-sm">
                      <span>{LABELS[key]}</span>
                      <Switch checked={plex[key]} onCheckedChange={(on) => void change({ [key]: on })} aria-label={LABELS[key]} />
                    </label>
                    {key === 'playlists' && plex.playlists && (
                      <PlaylistPicker
                        // Another server, other playlists.
                        key={plex.server_id}
                        load={() => unwrap(api().GET('/api/v1/me/plex/playlists'))}
                        chosen={plex.playlist_keys}
                        onChoose={(playlist_keys) => void change({ playlist_keys })}
                        empty="No playlist of yours on this Plex server."
                      />
                    )}
                  </div>
                ))}
              </div>
              {!!plex.last_result?.notes?.length && (
                <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
                  {plex.last_result.notes.map((note) => (
                    <li key={note}>{sentence(note)}</li>
                  ))}
                </ul>
              )}
              {!!plex.last_result?.unmatched.length && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted-foreground">Not in Lithium ({plex.last_result.unmatched.length})</summary>
                  <ul className="mt-2 max-h-48 overflow-y-auto pl-4 text-muted-foreground">
                    {plex.last_result.unmatched.map((title) => (
                      <li key={title}>{title}</li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
          <div className="flex flex-wrap gap-3">
            {plex.server_id && (
              <Button disabled={busy || plex.syncing} onClick={() => void run(() => unwrap(api().POST('/api/v1/me/plex/sync')))}>
                {plex.syncing ? 'Importing…' : 'Import now'}
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await unwrap(api().DELETE('/api/v1/me/plex'))
                  return null
                }, 'Plex disconnected. What it brought stays.')
              }
            >
              Disconnect
            </Button>
          </div>
        </div>
      )}
    </SettingsSection>
  )
}

/** The servers the Plex account opens; picking one starts nothing until "Import now". */
function Servers({ plex, busy, onChoose }: { plex: MyPlex; busy: boolean; onChoose: (id: string) => void }) {
  const [servers, setServers] = useState<Schemas['PlexServer'][] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    void unwrap(api().GET('/api/v1/me/plex/servers')).then(setServers, (e: Error) => setError(e.message))
  }, [plex.account])
  if (error) return <p className="text-sm text-warning">{sentence(error)}</p>
  if (!servers) return <p className="text-sm text-muted-foreground">Reading your Plex servers…</p>
  if (!servers.length) return <p className="text-sm text-muted-foreground">This Plex account opens no server.</p>
  return (
    <label className="flex flex-wrap items-center justify-between gap-4 text-sm">
      <span>Plex server</span>
      <Choice
        className="w-64"
        value={plex.server_id ?? ''}
        onChange={(id) => !busy && id && onChoose(id)}
        options={[...(plex.server_id ? [] : [{ value: '', label: 'Choose a server' }]), ...servers.map((s) => ({ value: s.id, label: s.owned ? s.name : `${s.name} (shared)` }))]}
        aria-label="Plex server"
      />
    </label>
  )
}

/** Signing in at Plex: its page (or the code at plex.tv/link), then Lithium finds out by itself. */
function SignIn({ onSignedIn }: { onSignedIn: (plex: MyPlex) => void }) {
  const [pin, setPin] = useState<Schemas['PlexSignIn'] | null>(null)
  useEffect(() => {
    if (!pin) return
    const started = Date.now()
    const every = setInterval(() => {
      if (Date.now() - started > 10 * 60 * 1000) return setPin(null)
      void unwrap(api().GET('/api/v1/me/plex/pin/{id}', { params: { path: { id: pin.id }, query: { client_id: pin.client_id } } })).then(
        (plex) => {
          if (!plex) return
          setPin(null)
          onSignedIn(plex)
        },
        (e: Error) => {
          setPin(null)
          toast.error(e.message)
        },
      )
    }, 2000)
    return () => clearInterval(every)
  }, [pin?.id])

  async function start() {
    try {
      setPin(await unwrap(api().POST('/api/v1/me/plex/pin')))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return pin ? (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        Approve Lithium at Plex:{' '}
        <a href={pin.url} target="_blank" rel="noopener" className="text-primary underline underline-offset-4">
          open Plex
        </a>
        , or go to plex.tv/link and enter this code:
      </p>
      <p className="font-mono text-3xl tracking-[0.2em] text-foreground" aria-label={`Code ${pin.code.split('').join(' ')}`}>
        {pin.code}
      </p>
      <p className="text-muted-foreground" role="status">
        Waiting for Plex…
      </p>
      <Button variant="ghost" className="self-start" onClick={() => setPin(null)}>
        Cancel
      </Button>
    </div>
  ) : (
    <Button className="self-start" onClick={() => void start()}>
      Sign in with Plex
    </Button>
  )
}
