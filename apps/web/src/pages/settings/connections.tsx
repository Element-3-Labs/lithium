import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Ticket, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CardGrid } from '@/components/SettingsCard'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import SettingsSection from '@/components/settings/SettingsSection'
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
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { cn } from '@/lib/utils'

type Connection = Schemas['Connection']

/** Each server's settings are their own: choosing another server reloads the page. */
export const keyByFullPath = true

export default function Page() {
  usePersonalServer()
  useTitle('Shared with me · Lithium')
  const [connections, setConnections] = useState<Connection[] | null>(null)
  const [link, setLink] = useState('')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState<Connection | null>(null)

  async function load() {
    const list = await unwrap(api().GET('/api/v1/connections'))
    setConnections(list)
    // Refresh each status in the background: revoked access shows without a click.
    for (const c of list) {
      unwrap(api().POST('/api/v1/connections/{id}/check', { params: { path: { id: c.id } } }))
        .then((checked) => setConnections((current) => current?.map((x) => (x.id === checked.id ? checked : x)) ?? current))
        .catch(() => {})
    }
  }
  useEffect(() => {
    void load()
  }, [])

  async function add() {
    setAdding(true)
    setError('')
    try {
      const added = await unwrap(api().POST('/api/v1/connections', { body: { link: link.trim() } }))
      setLink('')
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setAdding(false)
    }
  }

  async function remove() {
    const c = removing
    if (!c) return
    await unwrap(api().DELETE('/api/v1/connections/{id}', { params: { path: { id: c.id } } }))
    await load()
  }

  return (
    <SettingsLayout title="Shared with me" description="Lithium servers of friends who invited you. Your apps show their libraries next to this server’s." cards>
      <CardGrid>
      <SettingsSection icon={Ticket} title="Join a friend’s server" scope="account" status="Paste a friend link" defaultOpen>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        <Label htmlFor="friend-link-input">Accept an invite</Label>
        <div className="flex gap-3">
          <Input
            id="friend-link-input"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            required
            placeholder="lithium://join/…"
            spellCheck={false}
            autoComplete="off"
            className="h-11 font-mono text-sm"
          />
          <Button type="submit" className="h-11" disabled={adding || !link.trim()}>
            {adding ? 'Joining…' : 'Join'}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">Paste the friend link you were sent. This server joins for you, peer to peer; you keep your own account and password.</p>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </form>
      </SettingsSection>

      <SettingsSection icon={Users} title="Friends’ servers" scope="account" status={!connections ? 'Loading…' : connections.length ? `${connections.length} shared with you` : 'None yet'} defaultOpen>
        {!connections ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            {[1, 2].map((n) => (
              <Skeleton key={n} className="h-16 rounded-lg" />
            ))}
          </div>
        ) : !connections.length ? (
          <p className="text-muted-foreground">None yet. When a friend shares their Lithium server with you, it appears here.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {connections.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-surface-raised px-5 py-4">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{c.server_name}</span>
                  <span className="block truncate text-sm text-muted-foreground">{c.public_name ?? c.server_key}</span>
                </span>
                <span className={cn('text-sm', c.status === 'revoked' ? 'text-danger' : c.error ? 'text-warning' : 'text-success')}>
                  {c.status === 'revoked' ? 'Access removed by its owner' : c.error ? 'Can’t be reached right now' : 'Connected'}
                </span>
                <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => setRemoving(c)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>
      </CardGrid>

      <AlertDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.server_name}?</AlertDialogTitle>
            <AlertDialogDescription>Your apps stop showing its libraries. To get access again, you’ll need a new invite.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void remove()}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsLayout>
  )
}
