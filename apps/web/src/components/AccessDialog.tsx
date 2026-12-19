import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import SaveButton from '@/components/SaveButton'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'
import type { Library } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'

/** Chooses which users (role "user") can see a library. Owner and admins always can. */
export default function AccessDialog({ library, open, onOpenChange }: { library: Library; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [users, setUsers] = useState<Schemas['User'][]>([])
  const [granted, setGranted] = useState<Set<number>>(new Set())
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    void (async () => {
      const client = api(library.server)
      const [all, access] = await Promise.all([
        unwrap(client.GET('/api/v1/users')),
        unwrap(client.GET('/api/v1/libraries/{id}/access', { params: { path: { id: library.id } } })),
      ])
      setUsers(all.filter((u) => u.role === 'user'))
      setGranted(new Set(access.user_ids))
    })()
  }, [open, library.server, library.id])

  function toggle(id: number, on: boolean) {
    const next = new Set(granted)
    if (on) next.add(id)
    else next.delete(id)
    setGranted(next)
  }

  async function save() {
    setSaving(true)
    try {
      await unwrap(api(library.server).PUT('/api/v1/libraries/{id}/access', { params: { path: { id: library.id } }, body: { user_ids: [...granted] } }))
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Who can see {library.name}</DialogTitle>
          <DialogDescription>Owner and admins always can. Choose the other people who can.</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-1 py-2">
          {users.map((user) => (
            <li key={user.id}>
              <label className="flex cursor-pointer items-center justify-between rounded-md px-3 py-3 hover:bg-foreground/10">
                <span>{user.display_name}</span>
                <Switch checked={granted.has(user.id)} onCheckedChange={(on) => toggle(user.id, on)} />
              </label>
            </li>
          ))}
          {!users.length && (
            <li className="py-6 text-center text-sm text-muted-foreground">
              No one else yet.{' '}
              <Link to={serverPath(library.server, '/users?add=1')} className="text-primary underline underline-offset-4">
                Add a person
              </Link>
            </li>
          )}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <SaveButton type="button" state={saving ? 'saving' : 'idle'} onClick={() => void save()} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
