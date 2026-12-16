import { type ApiError, unwrap } from '@lithium/core'
import { useState } from 'react'
import { toast } from 'sonner'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { useNav } from '@/lib/nav'
import { activeKey, servers } from '@/lib/servers'
import { signOut, useSession } from '@/lib/session'

/** Deletes the person's own account on this server, with their password. The owner's goes with the server. */
export default function DeleteAccount({ owner }: { owner: boolean }) {
  const { serverName } = useSession()
  const navigate = useNav()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const name = serverName || 'this server'

  if (owner)
    return (
      <p className="text-sm text-muted-foreground">
        You own {name}: your account is part of it. To delete both, uninstall Lithium Server on the computer it runs on and delete its data folder. Nothing about you is kept anywhere else.
      </p>
    )

  async function remove() {
    setBusy(true)
    setError('')
    try {
      const key = activeKey()
      await unwrap(api().DELETE('/api/v1/me', { body: { password } }))
      if (key) await signOut(key)
      toast.success(`Your account on ${name} is deleted.`)
      await navigate(servers.get().some((s) => s.user && !s.disabled) ? '/' : '/login')
    } catch (e) {
      setError((e as ApiError).status === 403 ? 'Your password isn’t right.' : (e as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Deletes your account on {name}, with your profiles, history, playlists and requests. Your other servers and the media itself aren’t touched.
      </p>
      <Button variant="outline" className="self-start text-danger hover:text-danger" onClick={() => setOpen(true)}>
        Delete my account
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value)
          setPassword('')
          setError('')
        }}
      >
        <AlertDialogContent className="p-8">
          <form
            className="contents"
            onSubmit={(e) => {
              e.preventDefault()
              void remove()
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>Delete your account on {name}?</AlertDialogTitle>
              <AlertDialogDescription>It’s deleted now, on every device, and can’t be brought back.</AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="delete-password">Your password</Label>
              <Input id="delete-password" type="password" required autoComplete="current-password" className="h-11" value={password} onChange={(e) => setPassword(e.target.value)} />
              {error && (
                <p className="text-sm text-danger" role="alert">
                  {error}
                </p>
              )}
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel type="button">Keep my account</AlertDialogCancel>
              <Button type="submit" variant="destructive" disabled={busy || !password}>
                Delete my account
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
