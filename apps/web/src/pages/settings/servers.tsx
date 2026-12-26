import { Plus, Smartphone, Unplug } from 'lucide-react'
import { useState } from 'react'
import LinkDeviceDialog from '@/components/LinkDeviceDialog'
import NearbyList from '@/components/NearbyList'
import { downText, OwnerMessage } from '@/components/ServerDown'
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
import { Switch } from '@/components/ui/switch'
import { useTitle } from '@/lib/head'
import { refreshLibraries } from '@/lib/libraries'
import { Link, useNav } from '@/lib/nav'
import { removeServer, type ServerEntry, useAllServers } from '@/lib/servers'
import { messages, useDownTest } from '@/lib/reachability'
import { setServerEnabled, signOut } from '@/lib/session'
import { dataText, syncStatus } from '@/lib/userSync'
import { cn } from '@/lib/utils'

/** Every server on this device: its sign-in, signing out of it, removing it, adding another. */
export default function Page() {
  useTitle('Servers · Lithium')
  const list = useAllServers()
  const isDown = useDownTest()
  const said = messages.use()
  const copies = syncStatus.use()
  const [removing, setRemoving] = useState<ServerEntry | null>(null)
  const [linking, setLinking] = useState(false)
  const navigate = useNav()

  async function leave(server: ServerEntry) {
    await signOut(server.key)
    await refreshLibraries()
  }

  async function toggle(server: ServerEntry, on: boolean) {
    await setServerEnabled(server.key, on)
    await refreshLibraries()
  }

  async function remove() {
    const server = removing
    if (!server) return
    if (server.user) await signOut(server.key)
    removeServer(server.key)
    await refreshLibraries()
  }

  function status(server: ServerEntry): { text: string; tone: string } {
    if (server.disabled) return { text: 'Turned off: nothing from it shows until you turn it on', tone: 'text-muted-foreground' }
    if (isDown(server.key)) return { text: `${downText(server.name, server.key)}.`, tone: 'text-muted-foreground' }
    if (server.user) return { text: `Signed in as ${server.user.display_name}`, tone: 'text-success' }
    return { text: 'Signed out', tone: 'text-muted-foreground' }
  }

  return (
    <SettingsLayout title="Servers" description="The Lithium servers this device uses. Each one has its own sign-in, and keeps a copy of your data: settings, what you watched, Favorites, Later and playlists.">
      <ul className="flex flex-col gap-2">
        {list.map((server) => {
          const s = status(server)
          return (
            <li key={server.key} className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg bg-background px-5 py-4">
              {/* The details keep 16rem: past that, the controls wrap below them rather than squeeze them. */}
              <div className="min-w-0 flex-[1_1_16rem]">
                <span className="block font-medium">{server.name || 'Unnamed server'}</span>
                <span className="block truncate text-sm text-muted-foreground" title={server.url || undefined}>{server.url === '' ? 'This server' : server.address ? `${server.address} · at home` : server.url}</span>
                <span className={cn('flex items-center gap-1.5 text-sm', s.tone)}>
                  {isDown(server.key) && <Unplug className="size-3.5 flex-none" aria-hidden />}
                  {s.text}
                </span>
                {server.user && !server.disabled && <span className="block text-sm text-muted-foreground">{dataText(server.key, copies)}</span>}
                {isDown(server.key) && said[server.key] && <div className="mt-2"><OwnerMessage>{said[server.key]}</OwnerMessage></div>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="mr-2 flex cursor-pointer items-center gap-2 text-sm">
                  <Switch
                    checked={!server.disabled}
                    // The last server in use stays on: the app would have nothing to show.
                    disabled={!server.disabled && list.filter((s) => s.user && !s.disabled).length <= 1 && !!server.user}
                    onCheckedChange={(on) => void toggle(server, on)}
                    aria-label={`Use ${server.name || 'this server'}`}
                  />
                  Use this server
                </label>
                {server.disabled ? null : server.user ? (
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
              </div>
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
