import type { Schemas } from '@lithium/api-client'
import { plural, timeAgo, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { Panel } from '@/components/overview/charts'
import { api } from '@/lib/connection'
import { Link } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'

const STATUS: Record<string, string> = { active: 'Linked', unreachable: 'Not reachable now', removed: 'Its admin removed the link' }

/** The linked servers: each with its state, what it brings here and what it sees. None, no panel. */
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
  const servers = [
    ...from.map((link) => ({ key: link.server_key, name: link.server_name, link, share: to.find((s) => s.server_key === link.server_key) })),
    ...to.filter((s) => !from.some((l) => l.server_key === s.server_key)).map((share) => ({ key: share.server_key, name: share.name, link: undefined, share })),
  ].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <Panel title="Linked servers">
      <ul className="grid gap-6 @2xl:grid-cols-2">
        {servers.map(({ key: id, name, link, share }) => {
          const ok = !link || link.status === 'active'
          const shown = link?.libraries.filter((x) => x.target_library_id != null) ?? []
          const state = link ? [STATUS[link.status] ?? link.status, !ok && link.error, link.checked_at && `checked ${timeAgo(link.checked_at)}`].filter(Boolean).join(' · ') : 'Linked'
          return (
            <li key={id} className="flex items-start gap-3">
              <span aria-hidden className={cn('mt-2 size-2 flex-none rounded-full', ok ? 'bg-success' : 'bg-danger')} />
              <div className="min-w-0">
                <Link to={settings} className="font-medium hover:underline">
                  {name}
                </Link>
                <p className={cn('text-sm', ok ? 'text-muted-foreground' : 'text-danger')}>{state}</p>
                {link?.status !== 'removed' && (
                  <>
                    <p className="text-sm text-muted-foreground">{shown.length ? `${plural(shown.reduce((n, x) => n + x.titles, 0), 'title')} here, from ${plural(shown.length, 'library', 'libraries')}` : 'Nothing of it shown here yet'}</p>
                    {share && (
                      <p className="text-sm text-muted-foreground">
                        Sees {plural(share.library_ids.length, 'library', 'libraries')} of yours
                        {share.library_ids.length > 0 && ` · ${share.streams ? `${share.streams}${share.max_streams ? ` of ${share.max_streams}` : ''} playing now` : 'nothing playing'}`}
                      </p>
                    )}
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
