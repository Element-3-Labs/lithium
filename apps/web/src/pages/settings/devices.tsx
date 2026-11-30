import type { Schemas } from '@lithium/api-client'
import { timeAgo, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'

/** Each server's settings are their own: choosing another server reloads the page. */
export const keyByFullPath = true

export default function Page() {
  usePersonalServer()
  useTitle('Devices · Lithium')
  const [devices, setDevices] = useState<Schemas['Device'][]>([])
  const load = async () => setDevices(await unwrap(api().GET('/api/v1/me/devices')))
  useEffect(() => {
    void load()
  }, [])

  async function signOut(device: Schemas['Device']) {
    await unwrap(api().DELETE('/api/v1/me/devices/{id}', { params: { path: { id: device.id } } }))
    toast.success(`${device.name} signed out.`)
    await load()
  }

  async function signOutOthers() {
    await unwrap(api().DELETE('/api/v1/me/devices'))
    toast.success('Every other device is signed out.')
    await load()
  }

  return (
    <SettingsLayout title="Your devices" description="Everywhere you’re signed in. Sign out anything you don’t recognize. Devices unused for 90 days are signed out on their own.">
      <ul className="flex flex-col gap-2">
        {devices.map((device) => (
          <li key={device.id} className="flex items-center gap-4 rounded-lg bg-background px-5 py-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {device.name} {device.current && <span className="text-muted-foreground">(this one)</span>}
              </p>
              <p className="text-sm text-muted-foreground">Last used {timeAgo(device.last_used_at)}</p>
            </div>
            {!device.current && (
              <Button variant="ghost" onClick={() => void signOut(device)}>
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
      {devices.length > 1 && (
        <Button variant="secondary" className="mt-6" onClick={() => void signOutOthers()}>
          Sign out all other devices
        </Button>
      )}
    </SettingsLayout>
  )
}
