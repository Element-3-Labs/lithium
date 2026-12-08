import type { Schemas } from '@lithium/api-client'
import { timeAgo, unwrap } from '@lithium/core'
import { Bell, Hash, Mail, MessageSquare, Monitor, Send, Webhook } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import SecretField from '@/components/SecretField'
import { CardGrid } from '@/components/SettingsCard'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import { NotificationSettings, NotificationsSwitch } from '@/components/settings/DeviceControls'
import SettingsSection from '@/components/settings/SettingsSection'
import { isTv } from '@/lib/tv'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { type Form, type Kind, KINDS, channelChange, groups, kindOf, label, NOTIFICATIONS, newChannel, type Override, overrideOf, withOverride } from '@/lib/channels'
import { api, deviceName } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { notifications, notificationsSupported, requestNotificationPermission } from '@/lib/notifications'
import { useAdvanced, useSession } from '@/lib/session'

/** Each server's notifications are their own: choosing another server reloads the page. */
export const keyByFullPath = true

const ICONS: Record<string, typeof Bell> = { device: Monitor, telegram: Send, discord: MessageSquare, slack: Hash, email: Mail, ntfy: Bell, webhook: Webhook }

type Settings = Schemas['NotificationSettings']
type Channel = Schemas['Channel']

export default function Page() {
  usePersonalServer()
  useTitle('Notifications · Lithium')
  const { isAdmin } = useSession()
  const popups = notifications.use().on
  const [settings, setSettings] = useState<Settings | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [adding, setAdding] = useState(false)
  const loadChannels = async () => setChannels(await unwrap(api().GET('/api/v1/me/channels')))
  useEffect(() => {
    void unwrap(api().GET('/api/v1/me/notifications')).then(setSettings)
    void loadChannels()
  }, [])

  async function choose(body: Schemas['NotificationChoice']) {
    try {
      setSettings(await unwrap(api().PUT('/api/v1/me/notifications', { body })))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!settings) return <SettingsLayout title="Notifications" description="" />
  const kinds = Object.fromEntries(settings.kinds.map((k) => [k.key, k.enabled]))
  const { everyone, admins } = groups(settings.kinds, isAdmin)
  const shown = [...everyone, ...admins]

  return (
    <SettingsLayout title="Notifications" description="What Lithium tells you, and where: on this device, Telegram, Discord, Slack, email, ntfy or a webhook." cards>
      <CardGrid>
        <SettingsSection icon={Bell} title="What you get" scope="everywhere" status={settings.on ? `${shown.filter((k) => k.enabled).length} of ${shown.length} on` : 'All off'} defaultOpen>
          <label className="flex cursor-pointer items-start justify-between gap-6">
            <span>
              <span id="notifications-on" className="block font-semibold">
                Notifications
              </span>
              <span className="mt-1 block text-sm text-muted-foreground">Turn them all off here, without losing your choices.</span>
            </span>
            <Switch checked={settings.on} onCheckedChange={(on) => void choose({ on, kinds })} aria-labelledby="notifications-on" data-arrival />
          </label>
          <div className={settings.on ? undefined : 'opacity-50'}>
            <KindList title="For you" kinds={everyone} disabled={!settings.on} onChange={(key, on) => void choose({ on: settings.on, kinds: { ...kinds, [key]: on } })} />
            {admins.length > 0 && (
              <KindList title="For admins" kinds={admins} disabled={!settings.on} onChange={(key, on) => void choose({ on: settings.on, kinds: { ...kinds, [key]: on } })} />
            )}
          </div>
        </SettingsSection>

        <SettingsSection
          icon={Send}
          title="Where they go"
          scope="account"
          status={channels.length ? `${channels.length} ${channels.length === 1 ? 'channel' : 'channels'}` : 'No channel yet'}
          warning={channels.some((c) => c.last_error)}
          description="Each channel gets the notifications turned on above, unless you choose otherwise for it."
          defaultOpen
        >
          {channels.length === 0 ? (
            <p className="text-sm text-muted-foreground">No channel yet: nothing reaches you.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {channels.map((channel) => (
                <ChannelCard key={channel.id} channel={channel} kinds={shown} onChange={loadChannels} />
              ))}
            </ul>
          )}
          <Button variant="secondary" className="self-start" onClick={() => setAdding(true)}>
            Add a channel
          </Button>
        </SettingsSection>

        {!isTv() && notificationsSupported() && (
          <SettingsSection
            icon={Monitor}
            title="Pop-ups on this device"
            scope="device"
            status={popups ? 'On' : 'Off'}
            description="Your system shows what starts playing and what you cast here. Your notifications above reach this device once you add it as a channel."
          >
            <label className="flex cursor-pointer items-center justify-between gap-6">
              <span id="notifications-heading">Show pop-ups</span>
              <NotificationsSwitch />
            </label>
            <NotificationSettings />
          </SettingsSection>
        )}
      </CardGrid>

      {adding && (
        <AddChannel
          emailReady={settings.email_ready}
          hasDevice={channels.some((c) => c.this_device)}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false)
            void loadChannels()
          }}
        />
      )}
    </SettingsLayout>
  )
}

