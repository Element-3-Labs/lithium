import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { timeAgo } from '@lithium/core'
import { Bell, MailCheck, Megaphone, MessageCircle, Server } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import SecretField from '@/components/SecretField'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { CardGrid } from '@/components/SettingsCard'
import { AddChannel, Fields, ICONS } from '@/components/settings/ChannelDialog'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { type Form, channelChange, kindOf, label, newChannel, phoneNumber, SERVER_HINTS, SERVER_KINDS } from '@/lib/channels'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { useAdvanced } from '@/lib/session'
import { useEvents } from '@/lib/events'
import { encode } from 'uqr'

const BLANK: Schemas['Smtp'] = { host: '', port: 587, security: 'starttls', user: '', from: '' }
const SECURITY = [
  { value: 'starttls', label: 'STARTTLS (port 587)' },
  { value: 'tls', label: 'TLS (port 465)' },
  { value: 'none', label: 'None' },
]
const PORTS: Record<string, number> = { starttls: 587, tls: 465, none: 25 }

export default function Page() {
  useTitle('Notifications · Lithium')
  const [advanced] = useAdvanced()
  const [smtp, setSmtp] = useState<Schemas['Smtp']>(BLANK)
  const [passwordSet, setPasswordSet] = useState(false)
  const [password, setPassword] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)

  const [emailReady, setEmailReady] = useState(false)
  const [whatsapp, setWhatsapp] = useState<Schemas['WhatsAppStatus'] | null>(null)
  const loadWhatsapp = async () => setWhatsapp(await unwrap(api().GET('/api/v1/server/whatsapp')))
  useEvents((event) => {
    if (event.type === 'whatsapp.changed') void loadWhatsapp().catch(() => {})
  })
  useEffect(() => {
    void loadWhatsapp().catch(() => {})
    void unwrap(api().GET('/api/v1/server/email')).then((s) => {
      setEmailReady(Boolean(s.smtp))
      if (s.smtp) setSmtp({ ...s.smtp, user: s.smtp.user ?? '' })
      setPasswordSet(s.password_set)
    })
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const body = { smtp: { ...smtp, host: smtp.host.trim(), from: smtp.from.trim(), user: smtp.user?.trim() || null }, password: password || undefined }
      const saved = await unwrap(api().PUT('/api/v1/server/email', { body }))
      setPasswordSet(saved.password_set)
      setEmailReady(Boolean(saved.smtp))
      setPassword('')
      toast.success('Saved. People can now add Email as a channel.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function test(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const result = await unwrap(api().POST('/api/v1/server/email/test', { body: { to: to.trim() } }))
      if (result.ok) toast.success(`Sent to ${to.trim()}`)
      else toast.error('It wasn’t sent', { description: result.error ?? undefined })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const field = (name: 'host' | 'from' | 'user', label: string, placeholder: string, optional = false) => (
    <div className="flex flex-col gap-2">
      <label htmlFor={`smtp-${name}`} className="text-sm font-medium">
        {label} {optional && <span className="font-normal text-muted-foreground">(optional)</span>}
      </label>
      <Input
        id={`smtp-${name}`}
        value={smtp[name] ?? ''}
        onChange={(e) => setSmtp({ ...smtp, [name]: e.target.value })}
        placeholder={placeholder}
        required={!optional}
        autoComplete="off"
        className="max-w-md"
        data-arrival={name === 'host' ? true : undefined}
      />
    </div>
  )

  return (
    <ServerSettingsLayout
      title="Notifications"
      description="The mail server Lithium sends email through, and the server’s own channels: a public Telegram channel, an admins’ Discord… Each person still chooses their own in their Notifications."
      cards
    >
      <CardGrid>
      <ServerChannels emailReady={emailReady} whatsappReady={whatsapp?.state === 'connected' || whatsapp?.state === 'disconnected'} />
      {whatsapp && <WhatsApp status={whatsapp} onChange={loadWhatsapp} />}
      <SettingsSection icon={Server} title="Mail server" status={smtp.host || 'Not set yet'} defaultOpen={!smtp.host}>
      <form className="flex flex-col gap-4" onSubmit={(e) => void save(e)}>
        {field('host', 'Mail server', 'smtp.example.com')}
        {field('from', 'Sent from', 'Lithium <lithium@example.com>')}
        {field('user', 'Username', 'Often your email address', true)}
        <div className="flex flex-col gap-2">
          <label htmlFor="smtp-password" className="text-sm font-medium">
            Password <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <SecretField id="smtp-password" value={password} onChange={setPassword} saved={passwordSet} what="Mail server password" className="max-w-md" />
        </div>
        {advanced && (
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Security</span>
              <Choice value={smtp.security} onChange={(security) => setSmtp({ ...smtp, security, port: PORTS[security] ?? smtp.port })} options={SECURITY} aria-label="Security" />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="smtp-port" className="text-sm font-medium">
                Port
              </label>
              <Input id="smtp-port" type="number" min={1} max={65535} value={smtp.port} onChange={(e) => setSmtp({ ...smtp, port: Number(e.target.value) })} className="w-28" />
            </div>
          </div>
        )}
        <Button type="submit" className="self-start" disabled={busy}>
          Save
        </Button>
      </form>
      </SettingsSection>

      <SettingsSection icon={MailCheck} title="Send a test" status="Check that mail arrives">
      <form className="flex flex-col gap-4" onSubmit={(e) => void test(e)}>
        <div className="flex flex-wrap gap-3">
          <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@example.com" aria-label="Send a test to" required className="max-w-sm" />
          <Button type="submit" variant="secondary" disabled={busy || !to.trim()}>
            Send
          </Button>
        </div>
      </form>
      </SettingsSection>
      </CardGrid>
    </ServerSettingsLayout>
  )
}

type ServerChannel = Schemas['ServerChannel']
type ServerKind = Schemas['ServerKind']
type Library = { id: number; name: string }

/** The server's own channels: each with the notifications and libraries it carries. */
function ServerChannels({ emailReady, whatsappReady }: { emailReady: boolean; whatsappReady: boolean }) {
  const [list, setList] = useState<Schemas['ServerChannels'] | null>(null)
  const [libraries, setLibraries] = useState<Library[]>([])
  const [adding, setAdding] = useState(false)
  const load = async () => setList(await unwrap(api().GET('/api/v1/server/channels')))
  useEffect(() => {
    void load().catch(() => {})
    void unwrap(api().GET('/api/v1/libraries'))
      .then(setLibraries)
      .catch(() => {})
  }, [])
  if (!list) return null
  const { channels } = list
  return (
    <SettingsSection
      icon={Megaphone}
      title="Channels"
      status={channels.length ? `${channels.length} ${channels.length === 1 ? 'channel' : 'channels'}` : 'None yet'}
      warning={channels.some((c) => c.last_error)}
      description="Where the server itself posts: new titles and episodes for everyone, news for admins. Nothing personal is posted here."
      defaultOpen
    >
      {channels.length === 0 ? (
        <p className="text-sm text-muted-foreground">No channel yet: the server posts nowhere.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {channels.map((channel) => (
            <ChannelCard key={channel.id} channel={channel} kinds={list.kinds} libraries={libraries} onChange={load} />
          ))}
        </ul>
      )}
      <Button variant="secondary" className="self-start" onClick={() => setAdding(true)}>
        Add a channel
      </Button>
      {adding && (
        <AddChannel
          kinds={SERVER_KINDS}
          server
          unready={{
            email: emailReady ? undefined : 'Set up the mail server below first.',
            whatsapp: whatsappReady ? undefined : 'Link a WhatsApp number below first.',
          }}
          onClose={() => setAdding(false)}
          onAdd={async (kind, form) => {
            await unwrap(api().POST('/api/v1/server/channels', { body: newChannel(kind, form) }))
            setAdding(false)
            await load()
          }}
        />
      )}
    </SettingsSection>
  )
}

function ChannelCard({ channel, kinds, libraries, onChange }: { channel: ServerChannel; kinds: ServerKind[]; libraries: Library[]; onChange: () => Promise<void> }) {
  const Icon = ICONS[channel.kind] ?? Bell
  const [testing, setTesting] = useState(false)
  const path = { params: { path: { id: channel.id } } }

  async function patch(body: Schemas['ServerChannelChange']) {
    try {
      await unwrap(api().PATCH('/api/v1/server/channels/{id}', { ...path, body }))
      await onChange()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function test() {
    setTesting(true)
    try {
      const result = await unwrap(api().POST('/api/v1/server/channels/{id}/test', path))
      if (result.ok) toast.success(`Sent to ${channel.name}`)
      else toast.error(`${channel.name} didn’t get it`, { description: result.error ?? undefined })
      await onChange()
    } finally {
      setTesting(false)
    }
  }

  async function remove() {
    await unwrap(api().DELETE('/api/v1/server/channels/{id}', path))
    await onChange()
  }

  const toggle = (list: string[], key: string, on: boolean) => (on ? [...list, key] : list.filter((k) => k !== key))
  const every = channel.libraries.length === 0
  const kindList = (title: string, shown: ServerKind[]) => (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-3 text-sm font-medium text-muted-foreground">{title}</legend>
      {shown.map((kind) => (
        <label key={kind.key} className="flex cursor-pointer items-start justify-between gap-6 text-sm">
          <span>
            <span className="block">{label(kind.key)}</span>
            <span className="block text-muted-foreground">{SERVER_HINTS[kind.key]}</span>
          </span>
          <Switch
            checked={channel.kinds.includes(kind.key)}
            onCheckedChange={(on) => void patch({ kinds: toggle(channel.kinds, kind.key, on) })}
            aria-label={`${label(kind.key)} on ${channel.name}`}
          />
        </label>
      ))}
    </fieldset>
  )
  return (
    <li className="flex flex-col gap-3 rounded-lg bg-background px-5 py-4">
      <div className="flex flex-wrap items-center gap-4">
        <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{channel.name}</p>
          <p className="text-sm text-muted-foreground">
            {kindOf(channel.kind)?.label} · {channel.kinds.length} {channel.kinds.length === 1 ? 'notification' : 'notifications'}
            {channel.last_ok_at ? ` · last sent ${timeAgo(channel.last_ok_at)}` : ''}
          </p>
        </div>
        <Button variant="secondary" size="sm" disabled={testing || !channel.enabled} onClick={() => void test()}>
          Test
        </Button>
        <Switch checked={channel.enabled} onCheckedChange={(enabled) => void patch({ enabled })} aria-label={`Post to ${channel.name}`} />
      </div>
      {channel.last_error && (
        <p className="text-sm text-danger" role="status">
          Last try failed: {channel.last_error}
        </p>
      )}
      <details className="group">
        <summary className="cursor-pointer rounded text-sm text-muted-foreground hover:text-foreground focus-visible:outline-3 focus-visible:outline-ring">
          Notifications, libraries · settings
        </summary>
        <div className="mt-4 flex flex-col gap-6">
          {kindList('For everyone', kinds.filter((k) => !k.admin))}
          {kindList('For admins', kinds.filter((k) => k.admin))}
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-3 text-sm font-medium text-muted-foreground">Libraries</legend>
            <label className="flex cursor-pointer items-start justify-between gap-6 text-sm">
              <span>
                <span className="block">Every library</span>
                <span className="block text-muted-foreground">Turn off to leave out a private one.</span>
              </span>
              <Switch
                checked={every}
                onCheckedChange={(on) => void patch({ libraries: on ? [] : libraries.map((l) => l.id) })}
                aria-label={`Every library on ${channel.name}`}
              />
            </label>
            {!every &&
              libraries.map((library) => (
                <label key={library.id} className="flex cursor-pointer items-center justify-between gap-6 pl-4 text-sm">
                  <span>{library.name}</span>
                  <Switch
                    checked={channel.libraries.includes(library.id)}
                    // The last one off means none: keep at least one (every library is the switch above).
                    disabled={channel.libraries.length === 1 && channel.libraries.includes(library.id)}
                    onCheckedChange={(on) =>
                      void patch({ libraries: on ? [...channel.libraries, library.id] : channel.libraries.filter((id) => id !== library.id) })
                    }
                    aria-label={`${library.name} on ${channel.name}`}
                  />
                </label>
              ))}
          </fieldset>
          <EditChannel channel={channel} onSave={patch} />
          <Button variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void remove()}>
            Remove {channel.name}
          </Button>
        </div>
      </details>
    </li>
  )
}

function EditChannel({ channel, onSave }: { channel: ServerChannel; onSave: (body: Schemas['ServerChannelChange']) => Promise<void> }) {
  const kind = kindOf(channel.kind)
  const initial = (): Form => ({
    name: channel.name,
    ...Object.fromEntries(Object.entries(channel.config).filter(([, v]) => v != null)),
    secret: '',
  })
  const [form, setForm] = useState<Form>(initial)
  if (!kind) return null
  async function submit(event: FormEvent) {
    event.preventDefault()
    await onSave(channelChange(channel.kind, form))
    setForm(initial())
  }
  return (
    <form className="flex flex-col gap-3 border-t pt-4" onSubmit={(e) => void submit(e)}>
      <Fields kind={kind.kind} form={form} setForm={setForm} saved={channel.secret_set} server />
      <Button type="submit" variant="secondary" size="sm" className="self-start">
        Save
      </Button>
    </form>
  )
}

type WhatsAppStatus = Schemas['WhatsAppStatus']

/** The server's linked WhatsApp number: linked by a QR code or a pairing code, then unlinked. */
function WhatsApp({ status, onChange }: { status: WhatsAppStatus; onChange: () => Promise<void> }) {
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const linked = status.state === 'connected' || status.state === 'disconnected'

  async function act(run: () => Promise<unknown>) {
    setBusy(true)
    try {
      await run()
      await onChange()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const link = (phone?: string) => act(() => unwrap(api().POST('/api/v1/server/whatsapp/link', { body: phone ? { phone } : {} })))
  const unlink = () => act(() => unwrap(api().DELETE('/api/v1/server/whatsapp')))

  function withCode(event: FormEvent) {
    event.preventDefault()
    const number = phoneNumber(phone)
    if (!number) toast.error('Enter the number in international format, like +41 79 123 45 67')
    else void link(number)
  }

  const statusText = { unlinked: 'Not linked', linking: 'Linking…', connected: status.number, disconnected: 'Disconnected' }[status.state]
  return (
    <SettingsSection
      icon={MessageCircle}
      title="WhatsApp"
      status={statusText}
      warning={status.state === 'disconnected'}
      description="Lithium sends WhatsApp messages from a number linked here, the way WhatsApp Web is. Then people can add WhatsApp as a channel, and server channels can post in its groups."
      defaultOpen={status.state !== 'connected'}
    >
      {status.state === 'unlinked' && (
        <>
          <p className="text-sm text-muted-foreground">Use a spare number, not your own: WhatsApp may block a number it takes for a bot.</p>
          <Button className="self-start" disabled={busy} onClick={() => void link()}>
            Link with a QR code
          </Button>
          <form className="flex flex-col gap-2" onSubmit={withCode}>
            <label htmlFor="whatsapp-phone" className="text-sm font-medium">
              Or with a pairing code, for the number
            </label>
            <div className="flex flex-wrap gap-3">
              <Input id="whatsapp-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+41 79 123 45 67" autoComplete="off" className="max-w-xs" />
              <Button type="submit" variant="secondary" disabled={busy || !phone.trim()}>
                Get a code
              </Button>
            </div>
          </form>
        </>
      )}
      {status.state === 'linking' && (
        <>
          {status.code ? (
            <>
              <p className="text-sm">On the phone: WhatsApp, Settings, Linked devices, Link a device, then Link with phone number instead. Type:</p>
              <p className="font-mono text-3xl tracking-widest" aria-label={`Pairing code ${status.code.split('').join(' ')}`}>
                {status.code.slice(0, 4)}-{status.code.slice(4)}
              </p>
            </>
          ) : status.qr ? (
            <>
              <p className="text-sm">On the phone: WhatsApp, Settings, Linked devices, Link a device, then scan this code.</p>
              <QrCode text={status.qr} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Asking WhatsApp for a code…</p>
          )}
          {status.error && <p className="text-sm text-danger">{status.error}</p>}
          <Button variant="ghost" className="self-start" disabled={busy} onClick={() => void unlink()}>
            Cancel
          </Button>
        </>
      )}
      {linked && (
        <>
          <p className="text-sm">
            Linked to <span className="font-medium">{status.number}</span>.
          </p>
          {status.error && (
            <p className="text-sm text-danger" role="status">
              {status.error}
            </p>
          )}
          <Button variant="ghost" className="self-start text-danger hover:text-danger" disabled={busy} onClick={() => void unlink()}>
            Unlink {status.number}
          </Button>
        </>
      )}
    </SettingsSection>
  )
}

/** A QR code, dark on white whatever the theme (phones read it so). */
function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { border: 2 })
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('')
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code to scan with WhatsApp" className="size-64 rounded-lg bg-white" shapeRendering="crispEdges">
      <path d={path} fill="black" />
    </svg>
  )
}
