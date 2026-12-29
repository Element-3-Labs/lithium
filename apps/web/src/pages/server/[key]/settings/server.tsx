import type { Schemas } from '@lithium/api-client'
import { timeAgo, unwrap, withScheme } from '@lithium/core'
import { ChartColumn, CircleAlert, CircleCheck, CircleX, Copy, Download, Earth, Fingerprint, House, Tag, Unplug } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import SaveButton from '@/components/SaveButton'
import { CardGrid } from '@/components/SettingsCard'
import PlayerLogoSection from '@/components/settings/PlayerLogoSection'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { type Saving, useSaving } from '@/hooks/useSaving'
import { copyText } from '@/lib/clipboard'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { session } from '@/lib/session'
import { cn } from '@/lib/utils'

function statusOf(settings: Schemas['ServerSettings'] | null) {
  switch (settings?.public_name_status) {
    case 'verified':
      return { icon: CircleCheck, tone: 'text-success', text: 'Verified. This name points to this server.' }
    case 'mismatch':
      return { icon: CircleX, tone: 'text-danger', text: 'The record points to a different Lithium server. Replace its value with the one below.' }
    case 'missing':
      return { icon: CircleAlert, tone: 'text-warning', text: 'Not verified yet. Add this record where you manage the domain’s DNS. It can take up to an hour to show up.' }
    case 'unreachable':
      return { icon: CircleAlert, tone: 'text-warning', text: 'Lithium couldn’t reach DNS to check. It tries again every 6 hours, or check now.' }
    default:
      return null
  }
}

async function copy(text: string) {
  if (!(await copyText(text))) toast('Select the text and press Ctrl+C (or ⌘C) to copy it.')
}

