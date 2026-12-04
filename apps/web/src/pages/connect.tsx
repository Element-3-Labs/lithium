import { type FormEvent, useState } from 'react'
import NearbyList from '@/components/NearbyList'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { isDesktop, shareServer } from '@/lib/desktop'
import { useTitle } from '@/lib/head'
import { useNav } from '@/lib/nav'
import { normalizeAddress } from '@lithium/core'
import { mode } from '@/lib/connection'
import { addServers, type LinkedServer } from '@/lib/link'
import { household, setUpFrom } from '@/lib/household'
import { session } from '@/lib/session'
import { checkServer, probeServer, putServer, useAllServers } from '@/lib/servers'

export const layout = 'bare'

/** Adds a server to this device: the first one in an app, any other one later. */
export default function Connect() {
  useTitle('Add a server · Lithium')
  const navigate = useNav()
  const known = useAllServers()
  // Prefilled when another page sends a server found on the network.
  const [address, setAddress] = useState(() => new URLSearchParams(location.search).get('address') ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'connect' | 'local' | 'link' | null>(null)
  const [linkAddress, setLinkAddress] = useState(mode === 'served' ? location.host : '')
  const [code, setCode] = useState('')
  const [linkError, setLinkError] = useState('')
  /** First launch: what the person wants. Adding a server later goes straight to its address. */
  const [choice, setChoice] = useState<Choice | null>(() => (known.length || new URLSearchParams(location.search).has('address') ? 'server' : null))

  /** A household's master found: offered first (this device then gets the whole household). */
  const [master, setMaster] = useState<{ url: string; key: string; name: string; needsSetup: boolean; household: string | null } | null>(null)

  /** Remembers the server, then its setup (no owner yet) or its sign-in. */
  async function add(server: { url: string; key: string; name: string; needsSetup: boolean; household: string | null }, offer = true, localOnly = false) {
    if (offer && server.household && !household.get()) return setMaster(server)
    if (choice === 'household') return setError(`No household lives on ${server.name || 'that server'}. Type the address of the server that keeps it.`)
    const existing = known.find((s) => s.key === server.key)
    putServer({ key: server.key, url: existing?.url === '' ? '' : server.url, name: server.name, token: existing?.token ?? null, user: existing?.user ?? null })
    if (existing?.user) return navigate('/', { replace: true })
    const query = `?server=${encodeURIComponent(server.key)}`
    // A server without its owner yet: setup opens (not sign-in) until the account is made.
    if (server.needsSetup) session.needsSetup.set(true)
    await navigate(server.needsSetup ? `/setup${query}${localOnly ? '&local=1' : ''}` : `/login${query}`, { replace: true })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy('connect')
    setError('')
    try {
      await add(await checkServer(address))
    } catch (e) {
      setError(`${(e as Error).message} Check the address, and that this device can reach it.`)
    } finally {
      setBusy(null)
    }
  }

  /** Adds every server another device left under a code, already signed in, named after this device. */
  async function claim(event: FormEvent) {
    event.preventDefault()
    setBusy('link')
    setLinkError('')
    try {
      const base = normalizeAddress(linkAddress)
      if (!base) throw new Error('Type the address shown on the other device.')
      let response: Response
      try {
        response = await fetch(`${base}/api/v1/links/claim`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code }),
          signal: AbortSignal.timeout(8000),
        })
      } catch {
        throw new Error('No Lithium server answers at that address.')
      }
      if (response.status === 404) throw new Error('That code doesn’t work. Codes work once, for 10 minutes.')
      if (response.status === 429) throw new Error('Too many wrong codes. Wait a few minutes and try again.')
      if (!response.ok) throw new Error(`Something went wrong (${response.status}).`)
      const { servers } = (await response.json()) as { servers: LinkedServer[] }
      await addServers(servers)
      await navigate('/', { replace: true })
    } catch (e) {
      setLinkError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function local() {
    setBusy('local')
    setError('')
    try {
      const url = await shareServer(false)
      await add({ url, ...(await probeServer(url)) }, true, true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (master) return <FromMaster server={master} onSkip={() => void add(master, false)} onDone={() => location.assign('/')} />
  if (!choice) return <Welcome busy={busy === 'local'} error={error} onChoose={(c) => (c === 'local' ? void local() : setChoice(c))} />
  const back = !known.length && (
    <Button type="button" variant="ghost" className="self-start" onClick={() => setChoice(null)}>
      Back
    </Button>
  )

  return (
    <div className="flex w-full max-w-md flex-col gap-8 rounded-xl bg-surface p-8 sm:p-10">
      {choice !== 'device' && (
      <form className="flex flex-col gap-6" onSubmit={submit}>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{choice === 'household' ? 'Join your household' : known.length ? 'Add a server' : 'Where is your Lithium?'}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {choice === 'household'
              ? 'Pick the server that keeps your household below, or type its address. The owner or an admin signs in once, and everyone’s profiles come along.'
              : 'Pick it below, or type its address: it’s shown in the server’s web page, under Server → Server settings.'}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="server-address">Server address</Label>
          <Input
            id="server-address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="192.168.1.20 or media.example.com"
            inputMode="url"
            autoComplete="url"
            autoFocus
            required
            className="h-11"
          />
        </div>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" disabled={!!busy}>
          {busy === 'connect' ? 'Connecting…' : 'Connect'}
        </Button>
        {known.some((s) => s.user) && (
          <Button type="button" variant="ghost" onClick={() => history.back()}>
            Cancel
          </Button>
        )}
        {back}
      </form>
      )}
      {choice !== 'device' && <NearbyList
        onServer={(found) => void probeServer(found.url).then((server) => add({ url: found.url, ...server }), (e: Error) => setError(e.message))}
        onAdded={() => void navigate('/', { replace: true })}
      />}
      {choice === 'device' && (
      <form className="flex flex-col gap-4" onSubmit={claim}>
        <div>
          <h2 className="font-semibold">From another device</h2>
          <p className="mt-1 text-sm text-muted-foreground">On a device that already has your servers, open Settings → Servers → Link a device, then type what it shows.</p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="link-address">Address shown on the other device</Label>
          <Input id="link-address" value={linkAddress} onChange={(e) => setLinkAddress(e.target.value)} inputMode="url" required className="h-11" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="link-code">Code</Label>
          <Input
            id="link-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123 456"
            required
            className="h-11 font-mono tracking-widest"
          />
        </div>
        {linkError && (
          <p className="text-sm text-danger" role="alert">
            {linkError}
          </p>
        )}
        <Button type="submit" variant="secondary" size="lg" disabled={!!busy}>
          {busy === 'link' ? 'Adding servers…' : 'Add my servers'}
        </Button>
        {back}
      </form>
      )}
    </div>
  )
}

/** Sets this Lithium up from a household's master: an owner or admin signs in, and everyone comes along. */
function FromMaster({ server, onSkip, onDone }: { server: { url: string; name: string }; onSkip: () => void; onDone: () => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await setUpFrom(server.url, username, password)
      onDone()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <form className="flex w-full max-w-md flex-col gap-5" onSubmit={submit}>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">A household lives on {server.name || 'this server'}</h1>
        <p className="mt-2 text-muted-foreground">Set this Lithium up from it: its people, their profiles and its servers come along. The owner or an admin signs in once.</p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="master-username">Username</Label>
        <Input id="master-username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required className="h-11" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="master-password">Password</Label>
        <Input id="master-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className="h-11" />
      </div>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? 'Setting up…' : 'Set up from the household'}
      </Button>
      <Button type="button" variant="ghost" onClick={onSkip}>
        Just add this server
      </Button>
    </form>
  )
}

type Choice = 'local' | 'server' | 'household' | 'device'

/** The first screen: what this Lithium is for, in plain words. */
function Welcome({ busy, error, onChoose }: { busy: boolean; error: string; onChoose: (choice: Choice) => void }) {
  const options: { id: Choice; title: string; text: string }[] = [
    ...(isDesktop ? [{ id: 'local' as const, title: 'My files on this computer', text: 'Pick the folders with your movies, shows and music. Nothing else to set up.' }] : []),
    { id: 'server', title: 'A Lithium at home or elsewhere', text: 'Found on your network, or by its address.' },
    { id: 'household', title: 'Join my household', text: 'Your family already uses Lithium: get everyone’s profiles here.' },
    { id: 'device', title: 'From another device', text: 'Another device of yours shows a code: its servers come here, signed in.' },
  ]
  return (
    <div className="flex w-full max-w-lg flex-col gap-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Welcome to Lithium</h1>
        <p className="mt-2 text-muted-foreground">Where is your media?</p>
      </div>
      <ul className="flex flex-col gap-3">
        {options.map((option) => (
          <li key={option.id}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onChoose(option.id)}
              className="flex w-full flex-col gap-1 rounded-xl bg-surface px-6 py-5 text-left transition-colors hover:bg-surface-raised focus-visible:bg-surface-raised disabled:opacity-60"
            >
              <span className="font-semibold">{busy && option.id === 'local' ? 'Getting ready…' : option.title}</span>
              <span className="text-sm text-muted-foreground">{option.text}</span>
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
