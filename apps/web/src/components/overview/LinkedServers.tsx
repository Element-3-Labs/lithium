import type { Schemas } from '@lithium/api-client'
import { plural, timeAgo, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { Panel } from '@/components/overview/charts'
import { api } from '@/lib/connection'
import { Link } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'

const STATUS: Record<string, string> = { active: 'Linked', unreachable: 'Not reachable now', removed: 'Its admin removed the link' }

/** The servers this one shows titles from, and those linked to it: each with its state. None, no panel. */
export default function LinkedServers() {
  const key = useServerKey()
  const [from, setFrom] = useState<Schemas['Link'][]>([])
  const [to, setTo] = useState<Schemas['ServerLink'][]>([])
  useEffect(() => {
    // Quiet on failure: the panel is a summary, the Linked servers page shows the errors.
    void unwrap(api().GET('/api/v1/linked-servers')).then(setFrom, () => {})
    void unwrap(api().GET('/api/v1/server-links')).then(setTo, () => {})
  }, [])
  if (!from.length && !to.length) return null
  const settings = serverPath(key, '/settings/linked')
  const row = (id: string, name: string, ok: boolean, state: string, detail: string) => (
    <li key={id} className="flex items-start gap-3">
      <span aria-hidden className={cn('mt-2 size-2 flex-none rounded-full', ok ? 'bg-success' : 'bg-danger')} />
      <div className="min-w-0">
        <Link to={settings} className="font-medium hover:underline">
          {name}
        </Link>
        <p className={cn('text-sm', ok ? 'text-muted-foreground' : 'text-danger')}>{state}</p>
        {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
      </div>
    </li>
  )
  return (
    <Panel title="Linked servers">
      <div className="grid gap-6 @2xl:grid-cols-2">
        {from.length > 0 && (
          <div className="flex flex-col gap-3">
            <h4 className="text-sm font-medium text-muted-foreground">Shows titles from</h4>
            <ul className="flex flex-col gap-4">
              {from.map((l) => {
                const shown = l.libraries.filter((x) => x.target_library_id != null)
                const titles = shown.reduce((n, x) => n + x.titles, 0)
                return row(
                  `from-${l.id}`,
                  l.server_name,
                  l.status === 'active',
                  [STATUS[l.status] ?? l.status, l.status !== 'active' && l.error, l.checked_at && `checked ${timeAgo(l.checked_at)}`].filter(Boolean).join(' · '),
                  shown.length ? `${plural(titles, 'title')} from ${plural(shown.length, 'library', 'libraries')}` : 'Nothing shown here yet',
                )
              })}
            </ul>
          </div>
        )}
        {to.length > 0 && (
          <div className="flex flex-col gap-3">
            <h4 className="text-sm font-medium text-muted-foreground">Linked to this server</h4>
            <ul className="flex flex-col gap-4">
              {to.map((l) =>
                row(
                  `to-${l.id}`,
                  l.name,
                  true,
                  l.streams ? `${l.streams}${l.max_streams ? ` of ${l.max_streams}` : ''} playing now` : 'Nothing playing',
                  `Sees ${plural(l.library_ids.length, 'library', 'libraries')}`,
                ),
              )}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  )
}
