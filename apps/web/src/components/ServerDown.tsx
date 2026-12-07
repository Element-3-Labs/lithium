import { Unplug } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { messages } from '@/lib/reachability'
import { api, servers } from '@/lib/servers'

/** "Living room isn’t answering": the one wording for a server that doesn't answer. */
export const downText = (name: string | undefined) => `${name || 'This server'} isn’t answering`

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
  if (!keys.length) return null
  const name = (key: string) => list.find((s) => s.key === key)?.name || 'A server'
  const names = new Intl.ListFormat(undefined, { type: 'conjunction' }).format(keys.map(name))
  const notes = keys.filter((key) => said[key])
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-3 rounded-xl border border-warning/60 bg-warning/10 px-5 py-4 text-sm" role="status">
      <Unplug className="mt-0.5 size-5 flex-none text-warning" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-medium">{keys.length === 1 ? `${names} isn’t answering` : `${names} aren’t answering`}</p>
        {notes.map((key) => (
          <p key={key}>
            {keys.length > 1 && `${name(key)}: `}
            {said[key]}
          </p>
        ))}
        <p className="text-muted-foreground">{keys.length === 1 ? 'Its titles are dimmed until it’s back.' : 'Their titles are dimmed until they’re back.'}</p>
      </div>
      <TryAgain keys={keys} />
    </div>
  )
}

/** A page's whole content when its server doesn't answer: `what` "shows again as soon as it’s back". */
export function ServerDownState({ server, what }: { server: string; what: string }) {
  const name = servers.use().find((s) => s.key === server)?.name
  const message = messages.use()[server]
  return (
    <div className="flex flex-col items-start gap-4 rounded-xl bg-surface p-10">
      <Unplug className="size-8 text-muted-foreground" aria-hidden />
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{downText(name)}</h1>
        {message && <OwnerMessage>{message}</OwnerMessage>}
        <p className="text-muted-foreground">{what} shows again as soon as it’s back.</p>
      </div>
      <TryAgain keys={[server]} arrival />
    </div>
  )
}
