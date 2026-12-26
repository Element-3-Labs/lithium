import { formatEta } from '@lithium/core'
import { LoaderCircle } from 'lucide-react'
import { Fragment } from 'react'
import ImportPill from '@/components/import/ImportPill'
import { useJobs } from '@/lib/jobs'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
import { useServers } from '@/lib/servers'

/**
 * Top right of the app, one pill per job running on a server the person runs: what it is, a
 * spinner and the time left; each opens that server's Jobs page. They sit in the strip above the
 * page's own content. Nothing for people who don't run a server.
 */
export default function JobsPill() {
  const servers = useServers()
  return (
    <div className="pointer-events-none fixed top-[calc(0.75rem+env(safe-area-inset-top))] right-4 left-4 md:top-16 z-40 flex flex-wrap justify-end gap-2 lg:top-3.5 lg:right-3.5 lg:left-[16rem]">
      {servers.map((s) => (
        <Fragment key={s.key}>
          <ImportPill server={s.key} />
          <ServerJobs server={s.key} />
        </Fragment>
      ))}
    </div>
  )
}

function ServerJobs({ server }: { server: string }) {
  const list = useJobs(server)
  const running = list?.jobs.filter((j) => j.state === 'running') ?? []
  return running.map((job) => {
    const left = job.eta_seconds != null ? formatEta(job.eta_seconds) : null
    return (
      <Link
        key={job.id}
        to={serverPath(server, '/jobs')}
        aria-label={`${job.name}${left ? `, ${left}` : ''}: open Jobs`}
        className="pointer-events-auto flex max-w-[min(90vw,22rem)] items-center gap-2 rounded-full bg-surface-raised/90 py-1 pr-3 pl-2 text-xs shadow-md ring-1 ring-border backdrop-blur transition-colors hover:bg-surface-raised"
      >
        <LoaderCircle className="size-3.5 flex-none animate-spin text-primary motion-reduce:animate-none" aria-hidden />
        <span className="min-w-0 truncate font-medium">{job.name}</span>
        {left && <span className="flex-none text-muted-foreground tabular-nums">{left}</span>}
      </Link>
    )
  })
}
