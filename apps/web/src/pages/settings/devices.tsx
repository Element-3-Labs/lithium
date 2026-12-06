import type { Schemas } from '@lithium/api-client'
import { timeAgo, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { agentControl, reportNow, setAgentControl } from '@/lib/agentControl'
import { receiverSettings, setReceiverSettings } from '@/lib/cast'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'

/** Each server's settings are their own: choosing another server reloads the page. */
export const keyByFullPath = true

export default function Page() {
  usePersonalServer()
  useTitle('Devices · Lithium')
  const [devices, setDevices] = useState<Schemas['Device'][]>([])
  const receiver = receiverSettings.use()
  const agents = agentControl.use()
  const [name, setName] = useState(receiver.name)
  const current = devices.find((d) => d.current)
  const [deviceName, setDeviceName] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const load = async () => setDevices(await unwrap(api().GET('/api/v1/me/devices')))
  useEffect(() => {
    void load()
  }, [])

  async function signOut(device: Schemas['Device']) {
    await unwrap(api().DELETE('/api/v1/me/devices/{id}', { params: { path: { id: device.id } } }))
    await load()
  }

  async function rename(event: React.FormEvent) {
    event.preventDefault()
    const next = deviceName?.trim()
    if (!next) return
    setSaving(true)
    try {
      await unwrap(api().PATCH('/api/v1/me/device', { body: { name: next } }))
      await load()
      setDeviceName(null)
      // Your other apps show the new name at once.
      reportNow()
    } finally {
      setSaving(false)
    }
  }

  async function signOutOthers() {
    await unwrap(api().DELETE('/api/v1/me/devices'))
    await load()
  }

  return (
    <SettingsLayout title="Your devices" description="Everywhere you’re signed in. Sign out anything you don’t recognize. Devices unused for 90 days are signed out on their own.">
      {current && (
        <form className="mb-8 flex flex-col gap-2" onSubmit={(event) => void rename(event)}>
          <label htmlFor="device-name" className="text-sm font-medium">
            This device’s name
          </label>
          <div className="flex gap-3">
            <Input id="device-name" value={deviceName ?? current.name} maxLength={100} required onChange={(event) => setDeviceName(event.target.value)} className="max-w-sm" data-arrival />
            <Button type="submit" variant="secondary" disabled={saving || !deviceName?.trim() || deviceName.trim() === current.name}>
              Save
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">How your other apps and this list show it, like “Office Mac” or “Living room TV”.</p>
        </form>
      )}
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

      <section aria-labelledby="cast-heading" className="mt-10 flex flex-col gap-4 border-t pt-10">
        <label className="flex cursor-pointer items-start justify-between gap-6">
          <span>
            <span id="cast-heading" className="block font-semibold">
              Allow casting to this screen
            </span>
            <span className="mt-1 block text-sm text-muted-foreground">People at home can play titles here from their phone or computer, and control them from there.</span>
          </span>
          <Switch checked={receiver.allow} onCheckedChange={(allow) => setReceiverSettings({ ...receiver, allow })} aria-labelledby="cast-heading" />
        </label>
        {receiver.allow && (
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              setReceiverSettings({ ...receiver, name: name.trim() })
            }}
          >
            <label htmlFor="cast-name" className="text-sm font-medium">
              Screen name
            </label>
            <div className="flex gap-3">
              <Input id="cast-name" value={name} maxLength={100} placeholder={current?.name ?? 'This device'} onChange={(event) => setName(event.target.value)} className="max-w-sm" />
              <Button type="submit" variant="secondary" disabled={name.trim() === receiver.name}>
                Save
              </Button>
            </div>
          </form>
        )}
      </section>

      <section aria-labelledby="agents-heading" className="mt-10 flex flex-col gap-4 border-t pt-10">
        <label className="flex cursor-pointer items-start justify-between gap-6">
          <span>
            <span id="agents-heading" className="block font-semibold">
              Let agents control this app
            </span>
            <span className="mt-1 block text-sm text-muted-foreground">AI agents with one of your API tokens can see what this app shows, open pages and play things. A note appears while they do.</span>
          </span>
          <Switch checked={agents.allow} onCheckedChange={setAgentControl} aria-labelledby="agents-heading" />
        </label>
      </section>
    </SettingsLayout>
  )
}
