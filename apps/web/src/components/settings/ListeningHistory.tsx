import type { Schemas } from '@lithium/api-client'
import { ApiError, timeAgo, unwrap } from '@lithium/core'
import { History } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { toast } from 'sonner'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'

type Scrobblers = Schemas['Scrobblers']
type Linked = Schemas['Scrobbler']
type Kind = 'listenbrainz' | 'lastfm'

const LABEL: Record<Kind, string> = { listenbrainz: 'ListenBrainz', lastfm: 'Last.fm' }

/** The person's listening histories: what they play goes there, and their past plays come here. */
export default function ListeningHistory() {
  const [scrobblers, setScrobblers] = useState<Scrobblers | null>(null)
  const [missing, setMissing] = useState(false)
  const load = async () => {
    try {
      setScrobblers(await unwrap(api().GET('/api/v1/me/scrobblers')))
    } catch (e) {
      // A server from before listening histories doesn't know the route.
      if (e instanceof ApiError && e.status === 404) setMissing(true)
      else toast.error((e as Error).message)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  // An import runs on the server: look again until it's done.
  const importing = scrobblers?.linked.some((l) => l.importing)
  useEffect(() => {
    if (!importing) return
    const every = setInterval(() => void load(), 2000)
    return () => clearInterval(every)
  }, [importing])

  if (missing) return null
  const linkedOf = (kind: Kind) => scrobblers?.linked.find((l) => l.kind === kind)
  const status = scrobblers?.linked.length ? scrobblers.linked.map((l) => LABEL[l.kind as Kind]).join(', ') : 'Not linked'
  return (
    <SettingsSection icon={History} title="Listening history" scope="account" status={status}>
      <p className="text-sm text-muted-foreground">
        Tracks you play to the end, here or in music apps, go to your ListenBrainz or Last.fm account. Your past plays there can come into Lithium too.
      </p>
      {scrobblers && (
        <div className="flex flex-col gap-4">
          <Service kind="listenbrainz" linked={linkedOf('listenbrainz')} onChange={setScrobblers} />
          <Service kind="lastfm" linked={linkedOf('lastfm')} available={scrobblers.lastfm_available} onChange={setScrobblers} />
        </div>
      )}
    </SettingsSection>
  )
}

function Service({ kind, linked, available = true, onChange }: { kind: Kind; linked: Linked | undefined; available?: boolean; onChange: (s: Scrobblers) => void }) {
  const label = LABEL[kind]
  const path = { params: { path: { kind } } }
  const run = async (call: () => Promise<Scrobblers | undefined | null>, done?: string) => {
    try {
      const next = await call()
      if (next) onChange(next)
      if (done) toast(done)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <section aria-label={label} className="flex flex-col gap-3 rounded-lg bg-background p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="flex-1 font-medium">{label}</h3>
        {linked && (
          <Switch
            checked={linked.enabled}
            aria-label={`Send plays to ${label}`}
            onCheckedChange={(enabled) => void run(() => unwrap(api().PATCH('/api/v1/me/scrobblers/{kind}', { ...path, body: { enabled } })))}
          />
        )}
      </div>
      {linked ? (
        <>
          <p className="text-sm text-muted-foreground">
            Linked as <span className="font-medium text-foreground">{linked.name}</span>
            {linked.last_ok_at ? ` · last play sent ${timeAgo(linked.last_ok_at)}` : ' · nothing sent yet'}
          </p>
          {linked.last_error && (
            <p role="alert" className="text-sm text-destructive">
              {linked.last_error}
            </p>
          )}
          {linked.importing ? (
            <p className="text-sm text-muted-foreground" role="status">
              Importing your past plays…
            </p>
          ) : (
            linked.imported_at && (
              <p className="text-sm text-muted-foreground" role="status">
                Last import {timeAgo(linked.imported_at)}: {plays(linked.import_added ?? 0)} added
                {linked.import_missing ? `, ${plays(linked.import_missing)} of tracks that aren’t in your libraries` : ''}.
              </p>
            )
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              disabled={linked.importing}
              onClick={() => void run(() => unwrap(api().POST('/api/v1/me/scrobblers/{kind}/import', path)))}
            >
              Import past plays
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                void run(async () => {
                  await unwrap(api().DELETE('/api/v1/me/scrobblers/{kind}', path))
                  return unwrap(api().GET('/api/v1/me/scrobblers'))
                }, `${label} unlinked`)
              }
            >
              Unlink
            </Button>
          </div>
        </>
      ) : kind === 'listenbrainz' ? (
        <ListenbrainzLink onLinked={(s) => void run(async () => s, 'ListenBrainz linked')} />
      ) : available ? (
        <LastfmLink onLinked={(s) => void run(async () => s, 'Last.fm linked')} />
      ) : (
        <p className="text-sm text-muted-foreground">Last.fm needs an API key on this server: an admin can add one in the server’s Metadata settings, under Advanced.</p>
      )}
    </section>
  )
}

const plays = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'play' : 'plays'}`

function ListenbrainzLink({ onLinked }: { onLinked: (s: Scrobblers) => void }) {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      onLinked(await unwrap(api().PUT('/api/v1/me/scrobblers/{kind}', { params: { path: { kind: 'listenbrainz' } }, body: { token } })))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2">
      <label htmlFor="listenbrainz-token" className="text-sm font-medium">
        User token
      </label>
      <div className="flex max-w-lg gap-3">
        <Input id="listenbrainz-token" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} className="font-mono" />
        <Button type="submit" disabled={busy || !token.trim()}>
          Link
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Find it in{' '}
        <a href="https://listenbrainz.org/settings/" target="_blank" rel="noopener" className="text-primary underline underline-offset-4">
          your ListenBrainz settings
        </a>
        .
      </p>
    </form>
  )
}

function LastfmLink({ onLinked }: { onLinked: (s: Scrobblers) => void }) {
  const [approval, setApproval] = useState<Schemas['LastfmApproval'] | null>(null)

  // Waits for the person to approve Lithium on last.fm (a token lasts an hour).
  useEffect(() => {
    if (!approval) return
    const started = Date.now()
    const every = setInterval(() => {
      if (Date.now() - started > 60 * 60_000) return setApproval(null)
      void unwrap(api().PUT('/api/v1/me/scrobblers/{kind}', { params: { path: { kind: 'lastfm' } }, body: { token: approval.token } })).then(
        (linked) => {
          setApproval(null)
          onLinked(linked)
        },
        (e: Error) => {
          if (e instanceof ApiError && e.status === 409) return
          setApproval(null)
          toast.error(e.message)
        },
      )
    }, 3000)
    return () => clearInterval(every)
  }, [approval?.token])

  async function connect() {
    try {
      setApproval(await unwrap(api().POST('/api/v1/me/scrobblers/lastfm/approval')))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return approval ? (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        Approve Lithium on Last.fm:{' '}
        <a href={approval.url} target="_blank" rel="noopener" className="text-primary underline underline-offset-4">
          open Last.fm
        </a>
        , then come back here.
      </p>
      <p className="text-muted-foreground" role="status">
        Waiting for Last.fm…
      </p>
      <Button variant="ghost" className="self-start" onClick={() => setApproval(null)}>
        Cancel
      </Button>
    </div>
  ) : (
    <Button className="self-start" onClick={() => void connect()}>
      Connect Last.fm
    </Button>
  )
}
