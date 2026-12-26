import { Unplug } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { AllowLocalNetwork } from '@/components/LocalNetworkExplanation'
import { Button } from '@/components/ui/button'
import { blockedFor, localNetwork, type LocalNetworkState } from '@/lib/localNetwork'
import { messages } from '@/lib/reachability'
import { api, servers } from '@/lib/servers'

/** Whether server `key` is at home while Android 17 hasn't let Lithium use the local network. */
const isBlocked = (key: string | undefined, state: LocalNetworkState | null = localNetwork.get()) => {
  const url = key ? servers.get().find((s) => s.key === key)?.url : undefined
  return url !== undefined && blockedFor(url, state)
}

/**
 * "Living room isn’t answering": the one wording for a server that doesn't answer; with its `key`,
 * a server at home that Lithium may not reach (Android 17's local network permission) says so.
 */
export const downText = (name: string | undefined, key?: string) =>
  isBlocked(key) ? `Lithium isn’t allowed to reach ${name || 'this server'} on this network` : `${name || 'This server'} isn’t answering`

/** The owner's message for when the server is down, in a box that sets it apart from the app's own words. */
export function OwnerMessage({ children }: { children: ReactNode }) {
  return <p className="w-fit max-w-prose rounded-lg border border-warning/60 bg-warning/10 px-3 py-2 text-sm text-foreground">{children}</p>
}

/** Asks the servers again; the API client records whether they answered, and what failed reloads. */
const recheck = (keys: string[]) => Promise.all(keys.map((key) => api(key).GET('/api/v1/health').catch(() => null)))

/** "Try again", which says it's checking while it does. */
function TryAgain({ keys, arrival }: { keys: string[]; arrival?: boolean }) {
  const [checking, setChecking] = useState(false)
  const run = () => {
    setChecking(true)
    void recheck(keys).finally(() => setChecking(false))
  }
  return (
    <Button variant="secondary" size="sm" onClick={run} disabled={checking} data-arrival={arrival || undefined}>
      {checking ? 'Checking…' : 'Try again'}
    </Button>
  )
}

/** Home's line while servers don't answer: who, their owners' messages, and Try again. */
export function ServerDownNotice({ keys }: { keys: string[] }) {
  const list = servers.use()
  const said = messages.use()
  const access = localNetwork.use()
  if (!keys.length) return null
  const blocked = keys.filter((key) => isBlocked(key, access))
  // A name that resolves to a home address can't be told apart: any server down offers it while it's missing.
  const missing = access !== null && access !== 'granted'
  const name = (key: string) => list.find((s) => s.key === key)?.name || 'A server'
  const names = new Intl.ListFormat(undefined, { type: 'conjunction' }).format(keys.map(name))
  const notes = keys.filter((key) => said[key])
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-3 rounded-xl border border-warning/60 bg-warning/10 px-5 py-4 text-sm" role="status">
      <Unplug className="mt-0.5 size-5 flex-none text-warning" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-medium">{blocked.length === keys.length ? `Lithium isn’t allowed to reach ${names} on this network` : keys.length === 1 ? `${names} isn’t answering` : `${names} aren’t answering`}</p>
        {notes.map((key) => (
          <p key={key}>
            {keys.length > 1 && `${name(key)}: `}
            {said[key]}
          </p>
        ))}
        <p className="text-muted-foreground">{blocked.length === keys.length ? 'Android asks before an app reaches devices at home: allow Lithium to use the local network.' : keys.length === 1 ? 'Its titles are dimmed until it’s back.' : 'Their titles are dimmed until they’re back.'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {missing && <AllowLocalNetwork />}
        <TryAgain keys={keys} />
      </div>
    </div>
  )
}

/** A page's whole content when its server doesn't answer: `what` "shows again as soon as it’s back". */
export function ServerDownState({ server, what }: { server: string; what: string }) {
  const name = servers.use().find((s) => s.key === server)?.name
  const message = messages.use()[server]
  const access = localNetwork.use()
  const blocked = isBlocked(server, access)
  const missing = access !== null && access !== 'granted'
  return (
    <div className="flex flex-col items-start gap-4 rounded-xl bg-surface p-10">
      <Unplug className="size-8 text-muted-foreground" aria-hidden />
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{downText(name, server)}</h1>
        {message && !blocked && <OwnerMessage>{message}</OwnerMessage>}
        <p className="text-muted-foreground">{blocked ? 'Android asks before an app reaches devices at home: allow Lithium to use the local network.' : `${what} shows again as soon as it’s back.`}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {missing && <AllowLocalNetwork arrival={blocked} />}
        <TryAgain keys={[server]} arrival={!blocked} />
      </div>
    </div>
  )
}
