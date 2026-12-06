import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { MailCheck, Server } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import SecretField from '@/components/SecretField'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { CardGrid } from '@/components/SettingsCard'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { useAdvanced } from '@/lib/session'

const BLANK: Schemas['Smtp'] = { host: '', port: 587, security: 'starttls', user: '', from: '' }
const SECURITY = [
  { value: 'starttls', label: 'STARTTLS (port 587)' },
  { value: 'tls', label: 'TLS (port 465)' },
  { value: 'none', label: 'None' },
]
const PORTS: Record<string, number> = { starttls: 587, tls: 465, none: 25 }

export default function Page() {
  useTitle('Email · Lithium')
  const [advanced] = useAdvanced()
  const [smtp, setSmtp] = useState<Schemas['Smtp']>(BLANK)
  const [passwordSet, setPasswordSet] = useState(false)
  const [password, setPassword] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void unwrap(api().GET('/api/v1/server/email')).then((s) => {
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
    <ServerSettingsLayout title="Email" description="The mail server Lithium sends notifications through. Each person then adds their own address as a channel in their Notifications." cards>
      <CardGrid>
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
