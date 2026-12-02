import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { HardDrive } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { useAdvanced } from '@/lib/session'
import { useServerKey } from '@/lib/serverPaths'
import { shareStatusText, shareTestMessage } from '@/lib/shares'
import { cn } from '@/lib/utils'

type Share = Schemas['NetworkShare']
type Fields = { url: string; username: string; password: string; domain: string; name: string }

const empty: Fields = { url: '', username: '', password: '', domain: '', name: '' }

/** The server's network shares (SMB): library folders can live on them. */
export default function Page() {
  useTitle('Network shares · Lithium')
  const [shares, setShares] = useState<Share[] | null>(null)
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState<number | null>(null)
  // Library names by folder, to say which libraries use a share.
  const [libraryOf, setLibraryOf] = useState<Map<string, string>>(new Map())
  const key = useServerKey()

  const load = async () => setShares(await unwrap(api().GET('/api/v1/network-shares')))
  useEffect(() => {
    void load().catch((e: Error) => setError(e.message))
    void unwrap(api().GET('/api/v1/libraries'))
      .then((libraries) => setLibraryOf(new Map(libraries.flatMap((l) => l.folders.map((f) => [f, l.name] as const)))))
      .catch(() => {})
  }, [])
  // A share's status changes as the server uses it or checks it.
  useEvents((event) => event.server === key && event.type === 'share.status' && void load().catch(() => {}))

  async function check(share: Share) {
    setChecking(share.id)
    setError('')
    try {
      const checked = await unwrap(api().POST('/api/v1/network-shares/{id}/check', { params: { path: { id: share.id } } }))
      setShares((list) => list?.map((s) => (s.id === checked.id ? checked : s)) ?? null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setChecking(null)
    }
  }

  async function remove(share: Share) {
    setError('')
    try {
      await unwrap(api().DELETE('/api/v1/network-shares/{id}', { params: { path: { id: share.id } } }))
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <ServerSettingsLayout
      title="Network shares"
      description="Folders on a NAS or another computer (SMB). Lithium signs in to them itself, so libraries on them work without mounting anything on this machine."
    >
      {shares && shares.length > 0 && (
        <ul className="mb-8 flex flex-col gap-3">
          {shares.map((share) =>
            editing === share.id ? (
              <li key={share.id}>
                <ShareForm share={share} onDone={() => void load().then(() => setEditing(null))} onCancel={() => setEditing(null)} />
              </li>
            ) : (
              <li key={share.id} className="flex items-start gap-4 rounded-lg bg-background px-5 py-4">
                <HardDrive className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{share.name}</p>
                  <p className="mt-0.5 truncate text-sm text-muted-foreground" title={share.url}>
                    {share.url}
                    {share.username && ` · ${share.username}`}
                  </p>
                  <div className="mt-2">
                    <ShareStatusLine status={checking === share.id ? { state: 'checking' } : share.status} />
                  </div>
                  {share.folders.length > 0 && (
                    <p className="mt-1 text-sm">
                      <span className="text-muted-foreground">Used by </span>
                      {[...new Set(share.folders.map((f) => libraryOf.get(f) ?? f))].join(', ')}
                    </p>
                  )}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Button variant="secondary" size="sm" disabled={checking === share.id} onClick={() => void check(share)}>
                      {checking === share.id ? 'Checking…' : 'Check now'}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setEditing(share.id)}>
                      Edit
                    </Button>
                    {share.folders.length > 0 ? (
                      // In use: say why it can't be removed, rather than a dead button.
                      <span className="text-sm text-muted-foreground">Remove its libraries’ folders to remove it.</span>
                    ) : (
                      <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => void remove(share)}>
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
      {shares?.length === 0 && editing !== 'new' && <p className="mb-6 text-muted-foreground">No network shares yet.</p>}
      {editing === 'new' ? (
        <ShareForm onDone={() => void load().then(() => setEditing(null))} onCancel={() => setEditing(null)} />
      ) : (
        <Button onClick={() => setEditing('new')}>Add a network share</Button>
      )}
      {error && (
        <p className="mt-4 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </ServerSettingsLayout>
  )
}

/** The share's connection: a dot and words (the words carry it; the dot only echoes them). */
function ShareStatusLine({ status }: { status: Share['status'] }) {
  const { tone, text } = shareStatusText(status)
  return (
    <p className="flex items-start gap-2 text-sm" aria-live="polite">
      <span aria-hidden className={cn('mt-1.5 size-2 flex-none rounded-full', tone === 'success' ? 'bg-success' : tone === 'danger' ? 'bg-danger' : 'bg-muted-foreground/50')} />
      {/* Wraps rather than cut: the reason is the useful part. */}
      <span className={cn('min-w-0 break-words', tone === 'danger' ? 'text-danger' : 'text-muted-foreground')}>{text}</span>
    </p>
  )
}

/** Adds a share, or changes one: its address and sign-in, checked before saving. */
function ShareForm({ share, onDone, onCancel }: { share?: Share; onDone: () => void; onCancel: () => void }) {
  const [advanced] = useAdvanced()
  const [fields, setFields] = useState<Fields>(share ? { ...empty, url: share.url, username: share.username, domain: share.domain, name: share.name } : empty)
  const [busy, setBusy] = useState<'test' | 'save' | null>(null)
  const [result, setResult] = useState<{ ok: boolean; text: string; shares: string[] } | null>(null)
  const [error, setError] = useState('')
  const set = (patch: Partial<Fields>) => setFields((f) => ({ ...f, ...patch }))
  const id = share ? `share-${share.id}` : 'share-new'

  async function test() {
    setBusy('test')
    setResult(null)
    try {
      const outcome = await unwrap(
        api().POST('/api/v1/network-shares/test', {
          body: { id: share?.id, url: fields.url.trim(), username: fields.username.trim(), password: fields.password || undefined, domain: fields.domain.trim() || undefined },
        }),
      )
      setResult({ ok: outcome.ok, text: shareTestMessage(outcome), shares: outcome.shares })
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message, shares: [] })
    } finally {
      setBusy(null)
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy('save')
    setError('')
    const body = {
      url: fields.url.trim(),
      username: fields.username.trim(),
      // Left out keeps the saved one.
      password: fields.password || undefined,
      domain: fields.domain.trim(),
      name: fields.name.trim() || undefined,
    }
    try {
      if (share) await unwrap(api().PATCH('/api/v1/network-shares/{id}', { params: { path: { id: share.id } }, body }))
      else await unwrap(api().POST('/api/v1/network-shares', { body }))
      onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <form className="flex flex-col gap-4 rounded-lg border p-5" onSubmit={(e) => void save(e)}>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-url`}>Address</Label>
        <Input
          id={`${id}-url`}
          value={fields.url}
          onChange={(e) => set({ url: e.target.value })}
          placeholder="smb://nas.local/media"
          required
          autoComplete="off"
          spellCheck={false}
          className="h-11"
        />
        <p className="text-sm text-muted-foreground">The server and the shared folder. Only the server (smb://nas.local) lists its shares when you test it.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="flex min-w-48 flex-1 flex-col gap-2">
          <Label htmlFor={`${id}-user`}>Username</Label>
          <Input id={`${id}-user`} value={fields.username} onChange={(e) => set({ username: e.target.value })} autoComplete="off" className="h-11" />
        </div>
        <div className="flex min-w-48 flex-1 flex-col gap-2">
          <Label htmlFor={`${id}-password`}>Password</Label>
          <Input
            id={`${id}-password`}
            type="password"
            value={fields.password}
            onChange={(e) => set({ password: e.target.value })}
            placeholder={share?.password_set ? 'Saved (hidden)' : ''}
            autoComplete="new-password"
            className="h-11"
          />
        </div>
      </div>
      {advanced && (
        <div className="flex flex-wrap gap-3">
          <div className="flex min-w-48 flex-1 flex-col gap-2">
            <Label htmlFor={`${id}-name`}>Name</Label>
            <Input id={`${id}-name`} value={fields.name} onChange={(e) => set({ name: e.target.value })} placeholder="server/share" className="h-11" />
          </div>
          <div className="flex min-w-48 flex-1 flex-col gap-2">
            <Label htmlFor={`${id}-domain`}>Domain</Label>
            <Input id={`${id}-domain`} value={fields.domain} onChange={(e) => set({ domain: e.target.value })} placeholder="WORKGROUP" className="h-11" />
          </div>
        </div>
      )}
      <div aria-live="polite">
        {result && (
          <div className="flex flex-col gap-2">
            <p className={result.ok ? 'text-sm text-success' : 'text-sm text-danger'}>{result.text}</p>
            {result.shares.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {result.shares.map((name) => (
                  <Button key={name} type="button" variant="secondary" size="sm" onClick={() => set({ url: `${fields.url.trim().replace(/\/+$/, '')}/${name}` })}>
                    Use {name}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy !== null || !fields.url.trim()}>
          {busy === 'save' ? 'Checking…' : share ? 'Save' : 'Add share'}
        </Button>
        <Button type="button" variant="secondary" disabled={busy !== null || !fields.url.trim()} onClick={() => void test()}>
          {busy === 'test' ? 'Testing…' : 'Test connection'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
