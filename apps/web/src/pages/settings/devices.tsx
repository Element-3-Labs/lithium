import type { Schemas } from '@lithium/api-client'
import { timeAgo, unwrap } from '@lithium/core'
import { Bot, Cast, Download, Mic, MonitorSmartphone, RotateCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSaving } from '@/hooks/useSaving'
import { cn } from '@/lib/utils'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import SaveButton from '@/components/SaveButton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { agentControl, reportNow, setAgentControl } from '@/lib/agentControl'
import { receiverSettings, setReceiverSettings } from '@/lib/cast'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { checkDesktopUpdate, desktopUpdate, isDesktop } from '@/lib/desktop'
import SettingsSection from '@/components/settings/SettingsSection'
import { CardGrid } from '@/components/SettingsCard'
import VoiceKey from '@/components/settings/VoiceKey'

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
  const saving = useSaving()
  const screenSaving = useSaving()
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
    await saving.track(unwrap(api().PATCH('/api/v1/me/device', { body: { name: next } })))
    await load()
    setDeviceName(null)
    // Your other apps show the new name at once.
    reportNow()
  }

  async function signOutOthers() {
    await unwrap(api().DELETE('/api/v1/me/devices'))
    await load()
  }

  return (
    <SettingsLayout title="Your devices" description="Where you’re signed in, and what this device lets others do." cards>
      <CardGrid>
      <SettingsSection icon={MonitorSmartphone} title="Signed in" scope="account" status={`${devices.length} ${devices.length === 1 ? 'device' : 'devices'}`} description="Sign out anything you don’t recognize. Devices unused for 90 days are signed out on their own." defaultOpen>
      {current && (
        <form className="mb-4 flex flex-col gap-2" onSubmit={(event) => void rename(event)}>
          <label htmlFor="device-name" className="text-sm font-medium">
            This device’s name
          </label>
          <div className="flex gap-3">
            <Input id="device-name" value={deviceName ?? current.name} maxLength={100} required onChange={(event) => setDeviceName(event.target.value)} className="max-w-sm" data-arrival />
            <SaveButton state={saving.state} variant="secondary" disabled={!deviceName?.trim() || deviceName.trim() === current.name} />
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
        <Button variant="secondary" className="self-start" onClick={() => void signOutOthers()}>
          Sign out all other devices
        </Button>
      )}
      </SettingsSection>

      <SettingsSection icon={Cast} title="Casting to this screen" scope="device" status={receiver.allow ? 'Allowed' : 'Off'} description="People at home can play titles here from their phone or computer, and control them from there.">
        <label className="flex cursor-pointer items-center justify-between gap-6">
          <span id="cast-heading">Allow casting to this screen</span>
          <Switch checked={receiver.allow} onCheckedChange={(allow) => setReceiverSettings({ ...receiver, allow })} aria-labelledby="cast-heading" />
        </label>
        {receiver.allow && (
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              // Kept on this device: saved at once.
              void screenSaving.track(Promise.resolve(setReceiverSettings({ ...receiver, name: name.trim() })))
            }}
          >
            <label htmlFor="cast-name" className="text-sm font-medium">
              Screen name
            </label>
            <div className="flex gap-3">
              <Input id="cast-name" value={name} maxLength={100} placeholder={current?.name ?? 'This device'} onChange={(event) => setName(event.target.value)} className="max-w-sm" />
              <SaveButton state={screenSaving.state} variant="secondary" disabled={name.trim() === receiver.name} />
            </div>
          </form>
        )}
      </SettingsSection>

      <SettingsSection icon={Bot} title="Agents" scope="device" status={agents.allow ? 'Allowed' : 'Off'} description="AI agents with one of your API tokens can see what this app shows, open pages and play things. A note appears while they do.">
        <label className="flex cursor-pointer items-center justify-between gap-6">
          <span id="agents-heading">Let agents control this app</span>
          <Switch checked={agents.allow} onCheckedChange={setAgentControl} aria-labelledby="agents-heading" />
        </label>
      </SettingsSection>

      {isDesktop && <DesktopUpdates />}

      {isDesktop && (
        <SettingsSection icon={Mic} title="Voice key" scope="device" status="Hold it and speak" description="Hold the voice key, say what you want (“Daft Punk”, “joue Muse”, “pause”), and let go. Music plays in the background; a page opens in Lithium.">
          <VoiceKey />
        </SettingsSection>
      )}

      </CardGrid>
    </SettingsLayout>
  )
}

/** The desktop app's version and "Check for updates"; an update found is offered in a note. */
function DesktopUpdates() {
  const [version, setVersion] = useState('')
  const update = desktopUpdate.use()
  useEffect(() => {
    void import('@tauri-apps/api/app').then(({ getVersion }) => getVersion()).then(setVersion)
  }, [])
  const status =
    update.state === 'checking' ? 'Checking for updates…'
    : update.state === 'available' ? `Lithium ${update.version} is available.`
    : update.state === 'installing' ? `Installing Lithium ${update.version}…`
    : update.state === 'current' ? 'Lithium is up to date.'
    : update.state === 'failed' ? `Couldn’t check for updates: ${update.message}`
    : 'Checked every hour.'
  return (
    <SettingsSection icon={Download} title="Updates" scope="device" status={update.state === 'available' ? `Version ${version} · ${update.version} available` : version && `Version ${version}`} warning={update.state === 'available'} description="This app looks for a newer Lithium when it opens and every hour, and asks before installing it.">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p role="status" className={cn('text-muted-foreground', update.state === 'failed' && 'text-danger')}>{status}</p>
        <Button variant="secondary" disabled={update.state === 'checking' || update.state === 'installing'} onClick={() => void checkDesktopUpdate(true)}>
          <RotateCw className={cn(update.state === 'checking' && 'motion-safe:animate-spin')} /> Check for updates
        </Button>
      </div>
    </SettingsSection>
  )
}
