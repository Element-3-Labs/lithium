import type { ReactNode } from 'react'
import { useLocation } from 'react-router'
import AdvancedToggle from '@/components/AdvancedToggle'
import { Link } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { useAllServers } from '@/lib/servers'
import { cn } from '@/lib/utils'

const SECTIONS = [
  { path: '', label: 'Overview' },
  { path: '/libraries', label: 'Libraries' },
  { path: '/matches', label: 'Matches' },
  { path: '/wanted', label: 'Wanted' },
  { path: '/calendar', label: 'Calendar' },
  { path: '/downloads', label: 'Downloads' },
  { path: '/users', label: 'Users' },
  { path: '/settings/server', label: 'Server' },
  { path: '/settings/metadata', label: 'Posters and info' },
  { path: '/settings/indexers', label: 'Indexers' },
  { path: '/settings/quality', label: 'Quality' },
  { path: '/settings/downloads', label: 'Download settings' },
  { path: '/settings/subtitles', label: 'Subtitles' },
]

/** Frame of one administered server (`/server/<key>/…`): its name, then its sections. */
export default function ServerLayout({ children }: { children: ReactNode }) {
  const key = useServerKey()
  const name = useAllServers().find((s) => s.key === key)?.name
  const { pathname } = useLocation()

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
                  'rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-surface-raised hover:text-foreground',
                  here && 'bg-surface-raised font-medium text-foreground',
                )}
                aria-current={here ? 'page' : undefined}
              >
                {s.label}
              </Link>
            )
          })}
        </nav>
      </header>
      {children}
    </div>
  )
}
