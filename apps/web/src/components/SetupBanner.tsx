import { nextStep, setupSteps, unwrap } from '@lithium/core'
import { Check, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
import { api, isAdminOf, patchServer, useAllServers } from '@/lib/servers'
import { cn } from '@/lib/utils'

const ACTIONS = {
  owner: { label: 'Create account', to: '/setup' },
  library: { label: 'Add a library', to: '/libraries?add=1' },
  tmdb: { label: 'Add TMDB key', to: '/settings/metadata' },
  household: { label: 'Invite someone', to: '/users?invite=1' },
} as const

/** The setup checklist of server `server` (its owner's). */
export default function SetupBanner({ server }: { server: string }) {
  const entry = useAllServers().find((s) => s.key === server)
  const user = entry?.user ?? null
  const isAdmin = isAdminOf(entry)
  const { libraries: all, loaded } = useLibraries()
  const libraries = all.filter((l) => l.server === server)
  const dismissed = user?.setup_dismissed ?? false
  const [tmdbKeySet, setTmdbKeySet] = useState(true)
  const [accounts, setAccounts] = useState(2)
  const [invites, setInvites] = useState(0)

  useEffect(() => {
    if (!isAdmin || dismissed) return
    const client = api(server)
    void Promise.all([unwrap(client.GET('/api/v1/settings/metadata')), unwrap(client.GET('/api/v1/users')), unwrap(client.GET('/api/v1/invites'))]).then(([settings, users, pending]) => {
      setTmdbKeySet(settings.tmdb_api_key_set)
      setAccounts(users.length)
      setInvites(pending.length)
    })
    // Once per server.
  }, [server])

  const steps = setupSteps({ libraries: libraries.length, tmdbKeySet, accounts, invites })
  const next = nextStep(steps)
  const action = ACTIONS[next?.id ?? 'owner']
  const to = action.to === '/setup' ? `/setup?server=${encodeURIComponent(server)}` : serverPath(server, action.to)
  const done = steps.filter((s) => s.done).length

  /** Hides the checklist at once, then saves it on that server. */
  async function dismiss() {
    if (!user) return
    patchServer(server, { user: { ...user, setup_dismissed: true } })
    patchServer(server, { user: await unwrap(api(server).PATCH('/api/v1/me', { body: { setup_dismissed: true } })) })
  }

  if (!(isAdmin && loaded && next && !dismissed)) return null
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-primary/50 bg-surface px-6 py-5 lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-8" aria-label="Setup">
      <p className="min-w-40 font-semibold">
        Setup · {done} of {steps.length}
      </p>
      <ol className="grid flex-1 gap-2 text-sm sm:grid-cols-2 sm:gap-x-8">
        {steps.map((step) => (
          <li key={step.id} className={cn('flex items-center gap-2', step.done ? 'text-muted-foreground' : step === next ? 'font-medium' : '')}>
            <span className={cn('grid size-5 shrink-0 place-items-center rounded-full border', step.done ? 'border-transparent bg-primary text-primary-foreground' : 'border-muted-foreground')}>
              {step.done && <Check className="size-3.5" />}
            </span>
            {step.label}
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-2">
        <Button asChild>
          <Link to={to}>{action.label}</Link>
        </Button>
        <Button variant="ghost" size="icon" aria-label="Hide setup checklist" onClick={() => void dismiss()}>
          <X />
        </Button>
      </div>
    </section>
  )
}
