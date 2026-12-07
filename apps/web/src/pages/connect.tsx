import { ChevronRight, House, Laptop, type LucideIcon, MonitorSmartphone, Server } from 'lucide-react'
import { type FormEvent, type ReactNode, useEffect, useState } from 'react'
import NearbyList from '@/components/NearbyList'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { isDesktop, shareServer } from '@/lib/desktop'
import { useTitle } from '@/lib/head'
import { useNav, reloadHome } from '@/lib/nav'
import { normalizeAddress } from '@lithium/core'
import { mode } from '@/lib/connection'
import { addServers, type LinkedServer } from '@/lib/link'
import { connectHome, household } from '@/lib/household'
import { session } from '@/lib/session'
import { checkServer, findOnThisComputer, probeServer, putServer, useAllServers } from '@/lib/servers'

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

  /** Desktop, first launch: a server already running here (the Lithium Server app's). */
  const [here, setHere] = useState<Awaited<ReturnType<typeof findOnThisComputer>>>(null)
  useEffect(() => {
    if (isDesktop && !choice) void findOnThisComputer().then(setHere)
  }, [choice])

  /** The home server to sign in to: at first launch, or a household's master added later. */
  const [master, setMaster] = useState<{ url: string; key: string; name: string; needsSetup: boolean; household: string | null } | null>(null)

  /** Remembers the server, then its setup (no owner yet) or its sign-in. `home`: chosen as the home server. */
  async function add(server: { url: string; key: string; name: string; needsSetup: boolean; household: string | null }, offer = true, localOnly = false, home = choice === 'home') {
    // A home server signs in its owner or an admin, who brings its household (made there if needed).
    if (offer && !server.needsSetup && !household.get() && (home || server.household)) return setMaster(server)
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

  if (master) return <HomeSignIn server={master} onSkip={choice === 'home' ? undefined : () => void add(master, false)} onDone={() => reloadHome()} />
  if (!choice)
    return (
      <Welcome
        busy={busy === 'local'}
        error={error}
        here={here != null}
        onChoose={(c) => {
          if (c === 'here' && here) {
            setChoice('home')
            void add(here, true, false, true)
          } else if (c === 'local') void local()
          else setChoice(c)
        }}
      >
        <NearbyList
          className=""
          // A server found at first launch is the home server, as under "Connect to my home server".
          onServer={(found) =>
            void probeServer(found.url).then(
              (server) => {
                setChoice('home')
                return add({ url: found.url, ...server }, true, false, true)
              },
              (e: Error) => setError(e.message),
            )
          }
          onAdded={() => void navigate('/', { replace: true })}
        />
      </Welcome>
    )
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
          <h1 className="text-2xl font-semibold tracking-tight">{choice === 'home' ? 'Where is your home server?' : 'Add a server'}</h1>
          <p className="mt-2 text-sm text-muted-foreground">Pick it below, or type its address: it’s shown in the server’s web page, under Server → Server settings.</p>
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
      {/* Also under "Add a server": a device that already knows one can still take a link code. */}
      {(choice === 'device' || choice === 'server') && (
      <form className={cn('flex flex-col gap-4', choice === 'server' && 'border-t pt-6')} onSubmit={claim}>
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
        {choice === 'device' && back}
      </form>
      )}
    </div>
  )
}

/** Signs in to a home server: its owner or an admin, once; the household's people then pick their profile here. */
function HomeSignIn({ server, onSkip, onDone }: { server: { url: string; key: string; name: string; household: string | null }; onSkip?: () => void; onDone: () => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await connectHome(server, username, password)
      onDone()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <form className="flex w-full max-w-md flex-col gap-5" onSubmit={submit}>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Sign in to {server.name || 'your home server'}</h1>
        <p className="mt-2 text-muted-foreground">The owner or an admin signs in once. Then everyone in the household picks their profile on this device, without a password.</p>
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
        {busy ? 'Signing in…' : 'Sign in'}
      </Button>
      {onSkip && (
        <Button type="button" variant="ghost" onClick={onSkip}>
          Just add this server
        </Button>
      )}
    </form>
  )
}

/** First launch: a home server, or this computer's own (desktop), or another device's servers. `server`: one added later. */
type Choice = 'home' | 'local' | 'device' | 'server' | 'here'

/** The first screen: what this Lithium is for, in plain words. `children`: what was found on the network. */
function Welcome({ busy, error, here, onChoose, children }: { busy: boolean; error: string; here: boolean; onChoose: (choice: Choice) => void; children: ReactNode }) {
  const options: { id: Choice; icon: LucideIcon; title: string; text: string }[] = [
    ...(here ? [{ id: 'here' as const, icon: Server, title: 'Lithium Server on this computer', text: 'It runs here already: connect to it.' }] : []),
    { id: 'home', icon: House, title: 'Connect to my home server', text: 'Your Lithium server, at home or elsewhere: everyone in the household gets their profile here.' },
    ...(isDesktop ? [{ id: 'local' as const, icon: Laptop, title: 'Start on this computer', text: 'No server yet: Lithium runs here. Tell it your name and pick the folders with your media.' }] : []),
    { id: 'device', icon: MonitorSmartphone, title: 'From another device', text: 'Another device of yours shows a code: its servers come here, signed in.' },
  ]
  return (
    <div className="flex w-full max-w-lg flex-col gap-8">
      <div className="text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-balance">Welcome to Lithium</h1>
        <p className="mt-2 text-muted-foreground">Where is your media?</p>
      </div>
      {children}
      <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-xl bg-surface">
        {options.map((option, i) => (
          <li key={option.id}>
            <button
              type="button"
              disabled={busy}
              data-arrival={i === 0 || undefined}
              onClick={() => onChoose(option.id)}
              className="group flex w-full items-center gap-4 px-5 py-4 text-left transition-colors outline-none hover:bg-surface-raised focus-visible:bg-surface-raised focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60"
            >
              <span className="grid size-11 flex-none place-items-center rounded-lg bg-surface-raised text-muted-foreground transition-colors group-hover:text-foreground group-focus-visible:text-primary">
                <option.icon className="size-5" aria-hidden />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="font-semibold">{busy && option.id === 'local' ? 'Getting ready…' : option.title}</span>
                <span className="text-sm text-muted-foreground">{option.text}</span>
              </span>
              <ChevronRight className="size-5 flex-none text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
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
