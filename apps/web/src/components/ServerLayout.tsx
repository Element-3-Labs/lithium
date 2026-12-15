import { type ReactNode, useEffect, useState } from 'react'
import { unwrap } from '@lithium/core'
import { MonitorSmartphone } from 'lucide-react'
import { useLocation, useSearchParams } from 'react-router'
import AdvancedToggle from '@/components/AdvancedToggle'
import { Link } from '@/lib/nav'
import { usePhone } from '@/lib/phone'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { useEvents } from '@/lib/events'
import { api, useAllServers } from '@/lib/servers'
import { cn } from '@/lib/utils'

/** First level: what the server does. */
const MAIN = [
  { path: '', label: 'Overview' },
  { path: '/libraries', label: 'Libraries' },
  { path: '/jobs', label: 'Jobs' },
  { path: '/downloads', label: 'Downloads' },
  { path: '/wanted', label: 'Wanted' },
]

/** Under Settings, by what an admin is doing: how it's set up and looked after. */
const SETTING_GROUPS = [
  {
    label: 'Libraries',
    pages: [
      { path: '/settings/metadata', label: 'Posters and info' },
      { path: '/matches', label: 'Matches' },
      { path: '/ai-matches', label: 'AI matches' },
      { path: '/settings/optimized', label: 'Optimized versions' },
    ],
  },
  {
    label: 'Downloads',
    pages: [
      { path: '/settings/indexers', label: 'Indexers' },
      { path: '/settings/quality', label: 'Release rules' },
      { path: '/settings/downloads', label: 'Download settings' },
      { path: '/settings/subtitles', label: 'Subtitles' },
    ],
  },
  {
    label: 'People',
    pages: [
      { path: '/users', label: 'Users' },
      { path: '/requests', label: 'Requests' },
      { path: '/activity-log', label: 'Activity log' },
    ],
  },
  {
    label: 'Server',
    pages: [
      { path: '/settings/server', label: 'Name and access' },
      { path: '/settings/shares', label: 'Network shares' },
      { path: '/settings/connections', label: 'Connections' },
      { path: '/settings/linked', label: 'Linked servers' },
      { path: '/settings/notifications', label: 'Notifications' },
      { path: '/settings/backups', label: 'Backups' },
      { path: '/settings/models', label: 'AI models' },
      { path: '/logs', label: 'Logs' },
    ],
  },
]

/** Every settings page. */
export const SETTINGS = SETTING_GROUPS.flatMap((g) => g.pages)

/** Every section, for the quick finder. */
export const SECTIONS = [...MAIN, ...SETTINGS]

/** What a phone offers of a server: its status, the requests to answer and the downloads. */
const PHONE = [
  { path: '', label: 'Status' },
  { path: '/requests', label: 'Requests' },
  { path: '/downloads', label: 'Downloads' },
]

/** Whether a phone shows server page `rest` (the path after `/server/<key>`, with its query): the rest is for bigger screens. */
export function onPhone(rest: string): boolean {
  const [path = '', query = ''] = rest.split('?')
  if (path === '' || path === '/') return !new URLSearchParams(query).get('tab') || new URLSearchParams(query).get('tab') === 'status'
  return PHONE.some((p) => p.path !== '' && (path === p.path || path.startsWith(`${p.path}/`)))
}

/** The Overview's tabs, in `?tab=` (Status has none). */
export const OVERVIEW_TABS = [
  { value: 'status', label: 'Status' },
  { value: 'activity', label: 'Activity' },
  { value: 'collection', label: 'Collection' },
  { value: 'system', label: 'System' },
] as const
export type OverviewTab = (typeof OVERVIEW_TABS)[number]['value']

/** The Overview tab in the address. */
export function useOverviewTab(): OverviewTab {
  const [params] = useSearchParams()
  return OVERVIEW_TABS.find((t) => t.value === params.get('tab'))?.value ?? 'status'
}

const pill = 'rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground'
const pillHere = 'bg-surface-raised font-medium text-foreground'

