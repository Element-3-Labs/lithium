import { MonitorSmartphone, Server, Wifi } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { AllowLocalNetwork } from '@/components/LocalNetworkExplanation'
import { addServers } from '@/lib/link'
import { askAgain, ensureLocalNetwork, localNetwork } from '@/lib/localNetwork'
import { askFor, type Found, nearby, newCode, offerOf } from '@/lib/nearby'
import { useAllServers } from '@/lib/servers'

/**
 * Desktop and Android apps: Lithium apps and servers found on the home network. An app's servers
 * are requested (confirmed on that app with a matching code); a server is added like a typed one.
 */
/**
 * `className`: the section's frame, a top rule by default (set apart from a form above it).
 * `askWhen` (Android 17): `open` asks for the local network as the list shows; `button` waits for
 * "Find servers on this network" (the first-launch welcome screen asks nothing by itself).
 */
export default function NearbyList({ onServer, onAdded, className = 'border-t pt-6', askWhen = 'open' }: { onServer: (found: Found) => void; onAdded?: () => void; className?: string; askWhen?: 'open' | 'button' }) {
  const known = useAllServers()
  const access = localNetwork.use()
  const allowed = access === 'granted'
  const [apps, setApps] = useState<(Found & { offer: string[] })[]>([])
  const [servers, setServers] = useState<Found[]>([])
  const [asking, setAsking] = useState<{ app: string; code: string } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (nearby && askWhen === 'open') void ensureLocalNetwork()
  }, [askWhen])

  useEffect(() => {
    if (!nearby || !allowed) return
    let live = true
    async function look() {
      const state = await nearby!.state().catch(() => null)
      if (!live || !state) return
      setServers(state.servers)
      const withOffers = await Promise.all(state.apps.map(async (app) => ({ ...app, offer: await offerOf(app) })))
      if (live) setApps(withOffers.filter((app) => app.offer.length > 0))
    }
    void look()
    const timer = setInterval(() => void look(), 3000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [allowed])

  if (nearby && !allowed && access !== null) {
    if (askWhen === 'button' && access === 'prompt')
      return (
        <section className={className}>
          <Button variant="secondary" className="w-full" onClick={() => void askAgain(true)}>
            <Wifi aria-hidden />
            Find servers on this network
          </Button>
        </section>
      )
    return (
      <section className={`flex flex-col items-start gap-3 ${className}`} aria-labelledby="nearby-title">
        <div>
          <h2 id="nearby-title" className="font-semibold">
            Nearby
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Lithium may not look for servers on this network. Typing an address still works.</p>
        </div>
        <AllowLocalNetwork />
      </section>
    )
  }
  if (!nearby || (apps.length === 0 && servers.length === 0)) return null
  const newServers = servers.filter((s) => !known.some((k) => k.key && k.key === s.key))

  async function ask(app: Found) {
    const code = newCode()
    setAsking({ app: app.name, code })
    setError('')
    try {
      await addServers(await askFor(app, code))
      onAdded?.()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setAsking(null)
    }
  }

  return (
    <section className={`flex flex-col gap-4 ${className}`} aria-labelledby="nearby-title">
      <div>
        <h2 id="nearby-title" className="font-semibold">
          Nearby
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">Found on this network.</p>
      </div>
      <ul className="flex flex-col gap-2">
        {apps.map((app) => (
          <li key={app.url} className="flex items-center gap-4 rounded-lg bg-surface-raised px-4 py-3">
            <MonitorSmartphone className="size-5 flex-none text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{app.name}</span>
              <span className="block truncate text-sm text-muted-foreground">{app.offer.join(', ')}</span>
            </span>
            <Button size="sm" variant="secondary" disabled={!!asking} onClick={() => void ask(app)}>
              Get these servers
            </Button>
          </li>
        ))}
        {newServers.map((server) => (
          <li key={server.url} className="flex items-center gap-4 rounded-lg bg-surface-raised px-4 py-3">
            <Server className="size-5 flex-none text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{server.name}</span>
              <span className="block truncate text-sm text-muted-foreground">{server.url.replace(/^https?:\/\//, '')}</span>
            </span>
            <Button size="sm" variant="secondary" onClick={() => onServer(server)}>
              Add
            </Button>
          </li>
        ))}
      </ul>
      {asking && (
        <p className="rounded-lg bg-surface-raised p-4 text-sm" role="status">
          On {asking.app}, accept the request if it shows <span className="font-mono text-base font-semibold tracking-widest">{asking.code}</span>.
        </p>
      )}
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
