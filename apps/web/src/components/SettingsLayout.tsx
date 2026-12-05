import { isDesktop } from '@/lib/desktop'
import type { ReactNode } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import AdvancedToggle from '@/components/AdvancedToggle'
import { Link } from '@/lib/nav'
import { setActive, useServers } from '@/lib/servers'
import { useSession } from '@/lib/session'
import { cn } from '@/lib/utils'

const pill = 'rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground'

/**
 * Personal settings of one server (`?server=<key>`, default the first signed-in one): makes it the
 * active server before the page reads its session. Call it first in pages that also export
 * `keyByFullPath`, so choosing another server remounts and reloads them.
 */
export function usePersonalServer() {
  const [searchParams] = useSearchParams()
  const signedIn = useServers()
  const wanted = searchParams.get('server')
  const key = signedIn.find((s) => s.key === wanted)?.key ?? signedIn[0]?.key ?? null
  setActive(key)
  return key
}

/** Settings pages that apply to one server (the others are this device's or the person's). */
const perServerPage = (to: string) => !['/settings/servers', '/settings/household', '/settings/sidebar', '/settings/voice'].includes(to)

/** Personal settings frame with its section links, and a server picker on per-server pages. */
/** With `cards`, the children are cards of their own: the frame is only the title and its description. */
export default function SettingsLayout({ title, description, cards, children }: { title: string; description: string; cards?: boolean; children?: ReactNode }) {
  const { user } = useSession()
  const signedIn = useServers()
  const { pathname } = useLocation()
  const [searchParams] = useSearchParams()
  const perServer = perServerPage(pathname)
  const current = signedIn.find((s) => s.key === searchParams.get('server'))?.key ?? signedIn[0]?.key
  const query = perServer && signedIn.length > 1 && current ? `?server=${encodeURIComponent(current)}` : ''
  const sections = [
    { to: '/settings', label: 'Account' },
    { to: '/settings/devices', label: 'Devices' },
    ...(user?.kind === 'remote' ? [] : [{ to: '/settings/agents', label: 'Agents & API' }]),
    ...(user?.kind === 'remote' ? [] : [{ to: '/settings/connections', label: 'Shared with me' }]),
    { to: '/settings/servers', label: 'Servers' },
    { to: '/settings/household', label: 'Household' },
    { to: '/settings/sidebar', label: 'Sidebar' },
    ...(isDesktop ? [{ to: '/settings/voice', label: 'Voice' }] : []),
  ]

  return (
    <div className="flex flex-col gap-10">
      <header>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
          <AdvancedToggle />
        </div>
        <nav className="mt-6 flex flex-wrap gap-2" aria-label="Settings sections">
          {sections.map((s) => (
            <Link
              key={s.to}
              to={perServerPage(s.to) ? s.to + query : s.to}
              className={cn(pill, pathname === s.to && 'bg-surface-raised text-foreground font-medium')}
              aria-current={pathname === s.to ? 'page' : undefined}
            >
              {s.label}
            </Link>
          ))}
        </nav>
        {perServer && signedIn.length > 1 && (
          <nav className="mt-6 flex flex-wrap items-center gap-2" aria-label="Server">
            <span className="mr-2 text-sm text-muted-foreground">On server</span>
            {signedIn.map((s) => (
              <Link
                key={s.key}
                to={`${pathname}?server=${encodeURIComponent(s.key)}`}
                replace
                className={cn(pill, s.key === current && 'bg-surface-raised text-foreground font-medium')}
                aria-current={s.key === current ? 'true' : undefined}
              >
                {s.name || 'Unnamed server'}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <section data-arrival className={cn(cards ? 'max-w-5xl' : 'max-w-2xl rounded-xl bg-surface p-8 sm:p-10')}>
        <h2 className="text-xl font-semibold">{title}</h2>
        <p className="mt-2 mb-8 text-muted-foreground">{description}</p>
        {children}
      </section>
    </div>
  )
}
