import type { Schemas } from '@lithium/api-client'
import { ApiError, TRACKER_LABEL, type TrackerKind, trackerStatus, unwrap } from '@lithium/core'
import { Clapperboard, FileUp } from 'lucide-react'
import { type ChangeEvent, type FormEvent, useEffect, useState } from 'react'
import { toast } from 'sonner'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'

type Trackers = Schemas['Trackers']
type Linked = Schemas['Tracker']

const KINDS: TrackerKind[] = ['trakt', 'simkl', 'letterboxd']

/** The person's watch histories: Trakt and Simkl both ways, Letterboxd's diary. */
export function WatchHistory() {
  const [trackers, setTrackers] = useState<Trackers | null>(null)
  const [missing, setMissing] = useState(false)
  const load = async () => {
    try {
      setTrackers(await unwrap(api().GET('/api/v1/me/tracking')))
    } catch (e) {
      // A server from before watch histories doesn't know the route.
      if (e instanceof ApiError && e.status === 404) setMissing(true)
      else toast.error((e as Error).message)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  // A first sync runs on the server once linked: look again until it's done.
  const syncing = trackers?.linked.some((l) => !l.synced_at && !l.last_error)
  useEffect(() => {
    if (!syncing) return
    const every = setInterval(() => void load(), 2000)
    return () => clearInterval(every)
  }, [syncing])

  if (missing) return null
  const status = trackers?.linked.length ? trackers.linked.map((l) => TRACKER_LABEL[l.kind as TrackerKind]).join(', ') : 'Not linked'
  return (
    <SettingsSection icon={Clapperboard} title="Linked services" scope="account" status={status} defaultOpen>
      <p className="text-sm text-muted-foreground">
        What you finish watching here goes to Trakt and Simkl, with your ratings and Later. What you watched, rated or listed there comes here, for the titles in your libraries. Letterboxd’s diary is read from your profile.
      </p>
      {trackers && (
        <div className="flex flex-col gap-4">
          {KINDS.map((kind) => (
            <Service
              key={kind}
              kind={kind}
              linked={trackers.linked.find((l) => l.kind === kind)}
              available={kind === 'trakt' ? trackers.trakt_available : kind === 'simkl' ? trackers.simkl_available : true}
              onChange={setTrackers}
              first={kind === 'trakt'}
            />
          ))}
        </div>
      )}
    </SettingsSection>
  )
}

function Service({ kind, linked, available, onChange, first }: { kind: TrackerKind; linked: Linked | undefined; available: boolean; onChange: (t: Trackers) => void; first: boolean }) {
  const label = TRACKER_LABEL[kind]
  const path = { params: { path: { kind } } }
  const [busy, setBusy] = useState(false)
  const run = async (call: () => Promise<Trackers | null>, done?: string) => {
    setBusy(true)
    try {
      const next = await call()
      if (next) onChange(next)
      if (done) toast(done)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label={label} className="flex flex-col gap-3 rounded-lg bg-background p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="flex-1 font-medium">{label}</h3>
        {linked && (
          <Switch
            checked={linked.enabled}
            aria-label={`Sync with ${label}`}
            onCheckedChange={(enabled) => void run(() => unwrap(api().PATCH('/api/v1/me/tracking/{kind}', { ...path, body: { enabled } })))}
          />
        )}
      </div>
      {linked ? (
        <>
          <p className="text-sm text-muted-foreground" role="status">
            Linked as <span className="font-medium text-foreground">{linked.name}</span> · {linked.enabled ? trackerStatus(linked) : 'Off'}
          </p>
          {linked.last_error && (
            <p role="alert" className="text-sm text-destructive">
              {linked.last_error}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" disabled={busy || !linked.enabled} onClick={() => void run(() => unwrap(api().POST('/api/v1/me/tracking/{kind}/sync', path)))} data-arrival={first || undefined}>
              {busy ? 'Syncing…' : 'Sync now'}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await unwrap(api().DELETE('/api/v1/me/tracking/{kind}', path))
                  return unwrap(api().GET('/api/v1/me/tracking'))
                }, `${label} unlinked`)
              }
            >
              Unlink
            </Button>
          </div>
        </>
      ) : kind === 'letterboxd' ? (
        <LetterboxdLink onLinked={(t) => void run(async () => t, 'Letterboxd linked')} />
      ) : available ? (
        <DeviceLink kind={kind} first={first} onLinked={(t) => void run(async () => t, `${label} linked`)} />
      ) : (
        <p className="text-sm text-muted-foreground">{label} needs an app key on this server: an admin can add one in the server’s settings, under Posters and info.</p>
      )}
    </section>
  )
}

/** Trakt and Simkl: a code to enter on their site, then Lithium links by itself. */
function DeviceLink({ kind, first, onLinked }: { kind: TrackerKind; first: boolean; onLinked: (t: Trackers) => void }) {
  const label = TRACKER_LABEL[kind]
  const [device, setDevice] = useState<Schemas['DeviceCode'] | null>(null)
  useEffect(() => {
    if (!device) return
    const started = Date.now()
    // Simkl links with the code shown, Trakt with its device code.
    const code = kind === 'simkl' ? device.user_code : device.device_code
    const every = setInterval(
      () => {
        if (Date.now() - started > device.expires_in * 1000) return setDevice(null)
        void unwrap(api().PUT('/api/v1/me/tracking/{kind}', { params: { path: { kind } }, body: { code } })).then(
          (linked) => {
            setDevice(null)
            onLinked(linked)
          },
          (e: Error) => {
            if (e instanceof ApiError && e.status === 409) return
            setDevice(null)
            toast.error(e.message)
          },
        )
      },
      Math.max(device.interval, 2) * 1000,
    )
    return () => clearInterval(every)
  }, [device?.device_code])

  async function connect() {
    try {
      setDevice(await unwrap(api().POST('/api/v1/me/tracking/{kind}/device', { params: { path: { kind } } })))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return device ? (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        Go to{' '}
        <a href={device.url} target="_blank" rel="noopener" className="text-primary underline underline-offset-4">
          {device.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
        </a>{' '}
        and enter this code:
      </p>
      <p className="font-mono text-3xl tracking-[0.2em] text-foreground" aria-label={`Code ${device.user_code.split('').join(' ')}`}>
        {device.user_code}
      </p>
      <p className="text-muted-foreground" role="status">
        Waiting for {label}…
      </p>
      <Button variant="ghost" className="self-start" onClick={() => setDevice(null)}>
        Cancel
      </Button>
    </div>
  ) : (
    <Button className="self-start" onClick={() => void connect()} data-arrival={first || undefined}>
      Connect {label}
    </Button>
  )
}

function LetterboxdLink({ onLinked }: { onLinked: (t: Trackers) => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      onLinked(await unwrap(api().PUT('/api/v1/me/tracking/{kind}', { params: { path: { kind: 'letterboxd' } }, body: { code: name.trim() } })))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2">
      <label htmlFor="letterboxd-name" className="text-sm font-medium">
        Letterboxd username
      </label>
      <div className="flex max-w-lg gap-3">
        <Input id="letterboxd-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" spellCheck={false} />
        <Button type="submit" disabled={busy || !name.trim()}>
          Link
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">Films you log in your diary there are marked watched here, with your rating.</p>
    </form>
  )
}

/** Letterboxd's export in, and the films watched here out in its import format. */
export function LetterboxdFiles() {
  const [busy, setBusy] = useState(false)
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    try {
      const done = await unwrap(
        api().POST('/api/v1/me/tracking/letterboxd/import', {
          params: { query: { watchlist: /watchlist\.csv$/i.test(file.name) } },
          body: file as never,
          bodySerializer: (b: unknown) => b as Blob,
          headers: { 'Content-Type': 'application/octet-stream' },
        }),
      )
      toast(`${done.added} added from ${done.rows} rows${done.missing ? `; ${done.missing} films aren’t in your libraries` : ''}.`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function download() {
    const client = api() as unknown as { GET: (path: string, init: { parseAs: 'blob' }) => Promise<{ data?: Blob; error?: unknown; response: Response }> }
    try {
      const blob = await unwrap(client.GET('/api/v1/me/tracking/letterboxd/export', { parseAs: 'blob' }))
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = 'lithium-letterboxd.csv'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return (
    <SettingsSection icon={FileUp} title="Letterboxd files" scope="account" status="Import and export">
      <div className="flex flex-col gap-2">
        <label htmlFor="letterboxd-import" className="text-sm font-medium">
          Import your Letterboxd data
        </label>
        <input
          id="letterboxd-import"
          type="file"
          accept=".zip,.csv"
          disabled={busy}
          onChange={(e) => void upload(e)}
          className="text-sm file:mr-3 file:h-10 file:cursor-pointer file:rounded-md file:border-0 file:bg-secondary file:px-4 file:text-secondary-foreground"
        />
        <p className="text-sm text-muted-foreground">
          The zip from Letterboxd’s Settings, Data, Export your data, or one CSV file of it: watched films, your diary and ratings, and your watchlist into Later.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Button variant="secondary" className="self-start" onClick={() => void download()}>
          Export for Letterboxd
        </Button>
        <p className="text-sm text-muted-foreground">The films you watched here, with your ratings, as a file Letterboxd’s import page takes.</p>
      </div>
    </SettingsSection>
  )
}
