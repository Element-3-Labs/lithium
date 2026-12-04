import { type ReactNode, useEffect, useState } from 'react'
import { unwrap } from '@lithium/core'
import { useLocation } from 'react-router'
import AdvancedToggle from '@/components/AdvancedToggle'
import { Link } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { useEvents } from '@/lib/events'
import { api, useAllServers } from '@/lib/servers'
import { cn } from '@/lib/utils'

export const SECTIONS = [
  { path: '', label: 'Overview' },
  { path: '/libraries', label: 'Libraries' },
  { path: '/matches', label: 'Matches' },
  { path: '/jobs', label: 'Jobs' },
  { path: '/requests', label: 'Requests' },
  { path: '/wanted', label: 'Wanted' },
  { path: '/downloads', label: 'Downloads' },
  { path: '/users', label: 'Users' },
  { path: '/settings/server', label: 'Server' },
  { path: '/settings/metadata', label: 'Posters and info' },
  { path: '/settings/models', label: 'AI models' },
  { path: '/settings/indexers', label: 'Indexers' },
  { path: '/settings/quality', label: 'Release rules' },
  { path: '/settings/downloads', label: 'Download settings' },
  { path: '/settings/subtitles', label: 'Subtitles' },
  { path: '/settings/shares', label: 'Network shares' },
  { path: '/settings/connections', label: 'Connections' },
]

/** Frame of one administered server (`/server/<key>/…`): its name, then its sections. */
export default function ServerLayout({ children }: { children: ReactNode }) {
  const key = useServerKey()
  const name = useAllServers().find((s) => s.key === key)?.name
  const { pathname } = useLocation()
  const pending = usePendingRequests(key)

  return (
    <div className="flex flex-col gap-10">
      <header>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-tight">{name || 'Server'}</h1>
          {pathname.startsWith(serverPath(key, '/settings/')) && <AdvancedToggle />}
        </div>
        <nav className="mt-6 flex flex-wrap gap-2" aria-label="Server sections">
          {SECTIONS.map((s) => {
            const section = serverPath(key, s.path)
            const here = pathname === section || (s.path !== '' && pathname.startsWith(`${section}/`))
            return (
              <Link
                key={s.path}
                to={section}
                className={cn(
                  'rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground',
                  here && 'bg-surface-raised font-medium text-foreground',
                )}
                aria-current={here ? 'page' : undefined}
              >
                {s.label}
                {s.path === '/requests' && pending > 0 && (
                  <span className="ml-2 rounded-full bg-primary px-1.5 py-0.5 text-xs font-semibold text-primary-foreground tabular-nums">
                    {pending}
                    <span className="sr-only"> waiting</span>
                  </span>
                )}
              </Link>
            )
          })}
        </nav>
      </header>
      {/* A server's page opens on its content, not its section links. */}
      <div data-arrival className="contents">{children}</div>
    </div>
  )
}

/** Requests waiting for an answer on the server, kept current by its events. */
function usePendingRequests(key: string) {
  const [count, setCount] = useState(0)
  const load = () =>
    void unwrap(api(key).GET('/api/v1/requests', { params: { query: { scope: 'all', status: 'pending' } } }))
      .then((list) => setCount(list.length))
      .catch(() => setCount(0))
  useEffect(load, [key])
  useEvents((event) => {
    if (event.server === key && event.type === 'request.changed') load()
  })
  return count
}
