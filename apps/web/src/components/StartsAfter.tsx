import { plural } from '@lithium/core'
import { useJobs } from '@/lib/jobs'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'

/**
 * When one of these jobs waits behind another on `server`: "Starts after Fetching details (900
 * left) · See jobs". Nothing while they run, or for people who can't see the server's jobs.
 */
export default function StartsAfter({ server, jobs }: { server: string; jobs: string[] }) {
  const list = useJobs(server)
  const waiting = list?.jobs.find((j) => jobs.includes(j.id) && j.state === 'waiting')
  if (!waiting) return null
  const ahead = list?.jobs.find((j) => j.name === waiting.behind)
  return (
    <p className="text-sm text-muted-foreground" role="status">
      Starts after {waiting.behind}
      {ahead && ahead.left > 0 && ` (${plural(ahead.left, 'item')} left)`} ·{' '}
      <Link to={serverPath(server, '/jobs')} className="text-primary underline underline-offset-4">
        See jobs
      </Link>
    </p>
  )
}
