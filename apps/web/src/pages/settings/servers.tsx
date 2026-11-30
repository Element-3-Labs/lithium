import { Plus, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import LinkDeviceDialog from '@/components/LinkDeviceDialog'
import NearbyList from '@/components/NearbyList'
import SettingsLayout from '@/components/SettingsLayout'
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
import { useTitle } from '@/lib/head'
import { refreshLibraries } from '@/lib/libraries'
import { Link, useNav } from '@/lib/nav'
import { removeServer, type ServerEntry, useAllServers } from '@/lib/servers'
import { reachable, signOut } from '@/lib/session'
import { cn } from '@/lib/utils'

/** Every server on this device: its sign-in, signing out of it, removing it, adding another. */
export default function Page() {
  useTitle('Servers · Lithium')
  const list = useAllServers()
  const answers = reachable.use()
  const [removing, setRemoving] = useState<ServerEntry | null>(null)
  const [linking, setLinking] = useState(false)
  const navigate = useNav()

  async function leave(server: ServerEntry) {
    await signOut(server.key)
    toast.success(`Signed out of ${server.name || 'that server'}.`)
    await refreshLibraries()
  }

  async function remove() {
    const server = removing
    if (!server) return
    if (server.user) await signOut(server.key)
    removeServer(server.key)
    toast.success(`${server.name || 'That server'} removed from this device.`)
    await refreshLibraries()
  }

  function status(server: ServerEntry): { text: string; tone: string } {
    if (answers[server.key] === false) return { text: 'Can’t be reached right now', tone: 'text-warning' }
    if (server.user) return { text: `Signed in as ${server.user.display_name}`, tone: 'text-success' }
    return { text: 'Signed out', tone: 'text-muted-foreground' }
  }

  return (
    <SettingsLayout title="Servers" description="The Lithium servers this device uses. Each one has its own sign-in; your account stays on each server, not on this device.">
      <ul className="flex flex-col gap-2">
        {list.map((server) => {
          const s = status(server)
          return (
            <li key={server.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-background px-5 py-4">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{server.name || 'Unnamed server'}</span>
                <span className="block truncate text-sm text-muted-foreground">{server.url === '' ? 'This server' : server.url}</span>
                <span className={cn('block text-sm', s.tone)}>{s.text}</span>
              </span>
              {server.user ? (
                <Button variant="ghost" size="sm" onClick={() => void leave(server)}>
                  Sign out of this server
                </Button>
              ) : (
                <Button variant="secondary" size="sm" asChild>
                  <Link to={`/login?server=${encodeURIComponent(server.key)}`}>Sign in again</Link>
                </Button>
              )}
              {server.url !== '' && (
                <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => setRemoving(server)}>
                  Remove from this device
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button variant="secondary" asChild>
          <Link to="/connect">
            <Plus /> Add a server
          </Link>
        </Button>
        {list.some((s) => s.user) && (
          <Button variant="secondary" onClick={() => setLinking(true)}>
            <Smartphone /> Link a device
          </Button>
        )}
      </div>
      <LinkDeviceDialog open={linking} onOpenChange={setLinking} />
      <div className="mt-8">
        <NearbyList
          onServer={(found) => void navigate(`/connect?address=${encodeURIComponent(found.url)}`)}
          onAdded={() => toast.success('Servers added.')}
        />
      </div>

      <AlertDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name || 'this server'} from this device?</AlertDialogTitle>
            <AlertDialogDescription>Its libraries no longer show here. Nothing changes on the server; you can add it again with its address.</AlertDialogDescription>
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
