import type { Schemas } from '@lithium/api-client'
import { expiresIn, plural, unwrap } from '@lithium/core'
import { Link2, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import InviteDialog from '@/components/InviteDialog'
import UserAvatar from '@/components/UserAvatar'
import UserDialog from '@/components/UserDialog'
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
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { useSession } from '@/lib/session'

type User = Schemas['User']
type Invite = Schemas['Invite']

const roleLabel = { owner: 'Owner', admin: 'Manages', user: 'Watches' } as const

/** "Sam · Watches · 2 libraries" */
function inviteSummary(invite: Invite) {
  const access = invite.role === 'admin' ? 'Manages' : `Watches · ${plural(invite.library_ids.length, 'library', 'libraries')}`
  return `${access} · ${expiresIn(invite.expires_at).toLowerCase()} · from ${invite.created_by}`
}

export default function Page() {
  useTitle('Users · Lithium')
  const [searchParams] = useSearchParams()
  const { user: me } = useSession()
  const [users, setUsers] = useState<User[]>([])
  const [loaded, setLoaded] = useState(false)
  const [adding, setAdding] = useState(searchParams.get('add') === '1')
  const [inviting, setInviting] = useState(searchParams.get('invite') === '1')
  const [invites, setInvites] = useState<Invite[]>([])
  const [revoking, setRevoking] = useState<Invite | null>(null)
  const [editing, setEditing] = useState<User | null>(null)
  const [removing, setRemoving] = useState<User | null>(null)

  async function load() {
    const client = api()
    const [list, pending] = await Promise.all([unwrap(client.GET('/api/v1/users')), unwrap(client.GET('/api/v1/invites'))])
    setUsers(list)
    setInvites(pending)
    setLoaded(true)
  }
  const reload = () => void load()
  useEffect(reload, [])

  async function revoke() {
    const invite = revoking
    if (!invite) return
    try {
      await unwrap(api().DELETE('/api/v1/invites/{id}', { params: { path: { id: invite.id } } }))
      toast.success('Invite link revoked. It no longer works.')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function remove() {
    const user = removing
    if (!user) return
    try {
      await unwrap(api().DELETE('/api/v1/users/{id}', { params: { path: { id: user.id } } }))
      toast.success(`${user.display_name} removed.`)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Users</h2>
          <p className="mt-2 text-muted-foreground">Everyone who can use this server. People who manage see everything; for the others, choose their libraries with Edit.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button size="lg" variant="secondary" onClick={() => setAdding(true)}>
            <Plus /> Add a person
          </Button>
          <Button size="lg" onClick={() => setInviting(true)}>
            <Link2 /> Invite someone
          </Button>
        </div>
      </header>

      {!loaded ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-20 rounded-xl" />
          ))}
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {users.map((user) => (
            <li key={user.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl bg-surface px-6 py-5">
              <UserAvatar name={user.display_name} seed={user.uid} url={user.avatar_url} />
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {user.display_name} {user.id === me?.id && <span className="text-muted-foreground">(you)</span>}
                </p>
                <p className="text-sm text-muted-foreground">
                  {roleLabel[user.role]} · {user.kind === 'remote' ? `from ${user.home_name}` : `signs in as ${user.username}`}
                  {user.email && ` · ${user.email}`}
                  {user.has_pin && ' · has a PIN'}
                  {user.max_age != null && ` · kids profile, up to ${user.max_age}`}
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setEditing(user)}>
                  Edit
                </Button>
                {user.role !== 'owner' && user.id !== me?.id && (
                  <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setRemoving(user)}>
                    Remove
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {invites.length > 0 && (
        <section aria-labelledby="pending-invites" className="flex flex-col gap-4">
          <h2 id="pending-invites" className="text-xl font-semibold">
            Waiting to join
          </h2>
          <ul className="flex flex-col gap-3">
            {invites.map((invite) => (
              <li key={invite.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-dashed px-6 py-5">
                <span className="grid size-11 place-items-center rounded-full bg-surface text-muted-foreground" aria-hidden="true">
                  <Link2 className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{invite.note || 'Invite link'}</p>
                  <p className="text-sm text-muted-foreground">{inviteSummary(invite)}</p>
                </div>
                <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setRevoking(invite)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <UserDialog open={adding} onOpenChange={setAdding} onSaved={reload} />
      <InviteDialog open={inviting} onOpenChange={setInviting} onCreated={reload} />
      {editing && <UserDialog open onOpenChange={(v) => !v && setEditing(null)} user={editing} onSaved={reload} />}
      <AlertDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.display_name}?</AlertDialogTitle>
            <AlertDialogDescription>They’re signed out everywhere and their watch history is deleted. Your media is not touched.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep them</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void remove()}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!revoking} onOpenChange={(v) => !v && setRevoking(null)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke {revoking?.note ? `${revoking.note}’s` : 'this'} invite?</AlertDialogTitle>
            <AlertDialogDescription>The link stops working right away. You can create a new one at any time.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void revoke()}>
              Revoke
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
