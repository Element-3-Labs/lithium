import type { Schemas } from '@lithium/api-client'
import { timeAgo, unwrap } from '@lithium/core'
import { Bell, ChevronDown, Filter, Monitor, Send, Settings2 } from 'lucide-react'
import { type FormEvent, useEffect, useId, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import SaveButton from '@/components/SaveButton'
import { CardGrid } from '@/components/SettingsCard'
import { AddChannel, Fields, ICONS } from '@/components/settings/ChannelDialog'
import NewTitleFilters, { useGenres } from '@/components/settings/NewTitleFilters'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import { NotificationSettings, NotificationsSwitch } from '@/components/settings/DeviceControls'
import SettingsSection from '@/components/settings/SettingsSection'
import { useSaving } from '@/hooks/useSaving'
import { isTv } from '@/lib/tv'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { type Form, KINDS, channelChange, groups, kindOf, label, NOTIFICATIONS, newChannel, type Override, overrideOf, withOverride } from '@/lib/channels'
import { api, deviceName } from '@/lib/connection'
import { cn } from '@/lib/utils'
import { useTitle } from '@/lib/head'
import { notifications, notificationsSupported, requestNotificationPermission } from '@/lib/notifications'
import { useSession } from '@/lib/session'

/** Each server's notifications are their own: choosing another server reloads the page. */
export const keyByFullPath = true

type Settings = Schemas['NotificationSettings']
type Channel = Schemas['Channel']

export default function Page() {
  usePersonalServer()
  useTitle('Notifications · Lithium')
  const { isAdmin } = useSession()
  const popups = notifications.use().on
  const [settings, setSettings] = useState<Settings | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [libraries, setLibraries] = useState<Schemas['Library'][]>([])
  const [adding, setAdding] = useState(false)
  const genres = useGenres(libraries)
  const loadChannels = async () => setChannels(await unwrap(api().GET('/api/v1/me/channels')))
  useEffect(() => {
    void unwrap(api().GET('/api/v1/me/notifications')).then(setSettings)
    void unwrap(api().GET('/api/v1/libraries')).then(setLibraries)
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
  const newTitles = { libraries, genres, person: settings.filters }
  const chosen = [settings.filters?.libraries?.length, settings.filters?.skip_genres?.length, settings.filters?.announce].filter(Boolean).length

  return (
    <SettingsLayout title="Notifications" description="What Lithium tells you, and where: on this device, Telegram, Discord, Slack, WhatsApp, email, ntfy or a webhook." cards>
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
          icon={Filter}
          title="New titles"
          scope="account"
          status={chosen ? 'Your choice' : 'Everything new'}
          description="What “New in libraries” and “New episode” tell you about. Each channel follows this unless you choose otherwise for it."
        >
          <NewTitleFilters
            filters={settings.filters}
            libraries={libraries}
            genres={genres}
            disabled={!settings.on}
            onChange={(filters) => void choose({ on: settings.on, kinds, filters: { ...filters, libraries: filters.libraries?.length ? filters.libraries : null } })}
          />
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
                <ChannelCard key={channel.id} channel={channel} kinds={shown} newTitles={newTitles} onChange={loadChannels} />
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
          kinds={KINDS.filter((k) => k.kind !== 'device' || (!channels.some((c) => c.this_device) && notificationsSupported()))}
          unready={{
            email: settings.email_ready ? undefined : 'An admin sets up the server’s email first.',
            whatsapp: settings.whatsapp_ready ? undefined : 'The server’s admin links a WhatsApp number first.',
          }}
          onClose={() => setAdding(false)}
          onAdd={async (kind, form) => {
            if (kind === 'device' && !(await requestNotificationPermission())) {
              toast.error('Notifications are blocked', { description: 'Allow Lithium to show notifications in your system’s or browser’s settings, then try again.' })
              return
            }
            const body = kind === 'device' ? { kind, name: deviceName() } : newChannel(kind, form)
            await unwrap(api().POST('/api/v1/me/channels', { body }))
            setAdding(false)
            await loadChannels()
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

type NewTitles = { libraries: Schemas['Library'][]; genres: string[]; person: Schemas['Filters'] }

function ChannelCard({ channel, kinds, newTitles, onChange }: { channel: Channel; kinds: Schemas['NotificationKind'][]; newTitles: NewTitles; onChange: () => Promise<void> }) {
  const Icon = ICONS[channel.kind] ?? Bell
  const [testing, setTesting] = useState(false)
  const path = { params: { path: { id: channel.id } } }

  const send = async (body: Schemas['ChannelChange']) => {
    await unwrap(api().PATCH('/api/v1/me/channels/{id}', { ...path, body }))
    await onChange()
  }
  const patch = (body: Schemas['ChannelChange']) => send(body).catch((e: Error) => void toast.error(e.message))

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

  const [open, setOpen] = useState(false)
  const panel = useId()
  const custom =
    kinds.filter((k) => overrideOf(channel.overrides, k.key) !== 'same').length +
    (['libraries', 'skip_genres', 'announce'] as const).filter((k) => channel.filters?.[k] != null).length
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
            {custom > 0 ? ` · ${custom} chosen here` : ''}
            {channel.last_ok_at ? ` · last sent ${timeAgo(channel.last_ok_at)}` : ''}
          </p>
        </div>
        <Button variant="secondary" size="sm" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}>
          <Settings2 aria-hidden /> Settings
          <ChevronDown className={cn('transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
        </Button>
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
      {open && (
        <div id={panel} className="flex flex-col border-t pt-4 gap-3">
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
          <div className="mt-3 border-t pt-4">
            <p className="mb-4 text-sm font-medium">New titles</p>
            <NewTitleFilters
              filters={channel.filters}
              inherit={newTitles.person}
              libraries={newTitles.libraries}
              genres={newTitles.genres}
              name={channel.name}
              onChange={(filters) => void patch({ filters })}
            />
          </div>
          <EditChannel channel={channel} onSave={send} />
          <Button variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void remove()}>
            Remove {channel.name}
          </Button>
        </div>
      )}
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
  const saving = useSaving()
  if (!kind || kind.kind === 'device') return null
  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      await saving.track(onSave(channelChange(channel.kind, form)))
      setForm(initial())
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return (
    <form className="mt-4 flex flex-col gap-3 border-t pt-4" onSubmit={(e) => void submit(e)}>
      <Fields kind={kind.kind} form={form} setForm={setForm} saved={channel.secret_set} />
      <SaveButton state={saving.state} variant="secondary" size="sm" className="self-start" />
    </form>
  )
}
