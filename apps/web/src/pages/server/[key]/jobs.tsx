import type { Schemas } from '@lithium/api-client'
import { formatBytes, formatEta, plural, unwrap } from '@lithium/core'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import JobsView, { type JobAction, type JobsServer } from '@/components/JobsView'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { jobSwitches } from '@/lib/jobs'
import { Link } from '@/lib/nav'
import { rootProgress } from '@/lib/offline/actions'
import { catalog, loadCatalog } from '@/lib/offline/catalog'
import { track } from '@/lib/progress'
import { titlePath } from '@/lib/requests'
import { useServerKey } from '@/lib/serverPaths'

type Job = Schemas['Job']

const jobsApi = (key: string): JobsServer => ({ switches: () => jobSwitches(key), turn: (body) => unwrap(api().PUT('/api/v1/settings/jobs', { body })) })

/** Server → Jobs: what the server does in the background, what waits for what, and what ran today. */
export default function Page() {
  useTitle('Jobs · Lithium')
  const key = useServerKey()
  const [activity, setActivity] = useState<Schemas['JobList'] | null>(null)
  const server = useMemo(() => jobsApi(key), [key])
  const load = () => unwrap(api().GET('/api/v1/activity')).then(setActivity)

  useEffect(() => {
    void load().catch((e: Error) => toast.error(e.message))
    // Times left move on even between events.
    const timer = setInterval(() => void load().catch(() => {}), 10_000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEvents((event) => {
    if (event.server === key && event.type === 'activity') void load().catch(() => {})
  })

  async function control(job: Job, action: JobAction) {
    try {
      setActivity(await unwrap(api().POST(`/api/v1/activity/{job}/${action}`, { params: { path: { job: job.id } } })))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="flex max-w-4xl flex-col gap-8">
      <header>
        <h2 className="text-2xl font-semibold tracking-tight">Jobs</h2>
        <p className="mt-2 text-muted-foreground">What the server does in the background, what waits for what, and what ran today.</p>
      </header>

      {activity === null ? (
        <Skeleton className="h-32 rounded-xl" />
      ) : (
        <JobsView activity={activity} onControl={(job, action) => void control(job, action)} titleLink={(item) => titlePath(key, item)} server={server} onError={(message) => toast.error(message)}>
          <DeviceDownloads />
        </JobsView>
      )}
    </div>
  )
}

/** What this device is still keeping offline (downloads happen here, not on the server). */
function DeviceDownloads() {
  const { roots, leaves } = catalog.use()
  useEffect(() => void loadCatalog(), [])
  const busy = roots
    .map((root) => ({ root, progress: rootProgress(root.key) }))
    .filter(({ progress }) => progress.total > 0 && progress.ready < progress.total)
  // Read for its updates: the progress below comes from the same catalog.
  void leaves
  if (!busy.length) return null
  return (
    <section aria-labelledby="jobs-device" className="flex flex-col gap-3">
      <h3 id="jobs-device" className="font-semibold">
        This device
      </h3>
      {busy.map(({ root, progress }) => {
        const eta = track(`jobs-offline:${root.key}`, progress.size - progress.bytes)?.eta
        const percent = progress.size ? Math.round((progress.bytes / progress.size) * 100) : 0
        return (
          <article key={root.key} aria-label={`Keeping ${root.title} offline`} className="flex flex-col gap-3 rounded-xl bg-surface p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="font-medium">Keeping {root.title} offline</span>
                <span className="text-sm text-muted-foreground" role="status">
                  {progress.ready} of {plural(progress.total, 'title')} ready · {formatBytes(progress.bytes)} of {formatBytes(progress.size)}
                  {eta != null ? ` · ${formatEta(eta)}` : ''}
                </span>
                {progress.failed && <span className="text-sm text-danger">{progress.failed}</span>}
              </div>
              <Link to="/offline" className="text-sm text-primary underline underline-offset-4">
                Open Offline
              </Link>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-raised" role="progressbar" aria-label={`${root.title} offline`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-info transition-[width] duration-500" style={{ width: `${percent}%` }} />
            </div>
          </article>
        )
      })}
    </section>
  )
}
