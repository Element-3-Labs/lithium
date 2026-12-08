import type { Schemas } from '@lithium/api-client'
import { formatBytes, formatEta, plural, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { playingDetail } from '@/lib/jobs'
import { Link } from '@/lib/nav'
import { rootProgress } from '@/lib/offline/actions'
import { catalog, loadCatalog } from '@/lib/offline/catalog'
import { track } from '@/lib/progress'
import { titlePath } from '@/lib/requests'
import { useServerKey } from '@/lib/serverPaths'

type Job = Schemas['Job']
type Finished = Schemas['Finished']

const OUTCOME: Record<string, (run: Finished) => string> = {
  done: (run) => `Done · ${plural(run.done, 'item')}`,
  cancelled: (run) => `Cancelled after ${plural(run.done, 'item')}`,
  incomplete: (run) => `Stopped with ${plural(run.left, 'item')} left · ${plural(run.done, 'item')} done`,
  failed: (run) => `Failed after ${plural(run.done, 'item')}`,
}
const time = (unix: number) => new Date(unix * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** Server → Jobs: what the server does in the background, what waits for what, and what ran today. */
export default function Page() {
  useTitle('Jobs · Lithium')
  const key = useServerKey()
  const [activity, setActivity] = useState<Schemas['JobList'] | null>(null)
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

  async function control(job: Job, action: 'cancel' | 'pause' | 'resume') {
    try {
      setActivity(await unwrap(api().POST(`/api/v1/activity/{job}/${action}`, { params: { path: { job: job.id } } })))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const running = activity?.jobs.filter((j) => j.state !== 'waiting') ?? []
  const waiting = activity?.jobs.filter((j) => j.state === 'waiting') ?? []

  return (
    <div className="flex max-w-4xl flex-col gap-8">
      <header>
        <h2 className="text-2xl font-semibold tracking-tight">Jobs</h2>
        <p className="mt-2 text-muted-foreground">What the server does in the background, what waits for what, and what ran today.</p>
      </header>

      {activity === null ? (
        <Skeleton className="h-32 rounded-xl" />
      ) : (
        <>
          <section aria-labelledby="jobs-running" className="flex flex-col gap-3">
            <h3 id="jobs-running" className="font-semibold">
              Running
            </h3>
            {running.length === 0 && <p className="text-muted-foreground">Nothing is running.</p>}
            {running.map((job) => (
              <JobRow key={job.id} job={job} onControl={(action) => void control(job, action)} />
            ))}
          </section>

          {activity.playing.length > 0 && (
            <section aria-labelledby="jobs-playing" className="flex flex-col gap-3">
              <h3 id="jobs-playing" className="font-semibold">
                Playing now
              </h3>
              <p className="text-sm text-muted-foreground">Background jobs wait while anything plays, so playback never stutters.</p>
              <ul className="flex flex-col divide-y divide-border rounded-xl bg-surface">
                {activity.playing.map((p) => (
                  <li key={`${p.user_id}-${p.item_id ?? p.title}`} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3">
                    {p.item_id != null ? (
                      <Link to={titlePath(key, p.item_id)} className="font-medium hover:underline">
                        {p.title}
                      </Link>
                    ) : (
                      <span className="font-medium">{p.title}</span>
                    )}
                    <span className="text-sm text-muted-foreground">{playingDetail(p)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {waiting.length > 0 && (
            <section aria-labelledby="jobs-waiting" className="flex flex-col gap-3">
              <h3 id="jobs-waiting" className="font-semibold">
                Waiting
              </h3>
              {waiting.map((job) => (
                <JobRow key={job.id} job={job} onControl={(action) => void control(job, action)} />
              ))}
            </section>
          )}

          <DeviceDownloads />

          <section aria-labelledby="jobs-finished" className="flex flex-col gap-3">
            <h3 id="jobs-finished" className="font-semibold">
              Last 24 hours
            </h3>
            {activity.finished.length === 0 ? (
              <p className="text-muted-foreground">Nothing ran yet.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-xl bg-surface">
                {activity.finished.map((run) => (
                  <li key={`${run.id}-${run.ended_at}`} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3">
                    <span className="font-medium">
                      {run.name}
                      {run.by && <span className="font-normal text-muted-foreground"> · Asked by {run.by}</span>}
                    </span>
                    <span className={run.outcome === 'failed' ? 'text-sm text-danger' : 'text-sm text-muted-foreground'}>
                      {(OUTCOME[run.outcome] ?? OUTCOME.done!)(run)} · {time(run.started_at) === time(run.ended_at) ? time(run.ended_at) : `${time(run.started_at)}–${time(run.ended_at)}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}

/** A job running, paused, stalled or waiting: what it does, how far along, and its controls. */
function JobRow({ job, onControl }: { job: Job; onControl: (action: 'cancel' | 'pause' | 'resume') => void }) {
  const total = job.done + job.left
  const percent = total ? Math.round((job.done / total) * 100) : 0
  const status =
    job.state === 'waiting'
      ? `Starts after ${job.behind} · ${plural(job.left, 'item')} waiting`
      : job.state === 'paused'
        ? `Paused · ${plural(job.left, 'item')} left`
        : job.state === 'stalled'
          ? `No news for 10 minutes · ${plural(job.left, 'item')} left`
          : `${plural(job.left, 'item')} left${job.eta_seconds != null ? ` · ${formatEta(job.eta_seconds)}` : ''}`
  return (
    <article aria-label={job.name} className="flex flex-col gap-3 rounded-xl bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-medium">
            {job.name}
            {job.by && <span className="font-normal text-muted-foreground"> · Asked by {job.by}</span>}
          </span>
          <span className={job.state === 'stalled' ? 'text-sm text-warning' : 'text-sm text-muted-foreground'} role="status">
            {status}
          </span>
          {job.current && job.state !== 'waiting' && <span className="truncate text-sm text-muted-foreground">Now: {job.current}</span>}
        </div>
        <div className="flex gap-2">
          {job.controls.includes('pause') &&
            (job.state === 'paused' ? (
              <Button variant="secondary" onClick={() => onControl('resume')}>
                Resume
              </Button>
            ) : (
              job.state !== 'waiting' && (
                <Button variant="secondary" onClick={() => onControl('pause')}>
                  Pause
                </Button>
              )
            ))}
          {job.controls.includes('cancel') && (
            <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => onControl('cancel')}>
              Cancel
            </Button>
          )}
        </div>
      </div>
      {job.state !== 'waiting' && total > 0 && (
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-raised" role="progressbar" aria-label={`${job.name} progress`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-info transition-[width] duration-500" style={{ width: `${percent}%` }} />
        </div>
      )}
    </article>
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