export default function Page() {
  useTitle('Server · Lithium')
  const [settings, setSettings] = useState<Schemas['ServerSettings'] | null>(null)
  const [name, setName] = useState('')
  const [publicName, setPublicName] = useState('')
  const [message, setMessage] = useState('')
  const [homeAddress, setHomeAddress] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [remote, setRemote] = useState<Schemas['RemoteStatus'] | null>(null)
  const [relay, setRelay] = useState('')
  const [remoteError, setRemoteError] = useState('')
  const [usage, setUsage] = useState<Schemas['UsageCount'] | null>(null)
  const [seeUsage, setSeeUsage] = useState(false)
  const status = statusOf(settings)
  const nameSaving = useSaving()
  const messageSaving = useSaving()
  const relaySaving = useSaving()
  const publicNameSaving = useSaving()
  const homeSaving = useSaving()

  function apply(next: Schemas['ServerSettings']) {
    setSettings(next)
    setName(next.name)
    setPublicName(next.public_name ?? '')
    setMessage(next.unavailable_message ?? '')
    setHomeAddress(next.home_address ?? '')
    session.serverName.set(next.name)
  }

  useEffect(() => {
    void unwrap(api().GET('/api/v1/settings/server')).then(apply)
    void unwrap(api().GET('/api/v1/server/usage')).then(setUsage)
    void unwrap(api().GET('/api/v1/remote')).then((r) => {
      setRemote(r)
      setRelay(r.custom_relay ?? '')
    })
  }, [])

  async function saveRemote(body: Schemas['UpdateRemote'], saving?: Saving) {
    setRemoteError('')
    try {
      const request = unwrap(api().PUT('/api/v1/settings/remote', { body }))
      setRemote(await (saving?.track(request) ?? request))
    } catch (e) {
      setRemoteError((e as Error).message)
    }
  }

  async function save(body: Schemas['UpdateServerSettings'], saving?: Saving) {
    setBusy(true)
    setError('')
    try {
      const request = unwrap(api().PUT('/api/v1/settings/server', { body }))
      apply(await (saving?.track(request) ?? request))
      // The admin's own Download buttons follow the switch at once.
      if (body.downloads !== undefined) session.user.set(await unwrap(api().GET('/api/v1/me')))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function saveUsage(enabled: boolean) {
    setError('')
    try {
      setUsage(await unwrap(api().PUT('/api/v1/server/usage', { body: { enabled } })))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function openUsage() {
    // The preview is built when asked: the numbers of right now.
    setUsage(await unwrap(api().GET('/api/v1/server/usage')))
    setSeeUsage(true)
  }

  async function verify() {
    setBusy(true)
    try {
      apply(await unwrap(api().POST('/api/v1/settings/server/verify')))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ServerSettingsLayout title="Server" description="How this server is named for the people who use it and the apps that find it." cards>
      <CardGrid>
      <SettingsSection icon={Tag} title="Name" status={settings?.name ?? 'Loading…'} defaultOpen>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void save({ name }, nameSaving)
        }}
      >
        <Label htmlFor="server-name">Server name</Label>
        <p className="text-sm text-muted-foreground">Shown in apps and on invites, like “Den” or “Our movies”.</p>
        <div className="flex gap-3">
          <Input id="server-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} className="h-11" />
          <SaveButton state={nameSaving.state} variant="secondary" className="h-11" disabled={busy || name.trim() === settings?.name} />
        </div>
      </form>
      </SettingsSection>
      <SettingsSection icon={Unplug} title="When it isn’t answering" status={settings ? (settings.unavailable_message ?? 'No message') : 'Loading…'}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void save({ unavailable_message: message }, messageSaving)
        }}
      >
        <Label htmlFor="unavailable-message">Message when the server isn’t answering</Label>
        <p className="text-sm text-muted-foreground">Shown to everyone when they can’t reach this server, for example when it sleeps at night.</p>
        <Textarea id="unavailable-message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={280} rows={3} placeholder="The server sleeps from 1 to 7 am." />
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground tabular-nums">
            {message.length} / 280
          </span>
          <SaveButton state={messageSaving.state} variant="secondary" disabled={busy || message.trim() === (settings?.unavailable_message ?? '')} />
        </div>
      </form>
      </SettingsSection>

      <PlayerLogoSection />

      {settings && (
        <SettingsSection icon={Download} title="Downloads" status={settings.downloads ? 'People can download media' : 'Off'}>
          <label className="flex cursor-pointer items-start gap-3">
            <Switch
              checked={settings.downloads}
              className="mt-0.5"
              disabled={busy}
              onCheckedChange={(on) => void save({ downloads: on })}
            />
            <span>
              <span className="font-medium">Allow people to download media</span>
              <span className="block text-sm text-muted-foreground">
                People at home can save movies, episodes and music to their devices; friends only once you allow them. Turn it off for someone in Users.
              </span>
            </span>
          </label>
        </SettingsSection>
      )}

      {settings && (
        <SettingsSection icon={House} title="At home" status={settings.home_address ?? settings.home_address_found ?? 'No address found'}>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              void save({ home_address: homeAddress }, homeSaving)
            }}
          >
            <Label htmlFor="home-address">
              Address on your home network <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <p className="text-sm text-muted-foreground">
              At home, the apps reach the server here instead of going out to the internet and back, and casting devices fetch from it.{' '}
              {settings.home_address_found ? `Lithium found ${settings.home_address_found} on its own: set one only if it’s wrong, for example in Docker.` : 'Lithium didn’t find one on its own: set it if the server is on your home network.'}
            </p>
            <div className="flex gap-3">
              <Input
                id="home-address"
                value={homeAddress}
                onChange={(e) => setHomeAddress(e.target.value)}
                placeholder={settings.home_address_found ?? 'http://192.168.1.20:8730'}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                className="h-11"
              />
              <SaveButton state={homeSaving.state} variant="secondary" className="h-11" disabled={busy || homeAddress.trim() === (settings.home_address ?? '')} />
            </div>
          </form>
        </SettingsSection>
      )}

      {remote && (
        <SettingsSection
          icon={Earth}
          title="Remote access"
          status={remote.error ? 'Not working' : !remote.enabled ? 'Off' : !remote.relay ? 'Starting…' : settings?.public_name ? `Reachable from anywhere · ${settings.public_name}${settings.public_name_status === 'verified' ? '' : ' (not checked yet)'}` : 'Reachable from anywhere'}
          warning={!!remote.error || (!!settings?.public_name && settings.public_name_status !== 'verified')}
        >
          <label className="flex cursor-pointer items-start gap-3">
            <Switch
              checked={remote.enabled}
              className="mt-0.5"
              onCheckedChange={(on) => void saveRemote({ enabled: on })}
            />
            <span>
              <span className="font-medium">Reach this server from anywhere</span>
              <span className="block text-sm text-muted-foreground">
                Lets Lithium apps reach this server by its key from anywhere, peer to peer and encrypted, with no port to open. Coming to the apps: for now, away from home they use the server’s address. When a direct path isn’t possible, traffic goes through a relay that can’t read it.
              </span>
            </span>
          </label>
          {remote.error ? (
            <p className="text-sm text-danger" role="alert">
              {remote.error}
            </p>
          ) : remote.enabled ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Status</dt>
              <dd className={remote.relay || remote.addresses.length ? 'text-success' : 'text-muted-foreground'}>
                {remote.relay ? 'Reachable' : remote.addresses.length ? 'Reachable on the local network; looking for a relay' : 'Starting…'}
              </dd>
              <>
                <dt className="text-muted-foreground">Relay</dt>
                <dd className="break-all">{remote.relay ?? '—'}</dd>
                <dt className="text-muted-foreground">Direct</dt>
                <dd className="break-all tabular-nums">{remote.addresses.join(', ') || '—'}</dd>
              </>
            </dl>
          ) : null}
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void saveRemote({ relay }, relaySaving)
            }}
          >
            <Label htmlFor="remote-relay">
              Your own relay <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <div className="flex gap-3">
              <Input id="remote-relay" value={relay} onChange={(e) => setRelay(e.target.value)} onBlur={(e) => setRelay(withScheme(e.target.value))} placeholder="https://relay.example.com" spellCheck={false} className="h-11" />
              <SaveButton state={relaySaving.state} variant="secondary" className="h-11" />
            </div>
            <p className="text-sm text-muted-foreground">
              Leave empty to use the free public relays of{' '}
              <a href="https://n0.computer/" target="_blank" rel="noopener" className="text-primary underline underline-offset-4">
                n0
              </a>
              , the makers of{' '}
              <a href="https://www.iroh.computer/" target="_blank" rel="noopener" className="text-primary underline underline-offset-4">
                iroh
              </a>
              , which connects you to your server.{' '}
              <a href="https://docs.iroh.computer/concepts/relays" target="_blank" rel="noopener" className="text-primary underline underline-offset-4">
                Running a relay of your own
              </a>
            </p>
          </form>
          {remoteError && (
            <p className="text-sm text-danger" role="alert">
              {remoteError}
            </p>
          )}
          {settings && (
            <>
            <form
              className="flex flex-col gap-3 border-t border-border pt-5"
              onSubmit={(e) => {
                e.preventDefault()
                void save({ public_name: publicName }, publicNameSaving)
              }}
            >
              <Label htmlFor="public-name">
                Public name <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <p className="text-sm text-muted-foreground">
                A domain you own, so people find this server by name instead of by its key. Lithium proves it’s yours with one DNS record. No account anywhere. The name only helps find the server: connections still go through iroh, directly or through the relay above, n0’s or your own.
              </p>
              <div className="flex gap-3">
                <Input
                  id="public-name"
                  value={publicName}
                  onChange={(e) => setPublicName(e.target.value)}
                  placeholder="den.example.com"
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="off"
                  className="h-11"
                />
                <SaveButton state={publicNameSaving.state} variant="secondary" className="h-11" disabled={busy || publicName.trim() === (settings?.public_name ?? '')} />
              </div>
            </form>

            {settings?.public_name && status && (
              <div className="mt-2 flex flex-col gap-5">
                <p className="flex items-start gap-3" role="status">
                  <status.icon className={cn('mt-0.5 size-5 shrink-0', status.tone)} aria-hidden="true" />
                  <span>{status.text}</span>
                </p>
                {settings.public_name_status !== 'verified' && (
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 rounded-lg bg-surface-raised p-5 text-sm">
                    <dt className="text-muted-foreground">Type</dt>
                    <dd className="col-span-2 font-mono">TXT</dd>
                    <dt className="text-muted-foreground">Name</dt>
                    <dd className="font-mono break-all">{settings.dns_record_name}</dd>
                    <Button variant="ghost" size="icon" aria-label={`Copy record name ${settings.dns_record_name}`} onClick={() => void copy(settings.dns_record_name ?? '')}>
                      <Copy />
                    </Button>
                    <dt className="text-muted-foreground">Value</dt>
                    <dd className="font-mono break-all">{settings.dns_record_value}</dd>
                    <Button variant="ghost" size="icon" aria-label="Copy record value" onClick={() => void copy(settings.dns_record_value)}>
                      <Copy />
                    </Button>
                  </dl>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="secondary" disabled={busy} onClick={() => void verify()}>
                    Check again
                  </Button>
                  {settings.public_name_checked_at && <span className="text-sm text-muted-foreground">Checked {timeAgo(settings.public_name_checked_at)}</span>}
                </div>
              </div>
            )}
            </>
          )}
        </SettingsSection>
      )}

      {usage && (
        <SettingsSection icon={ChartColumn} title="Usage count" status={usage.enabled ? 'Counted, anonymously' : 'Off'}>
          <label className="flex cursor-pointer items-start gap-3">
            <Switch checked={usage.enabled} className="mt-0.5" onCheckedChange={(on) => void saveUsage(on)} />
            <span>
              <span className="font-medium">Count this server in Lithium’s usage numbers</span>
              <span className="block text-sm text-muted-foreground">
                Once a day, the server tells lithium.stream its version, its system, and how many TVs, phones, computers and browsers used it. Nothing identifies the server or the people who use it. The apps send nothing.
              </span>
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => void openUsage()}>
              See what’s sent
            </Button>
            {usage.last_sent && <span className="text-sm text-muted-foreground">Last sent on {usage.last_sent}</span>}
          </div>
          <Dialog open={seeUsage} onOpenChange={setSeeUsage}>
            <DialogContent className="p-8 sm:max-w-lg">
              <DialogHeader>
                <DialogTitle className="text-xl">What’s sent</DialogTitle>
                <DialogDescription>{usage.enabled ? 'The next count, exactly as the server sends it. Apps are the devices used in the last 24 hours; the first count of a month adds the last 30 days.' : 'Nothing is sent while the count is off. If you turn it on, the next count would be this.'}</DialogDescription>
              </DialogHeader>
              <pre tabIndex={0} aria-label="The next usage count" className="max-h-96 overflow-auto rounded-md border bg-surface p-3 text-xs leading-relaxed whitespace-pre-wrap break-all" data-arrival>
                {JSON.stringify(usage.preview, null, 2)}
              </pre>
            </DialogContent>
          </Dialog>
        </SettingsSection>
      )}

      {settings && (
        <SettingsSection icon={Fingerprint} title="Server key" status={`${settings.public_key.slice(0, 12)}…`}>
          <p className="text-sm text-muted-foreground">
            Identifies this server to apps and other servers. It never changes; back up <code className="font-mono">identity.key</code> in the data folder to keep it.
          </p>
          <p className="font-mono text-sm break-all">{settings.public_key}</p>
        </SettingsSection>
      )}
      </CardGrid>
      {error && (
        <p className="mt-4 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </ServerSettingsLayout>
  )
}
