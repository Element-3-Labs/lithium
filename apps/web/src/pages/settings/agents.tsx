import type { Schemas } from '@lithium/api-client'
import { timeAgo, unwrap } from '@lithium/core'
import { Bot, KeyRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import { CardGrid } from '@/components/SettingsCard'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { copyText } from '@/lib/clipboard'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { entry, isAdminOf } from '@/lib/servers'
import { useAdvanced } from '@/lib/session'

/** Each server's tokens are their own: choosing another server reloads the page. */
export const keyByFullPath = true

type Scope = Schemas['Scope']
const LEVELS: { value: Scope; label: string; description: string }[] = [
  { value: 'read', label: 'Look only', description: 'See your libraries, playlists, requests and open apps.' },
  { value: 'control', label: 'Everyday use', description: 'Also play, make playlists, rate, request titles and drive your open apps.' },
  { value: 'manage', label: 'Run the server', description: 'Also downloads, requests to decide, jobs, scans and the wanted list. Not settings, people or libraries.' },
  { value: 'full', label: 'Everything you can do', description: 'Also change settings, libraries and downloads, as you can.' },
]
const EXPIRY = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: 'A year' },
]

/** The server's address as an agent on this network reaches it. */
const serverUrl = (key: string | null) => entry(key)?.url || location.origin

export default function Page() {
  const key = usePersonalServer()
  useTitle('Agents & API · Lithium')
  const [advanced] = useAdvanced()
  const [tokens, setTokens] = useState<Schemas['ApiToken'][]>([])
  const [name, setName] = useState('')
  const [scope, setScope] = useState<Scope>('control')
  const [expiry, setExpiry] = useState('90')
  const [made, setMade] = useState<Schemas['CreatedApiToken'] | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const load = async () => setTokens(await unwrap(api().GET('/api/v1/me/tokens')))
  useEffect(() => {
    void load()
  }, [])

  async function create(event: React.FormEvent) {
    event.preventDefault()
    try {
      const token = await unwrap(
        api().POST('/api/v1/me/tokens', { body: { name: name.trim(), scope, expires_days: expiry === 'never' ? null : Number(expiry) } }),
      )
      setMade(token)
      setName('')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function revoke(token: Schemas['ApiToken']) {
    await unwrap(api().DELETE('/api/v1/me/tokens/{id}', { params: { path: { id: token.id } } }))
    if (made?.id === token.id) setMade(null)
    await load()
  }

  const setup = made ? `claude mcp add --transport http lithium ${serverUrl(key)}/mcp --header "Authorization: Bearer ${made.secret}"` : ''
  const json = made
    ? JSON.stringify({ mcpServers: { lithium: { type: 'http', url: `${serverUrl(key)}/mcp`, headers: { Authorization: `Bearer ${made.secret}` } } } }, null, 2)
    : ''
  const copy = (text: string) => void copyText(text, field.current).then((ok) => toast(ok ? 'Copied' : 'Press Ctrl+C (or ⌘C) to copy it.'))

  return (
    <SettingsLayout
      title="Agents & API"
      description="Let AI agents and scripts use Lithium for you: find and play titles, make playlists, ask for movies, and drive your open apps. Each token acts as you, within the level you choose."
      cards
    >
      <CardGrid>
      <SettingsSection icon={KeyRound} title="New token" scope="account" status="For an agent, a script or an app" defaultOpen>
      <form onSubmit={(e) => void create(e)} className="flex flex-col gap-6" data-arrival>
        <div className="flex flex-col gap-2">
          <label htmlFor="token-name" className="text-sm font-medium">
            What it’s for
          </label>
          <Input id="token-name" value={name} maxLength={100} placeholder="Claude on my laptop" onChange={(e) => setName(e.target.value)} className="max-w-sm" required />
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">What it may do</legend>
          {LEVELS.filter((level) => level.value !== 'manage' || isAdminOf(entry(key))).map((level) => (
            <label key={level.value} className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2 hover:bg-foreground/5 has-focus-visible:ring-2 has-focus-visible:ring-ring">
              <input type="radio" name="scope" value={level.value} checked={scope === level.value} onChange={() => setScope(level.value)} className="mt-1 size-4 accent-primary" />
              <span>
                <span className="block">{level.label}</span>
                <span className="block text-sm text-muted-foreground">{level.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Stops working after</span>
          <Choice value={expiry} onChange={setExpiry} options={advanced ? [...EXPIRY, { value: 'never', label: 'Never' }] : EXPIRY} aria-label="Stops working after" />
        </div>
        <Button type="submit" className="self-start" disabled={!name.trim()}>
          Make a token
        </Button>
      </form>

      {made && (
        <section aria-labelledby="made-heading" className="mt-4 flex flex-col gap-4 rounded-lg bg-background p-5">
          <h2 id="made-heading" className="font-semibold">
            Your token for “{made.name}”
          </h2>
          <p className="text-sm text-muted-foreground">Copy it now: it’s shown only this once. Anyone who has it can use Lithium as you, within its level.</p>
          <div className="flex gap-3">
            <Input ref={field} readOnly value={made.secret} aria-label="Token" className="font-mono" onFocus={(e) => e.target.select()} />
            <Button variant="secondary" onClick={() => copy(made.secret)}>
              Copy
            </Button>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Add it to Claude Code</span>
            <pre className="overflow-x-auto rounded-md bg-surface-raised p-3 text-xs whitespace-pre-wrap">{setup}</pre>
            <Button variant="secondary" size="sm" className="self-start" onClick={() => copy(setup)}>
              Copy command
            </Button>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Or in another app’s MCP settings</span>
            <pre className="overflow-x-auto rounded-md bg-surface-raised p-3 text-xs">{json}</pre>
            <Button variant="secondary" size="sm" className="self-start" onClick={() => copy(json)}>
              Copy settings
            </Button>
          </div>
        </section>
      )}
      </SettingsSection>

      <SettingsSection icon={Bot} title="Your tokens" scope="account" status={tokens.length ? `${tokens.length} ${tokens.length === 1 ? 'token' : 'tokens'}` : 'None yet'} defaultOpen>
        {tokens.length === 0 ? (
          <p className="text-sm text-muted-foreground">None yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {tokens.map((token) => (
              <li key={token.id} className="flex items-center gap-4 rounded-lg bg-background px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{token.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {LEVELS.find((l) => l.value === token.scope)?.label} · last used {timeAgo(token.last_used_at)}
                    {token.expires_at ? ` · stops ${new Date(token.expires_at).toLocaleDateString()}` : ' · never stops'}
                  </p>
                </div>
                <Button variant="ghost" onClick={() => void revoke(token)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>
      </CardGrid>

      <p className="mt-8 text-sm text-muted-foreground">
        Every tool, the API and what each level allows:{' '}
        <a href={`https://lithium.stream/docs/mcp/#server=${encodeURIComponent(serverUrl(key))}`} target="_blank" rel="noopener" className="text-primary underline underline-offset-2">
          the documentation
        </a>
        .
      </p>
    </SettingsLayout>
  )
}