/** Frame of one administered server (`/server/<key>/…`): its name, then its sections. */
export default function ServerLayout({ children }: { children: ReactNode }) {
  const key = useServerKey()
  const name = useAllServers().find((s) => s.key === key)?.name
  const { pathname } = useLocation()
  const pending = usePendingRequests(key)
  const isHere = (path: string) => {
    const section = serverPath(key, path)
    return pathname === section || (path !== '' && pathname.startsWith(`${section}/`))
  }
  const currentGroup = SETTING_GROUPS.find((g) => g.pages.some((p) => isHere(p.path)))
  const inSettings = !!currentGroup
  const overviewTab = useOverviewTab()
  const phone = usePhone()

  if (phone) {
    const base = serverPath(key, '')
    const allowed = onPhone(pathname.slice(base.length) + location.search)
    return (
      <div className="flex flex-col gap-8">
        <header className="flex flex-col gap-5">
          <h1 className="truncate text-3xl font-semibold tracking-tight">{name || 'Server'}</h1>
          <nav className="flex gap-2" aria-label="Server sections">
            {PHONE.map((section) => (
              <SectionLink
                key={section.path}
                to={serverPath(key, section.path)}
                label={section.label}
                here={section.path === '' ? pathname === base && overviewTab === 'status' : isHere(section.path)}
                badge={section.path === '/requests' ? pending : 0}
              />
            ))}
          </nav>
        </header>
        {allowed ? (
          <div data-arrival className="contents">
            {children}
          </div>
        ) : (
          <div role="status" className="flex flex-col items-start gap-3 rounded-xl bg-surface p-5">
            <MonitorSmartphone className="size-6 text-muted-foreground" aria-hidden />
            <p className="font-medium">This page is made for a bigger screen.</p>
            <p className="text-muted-foreground">Open Lithium on a computer or a TV to change the server’s settings, libraries and users.</p>
            <Link to={base} className="mt-2 text-primary underline underline-offset-4" data-arrival>
              Back to the server’s status
            </Link>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-10">
      <header>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-tight">{name || 'Server'}</h1>
          {pathname.startsWith(serverPath(key, '/settings/')) && <AdvancedToggle />}
        </div>
        <nav className="mt-6 flex flex-wrap gap-2" aria-label="Server sections">
          {MAIN.map((section) => (
            <SectionLink key={section.path} to={serverPath(key, section.path)} label={section.label} here={isHere(section.path)} />
          ))}
          <SectionLink to={serverPath(key, SETTINGS[0]!.path)} label="Settings" here={inSettings} badge={pending} />
        </nav>
        {isHere('') && (
          <nav className="mt-3 flex flex-wrap gap-1 border-t border-border pt-3" aria-label="Overview sections">
            {OVERVIEW_TABS.map((t) => (
              <SectionLink key={t.value} to={serverPath(key, t.value === 'status' ? '' : `?tab=${t.value}`)} label={t.label} here={t.value === overviewTab} replace small />
            ))}
          </nav>
        )}
        {inSettings && (
          <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
            <nav className="flex flex-wrap gap-1" aria-label="Settings groups">
              {SETTING_GROUPS.map((group) => (
                <SectionLink
                  key={group.label}
                  to={serverPath(key, group.pages[0]!.path)}
                  label={group.label}
                  here={group === currentGroup}
                  badge={group.label === 'People' ? pending : 0}
                  small
                />
              ))}
            </nav>
            {currentGroup && (
              <nav className="flex flex-wrap gap-1 border-l-2 pl-3" aria-label={`${currentGroup.label} settings`}>
                {currentGroup.pages.map((section) => (
                  <SectionLink
                    key={section.path}
                    to={serverPath(key, section.path)}
                    label={section.label}
                    here={isHere(section.path)}
                    badge={section.path === '/requests' ? pending : 0}
                    small
                  />
                ))}
              </nav>
            )}
          </div>
        )}
      </header>
      {/* A server's page opens on its content, not its section links. */}
      <div data-arrival className="contents">{children}</div>
    </div>
  )
}

/** A section's link: the one shown is marked, with a count waiting when there is one. */
function SectionLink({ to, label, here, badge = 0, small, replace }: { to: string; label: string; here: boolean; badge?: number; small?: boolean; replace?: boolean }) {
  return (
    <Link to={to} replace={replace} className={cn(pill, small && 'px-3 py-1.5', here && pillHere)} aria-current={here ? 'page' : undefined}>
      {label}
      {badge > 0 && (
        <span className="ml-2 rounded-full bg-primary px-1.5 py-0.5 text-xs font-semibold text-primary-foreground tabular-nums">
          {badge}
          <span className="sr-only"> waiting</span>
        </span>
      )}
    </Link>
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