function KindList({ title, kinds, disabled, onChange }: { title: string; kinds: Schemas['NotificationKind'][]; disabled: boolean; onChange: (key: string, on: boolean) => void }) {
  return (
    <fieldset className="mt-6 flex flex-col gap-3" disabled={disabled}>
      <legend className="mb-3 text-sm font-medium text-muted-foreground">{title}</legend>
      {kinds.map((kind) => (
        <label key={kind.key} className="flex cursor-pointer items-start justify-between gap-6">
          <span>
            <span className="block">{label(kind.key)}</span>
            <span className="block text-sm text-muted-foreground">{NOTIFICATIONS[kind.key]?.hint}</span>
          </span>
          <Switch checked={kind.enabled} disabled={disabled} onCheckedChange={(on) => onChange(kind.key, on)} aria-label={label(kind.key)} />
        </label>
      ))}
    </fieldset>
  )
}

const OVERRIDES = [
  { value: 'same', label: 'As above' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
]

function ChannelCard({ channel, kinds, onChange }: { channel: Channel; kinds: Schemas['NotificationKind'][]; onChange: () => Promise<void> }) {
  const Icon = ICONS[channel.kind] ?? Bell
  const [testing, setTesting] = useState(false)
  const path = { params: { path: { id: channel.id } } }

  async function patch(body: Schemas['ChannelChange']) {
    try {
      await unwrap(api().PATCH('/api/v1/me/channels/{id}', { ...path, body }))
      await onChange()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function test() {
    setTesting(true)
    try {
      const result = await unwrap(api().POST('/api/v1/me/channels/{id}/test', path))
      if (result.ok) toast.success(`Sent to ${channel.name}`)
      else toast.error(`${channel.name} didn’t get it`, { description: result.error ?? undefined })
      await onChange()
    } finally {
      setTesting(false)
    }
  }

  async function remove() {
    await unwrap(api().DELETE('/api/v1/me/channels/{id}', path))
    await onChange()
  }

  const custom = kinds.filter((k) => overrideOf(channel.overrides, k.key) !== 'same').length
  return (
    <li className="flex flex-col gap-3 rounded-lg bg-background px-5 py-4">
      <div className="flex flex-wrap items-center gap-4">
        <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {channel.name} {channel.this_device && <span className="text-muted-foreground">(this device)</span>}
          </p>
          <p className="text-sm text-muted-foreground">
            {kindOf(channel.kind)?.label}
            {channel.last_ok_at ? ` · last sent ${timeAgo(channel.last_ok_at)}` : ''}
          </p>
        </div>
        <Button variant="secondary" size="sm" disabled={testing || !channel.enabled} onClick={() => void test()}>
          Test
        </Button>
        <Switch checked={channel.enabled} onCheckedChange={(enabled) => void patch({ enabled })} aria-label={`Send to ${channel.name}`} />
      </div>
      {channel.last_error && (
        <p className="text-sm text-danger" role="status">
          Last try failed: {channel.last_error}
        </p>
      )}
      <details className="group">
        <summary className="cursor-pointer rounded text-sm text-muted-foreground hover:text-foreground focus-visible:outline-3 focus-visible:outline-ring">
          Notifications{custom > 0 ? `: ${custom} chosen here` : ': as above'} · settings
        </summary>
        <div className="mt-4 flex flex-col gap-3">
          {kinds.map((kind) => (
            <div key={kind.key} className="flex items-center justify-between gap-6 text-sm">
              <span>{label(kind.key)}</span>
              <Choice
                value={overrideOf(channel.overrides, kind.key)}
                onChange={(choice) => void patch({ overrides: withOverride(channel.overrides, kind.key, choice as Override) })}
                options={OVERRIDES}
                aria-label={`${label(kind.key)} on ${channel.name}`}
              />
            </div>
          ))}
          <EditChannel channel={channel} onSave={patch} />
          <Button variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void remove()}>
            Remove {channel.name}
          </Button>
        </div>
      </details>
    </li>
  )
}

function EditChannel({ channel, onSave }: { channel: Channel; onSave: (body: Schemas['ChannelChange']) => Promise<void> }) {
  const kind = kindOf(channel.kind)
  const initial = (): Form => ({
    name: channel.name,
    ...Object.fromEntries(Object.entries(channel.config).filter(([, v]) => v != null)),
    secret: '',
  })
  const [form, setForm] = useState<Form>(initial)
  if (!kind || kind.kind === 'device') return null
  async function submit(event: FormEvent) {
    event.preventDefault()
    await onSave(channelChange(channel.kind, form))
    setForm(initial())
  }
  return (
    <form className="mt-4 flex flex-col gap-3 border-t pt-4" onSubmit={(e) => void submit(e)}>
      <Fields kind={kind.kind} form={form} setForm={setForm} saved={channel.secret_set} />
      <Button type="submit" variant="secondary" size="sm" className="self-start">
        Save
      </Button>
    </form>
  )
}

/** A channel's name and the fields of its kind; expert ones behind Advanced. */
function Fields({ kind, form, setForm, saved }: { kind: Kind; form: Form; setForm: (form: Form) => void; saved: boolean }) {
  const [advanced] = useAdvanced()
  const fields = kindOf(kind)?.fields.filter((f) => advanced || !f.advanced) ?? []
  return (
    <>
      <div className="flex flex-col gap-2">
        <label htmlFor={`channel-${kind}-name`} className="text-sm font-medium">
          Name <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Input id={`channel-${kind}-name`} value={form.name ?? ''} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={kindOf(kind)?.label} />
      </div>
      {fields.map((field) => (
        <div key={field.name} className="flex flex-col gap-2">
          <label htmlFor={`channel-${kind}-${field.name}`} className="text-sm font-medium">
            {field.label} {field.optional && <span className="font-normal text-muted-foreground">(optional)</span>}
          </label>
          {field.secret ? (
            <SecretField
              id={`channel-${kind}-${field.name}`}
              value={form.secret ?? ''}
              onChange={(secret) => setForm({ ...form, secret })}
              saved={saved}
              what={field.label}
              placeholder={field.placeholder}
            />
          ) : (
            <Input
              id={`channel-${kind}-${field.name}`}
              value={form[field.name] ?? ''}
              onChange={(e) => setForm({ ...form, [field.name]: e.target.value })}
              placeholder={field.placeholder}
              required={!field.optional}
              autoComplete="off"
            />
          )}
        </div>
      ))}
    </>
  )
}

function AddChannel({ emailReady, hasDevice, onClose, onAdded }: { emailReady: boolean; hasDevice: boolean; onClose: () => void; onAdded: () => void }) {
  const [kind, setKind] = useState<Kind | null>(null)
  const [form, setForm] = useState<Form>({})
  const [busy, setBusy] = useState(false)
  const available = KINDS.filter((k) => k.kind !== 'device' || (!hasDevice && notificationsSupported()))

  async function add(chosen: Kind, body: Schemas['NewChannel']) {
    setBusy(true)
    try {
      if (chosen === 'device' && !(await requestNotificationPermission())) {
        toast.error('Notifications are blocked', { description: 'Allow Lithium to show notifications in your system’s or browser’s settings, then try again.' })
        return
      }
      await unwrap(api().POST('/api/v1/me/channels', { body }))
      onAdded()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const chosen = kind ? kindOf(kind) : null
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{chosen ? chosen.label : 'Add a channel'}</DialogTitle>
          <DialogDescription>{chosen ? chosen.how : 'Where should notifications go?'}</DialogDescription>
        </DialogHeader>
        {!chosen ? (
          <ul className="flex flex-col gap-1">
            {available.map((k) => {
              const Icon = ICONS[k.kind] ?? Bell
              const off = k.kind === 'email' && !emailReady
              return (
                <li key={k.kind}>
                  <button
                    type="button"
                    disabled={off || busy}
                    onClick={() => (k.kind === 'device' ? void add('device', { kind: 'device', name: deviceName() }) : setKind(k.kind))}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left hover:bg-foreground/5 focus-visible:outline-3 focus-visible:outline-ring disabled:opacity-50"
                  >
                    <Icon className="size-5 text-muted-foreground" aria-hidden />
                    <span>
                      <span className="block">{k.label}</span>
                      {off && <span className="block text-sm text-muted-foreground">An admin sets up the server’s email first.</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              void add(chosen.kind, newChannel(chosen.kind, form))
            }}
          >
            <Fields kind={chosen.kind} form={form} setForm={setForm} saved={false} />
            <div className="flex justify-between gap-3">
              <Button type="button" variant="ghost" onClick={() => setKind(null)}>
                Back
              </Button>
              <Button type="submit" disabled={busy}>
                Add
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
