import { nextStep, setupSteps, unwrap } from '@lithium/core'
import { Check, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { isDesktop, localOnly, shareServer } from '@/lib/desktop'
import { household } from '@/lib/household'
import { equalizers } from '@/lib/equalizer'
import { useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
import { api, isAdminOf, patchServer, useAllServers } from '@/lib/servers'
import { cn } from '@/lib/utils'

/** Where each step is done: on this server (`server: true`), or in personal settings. */
const ACTIONS = {
  owner: { to: '/setup', server: false },
  library: { to: '/libraries?add=1', server: true },
  tmdb: { to: '/settings/metadata', server: true },
  household: { to: '/settings/household', server: false },
  servers: { to: '/settings/household', server: false },
  devices: { to: '/settings/servers', server: false },
  outside: { to: '/settings/server', server: true },
  downloads: { to: '/settings/server', server: true },
  plex: { to: '/settings/connections', server: true },
  equalizer: { to: '/settings/playback?equalizer', server: false },
} as const

/** The setup checklist of server `server` (its owner's). */
export default function SetupBanner({ server }: { server: string }) {
  const entry = useAllServers().find((s) => s.key === server)
  const user = entry?.user ?? null
  const isAdmin = isAdminOf(entry)
  const { libraries: all, loaded } = useLibraries()
  const libraries = all.filter((l) => l.server === server)
  const dismissed = user?.setup_dismissed ?? false
  const local = household.use()
  // Done until it's loaded, like the steps below.
  const eq = equalizers.use()[server]
  // Done until known, so nothing flashes as missing while it loads.
  const [state, setState] = useState({ tmdbKeySet: true, devices: 2, outside: true, downloads: true, plex: true })

  useEffect(() => {
    if (!isAdmin || dismissed) return
    const client = api(server)
    void Promise.all([
      unwrap(client.GET('/api/v1/settings/metadata')),
      unwrap(client.GET('/api/v1/me/devices')),
      unwrap(client.GET('/api/v1/remote')),
      unwrap(client.GET('/api/v1/settings/server')),
      unwrap(client.GET('/api/v1/integrations')),
    ]).then(
      ([metadata, devices, remote, settings, integrations]) =>
        setState({
          tmdbKeySet: metadata.tmdb_api_key_set,
          devices: devices.length,
          outside: remote.enabled || !!settings.public_name,
          downloads: settings.downloads,
          plex: integrations.some((i) => i.kind === 'plex'),
        }),
      () => {},
    )
    // Once per server.
  }, [server])

  // This computer only: no household or other servers until it's shared.
  const alone = isDesktop && localOnly()
  const steps = setupSteps({ ...state, libraries: libraries.length, household: !!local, householdServers: local?.shared.servers.length ?? 0, equalizer: eq ? eq.enabled && !!eq.genre_presets : true }).filter(
    (step) => !(alone && (step.id === 'household' || step.id === 'servers')),
  )
  const next = nextStep(steps)
  // A desktop that keeps Lithium to itself: its devices step shares it at once.
  const share = isDesktop && localOnly()
  /** Where step `id` is done. */
  const linkTo = (id: keyof typeof ACTIONS) => {
    const { to, server: here } = ACTIONS[id]
    return to === '/setup' ? `/setup?server=${encodeURIComponent(server)}` : here ? serverPath(server, to) : to
  }
  const done = steps.filter((s) => s.done).length

  /** Hides the checklist at once, then saves it on that server. */
  async function dismiss() {
    if (!user) return
    patchServer(server, { user: { ...user, setup_dismissed: true } })
    patchServer(server, { user: await unwrap(api(server).PATCH('/api/v1/me', { body: { setup_dismissed: true } })) })
  }

  if (!(isAdmin && loaded && next && !dismissed)) return null
  const step = 'underline-offset-4 hover:text-foreground hover:underline focus-visible:underline'
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-primary/50 bg-surface px-6 py-5" aria-label="Setup">
      <div className="flex items-center justify-between gap-4">
        <p className="font-semibold">
          Setup · {done} of {steps.length}
        </p>
        <Button variant="ghost" size="icon" className="-my-2 -mr-3" aria-label="Hide setup checklist" onClick={() => void dismiss()}>
          <X />
        </Button>
      </div>
      <ol className="grid gap-2 text-sm sm:grid-cols-2 sm:gap-x-8">
        {steps.map((s) => (
          <li key={s.id} className={cn('flex items-center gap-2', s.done ? 'text-muted-foreground' : s === next ? 'font-medium' : '')}>
            <span className={cn('grid size-5 shrink-0 place-items-center rounded-full border', s.done ? 'border-transparent bg-primary text-primary-foreground' : 'border-muted-foreground')}>
              {s.done && <Check className="size-3.5" />}
            </span>
            {s.id === 'owner' ? (
              s.label
            ) : s.id === 'devices' && share && !s.done ? (
              <button
                type="button"
                className={cn(step, 'cursor-pointer text-left outline-none')}
                onClick={() =>
                  void shareServer(true).then(
                    () => toast.success('Your other devices can now find Lithium on this network.'),
                    (e: Error) => toast.error(e.message),
                  )
                }
              >
                {s.label}
              </button>
            ) : (
              <Link to={linkTo(s.id)} className={step}>
                {s.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
