import type { Schemas } from '@lithium/api-client'
import { formatEta, plural } from '@lithium/core'
import { type ReactNode, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { playingDetail } from '@/lib/jobs'
import { Link } from '@/lib/nav'

type Job = Schemas['Job']
type Finished = Schemas['Finished']
export type JobAction = 'cancel' | 'pause' | 'resume'

/** How the view reaches the jobs that can be turned off: signed in (web), or the server app's launch secret. */
export interface JobsServer {
  switches: () => Promise<Schemas['JobSwitch'][]>
  turn: (job: Schemas['JobSwitch']) => Promise<Schemas['JobSwitch'][]>
}

const OUTCOME: Record<string, (run: Finished) => string> = {
  done: (run) => `Done · ${plural(run.done, 'item')}`,
  cancelled: (run) => `Cancelled after ${plural(run.done, 'item')}`,
  incomplete: (run) => `Stopped with ${plural(run.left, 'item')} left · ${plural(run.done, 'item')} done`,
  failed: (run) => `Failed after ${plural(run.done, 'item')}`,
}
const time = (unix: number) => new Date(unix * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/**
 * A server's background jobs: what runs, what waits, what can be turned off, and what ran today.
 * Shared by Server → Jobs and the Lithium Server app, which has no title pages (no `titleLink`).
 */
export default function JobsView({ activity, onControl, titleLink, server, onError, children }: { activity: Schemas['JobList']; onControl: (job: Job, action: JobAction) => void; titleLink?: (item: number) => string; server: JobsServer; onError: (message: string) => void; children?: ReactNode }) {
  const running = activity.jobs.filter((j) => j.state !== 'waiting')
  const waiting = activity.jobs.filter((j) => j.state === 'waiting')
  return (
    <>
      <section aria-labelledby="jobs-running" className="flex flex-col gap-3">
        <h3 id="jobs-running" className="font-semibold">
          Running
        </h3>
        {running.length === 0 && <p className="text-muted-foreground">Nothing is running.</p>}
        {running.map((job) => (
          <JobRow key={job.id} job={job} onControl={(action) => onControl(job, action)} />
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
                {p.item_id != null && titleLink ? (
                  <Link to={titleLink(p.item_id)} className="font-medium hover:underline">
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
            <JobRow key={job.id} job={job} onControl={(action) => onControl(job, action)} />
          ))}
        </section>
      )}

      {children}

      <BackgroundWork server={server} onError={onError} />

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
  )
}

/** The web's calls fail with an Error, the server app's with a `Failure`: both have a message. */
const messageOf = (e: unknown) => (e as { message?: string }).message ?? String(e)

/** What each job an admin can turn off gives, and what's missing without it. */
const SWITCHES: Record<string, { label: string; gives: string; off: string }> = {
  sonic: { label: 'Sonic analysis', gives: 'Listens to songs to find the ones that sound alike, for similar songs and radios.', off: 'new songs are missing from them.' },
  markers: { label: 'Intros and credits', gives: 'Finds intros and credits, for the skip buttons and the next episode.', off: 'new episodes have no skip buttons.' },
  loudness: { label: 'Measuring loudness', gives: 'Measures songs, so they all play at the same volume.', off: 'new songs play at their own volume.' },
  analysis: { label: 'Reading files', gives: 'Reads new files ahead of time, for their quality, languages and length.', off: 'these details are missing until a file is first played.' },
  optimize: { label: 'Optimized versions', gives: 'Makes lighter copies for phones and TVs.', off: 'no new copies are made; those already made still play.' },
}

/** The jobs to turn off for good. Nothing on a server too old to have these switches. */
function BackgroundWork({ server, onError }: { server: JobsServer; onError: (message: string) => void }) {
  const [jobs, setJobs] = useState<Schemas['JobSwitch'][]>([])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per server
  useEffect(() => void server.switches().then(setJobs, (e) => onError(messageOf(e))), [server])

  async function turn(id: string, enabled: boolean) {
    try {
      setJobs(await server.turn({ id, enabled }))
    } catch (e) {
      onError(messageOf(e))
    }
  }

  const known = jobs.flatMap((job) => (SWITCHES[job.id] ? [{ ...job, ...SWITCHES[job.id]! }] : []))
  if (!known.length) return null
  return (
    <section aria-labelledby="jobs-switches" className="flex flex-col gap-3">
      <h3 id="jobs-switches" className="font-semibold">
        Background work
      </h3>
      <p className="text-sm text-muted-foreground">Turn off what you don’t need. A job turned off stops at once and stays off; what it already made is kept.</p>
      <ul className="flex flex-col divide-y divide-border rounded-xl bg-surface">
        {known.map((job) => (
          <li key={job.id}>
            <label className="flex cursor-pointer items-center justify-between gap-6 px-5 py-4">
              <span className="flex min-w-0 flex-col gap-1">
                <span className="font-medium">{job.label}</span>
                <span id={`job-${job.id}`} className="text-sm text-muted-foreground">
                  {job.gives} {job.enabled ? 'Without it' : 'Off'}: {job.off}
                </span>
              </span>
              <Switch checked={job.enabled} onCheckedChange={(on) => void turn(job.id, on)} aria-label={job.label} aria-describedby={`job-${job.id}`} />
            </label>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** A job running, paused, stalled or waiting: what it does, how far along, and its controls. */
function JobRow({ job, onControl }: { job: Job; onControl: (action: JobAction) => void }) {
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
