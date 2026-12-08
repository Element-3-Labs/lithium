import type { Schemas } from '@lithium/api-client'
import { CircleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
import { api, isAdminOf, useServers } from '@/lib/servers'

type Found = Schemas['Warning'] & { server: string; name: string }

/**
 * Home's banner for owners and admins: what needs fixing on the servers they manage (the public
 * name's DNS, backups, indexers…), each line linking to the settings page that fixes it.
 */
export default function ServerWarnings() {
  const managed = useServers().filter(isAdminOf)
  const keys = managed.map((s) => s.key).join(' ')
  const [found, setFound] = useState<Found[]>([])
  useEffect(() => {
    let live = true
    void Promise.all(
      managed.map((s) =>
        api(s.key)
          .GET('/api/v1/server/warnings')
          .then(({ data }) => (data ?? []).map((w) => ({ ...w, server: s.key, name: s.name || 'This server' })))
          .catch((): Found[] => []),
      ),
    ).then((lists) => live && setFound(lists.flat()))
    return () => {
      live = false
    }
    // The servers by key: a new list with the same servers doesn't ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys])
  if (!found.length) return null
  const several = managed.length > 1
  return (
    <section aria-label="Needs fixing" className="flex items-start gap-4 rounded-xl border border-warning/60 bg-warning/10 px-5 py-4 text-sm">
      <CircleAlert className="mt-0.5 size-5 flex-none text-warning" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="font-medium">{found.length === 1 ? 'One thing needs fixing' : `${found.length} things need fixing`}</p>
        <ul className="flex flex-col gap-1.5">
          {found.map((w, index) => (
            <li key={`${w.server}-${w.kind}-${index}`}>
              <Link to={serverPath(w.server, w.path)} className="rounded-sm underline decoration-warning/60 underline-offset-4 hover:decoration-current">
                {several && <span className="text-muted-foreground">{w.name}: </span>}
                {w.text}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
