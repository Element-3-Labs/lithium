import { useEffect, useState } from 'react'
import type { Schemas } from '@lithium/api-client'
import { Play } from 'lucide-react'
import JobsView, { type JobsServer } from '@/components/JobsView'
import { Button } from '@/components/ui/button'
import { call, failure } from './api'
import type { Snapshot } from './model'

type JobList = Schemas['JobList']

const server: JobsServer = {
  switches: () => call('GET', '/manager/jobs'),
  turn: (job) => call('PUT', '/manager/jobs', job),
}

/** The background jobs of the server this app runs: what runs now, and the ones to turn off. */
export function Jobs({ snapshot, run }: { snapshot: Snapshot; run: (command: string) => Promise<unknown> }) {
  const [activity, setActivity] = useState<JobList | null>(null)
  const [error, setError] = useState('')
  const running = snapshot.phase === 'running'

  // The window hears none of the server's events: it asks again while it shows.
  useEffect(() => {
    if (!running) return
    const load = () => {
      if (document.hidden) return
      void call<JobList>('GET', '/manager/activity').then(
        setActivity,
        (e) => setError(failure(e).message),
      )
    }
    load()
    const timer = setInterval(load, 2000)
    document.addEventListener('visibilitychange', load)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [running])

  if (!running)
    return (
      <section className="flex flex-col items-start gap-4 rounded-xl bg-surface p-6">
        <p className="text-sm text-muted-foreground">Jobs are what the server does in the background: start it to see them.</p>
        {(snapshot.phase === 'stopped' || snapshot.phase === 'crashed') && (
          <Button data-arrival onClick={() => void run('start')}>
            <Play /> Start
          </Button>
        )}
      </section>
    )
  return (
    <div className="flex flex-col gap-8">
      {error && (
        <p role="alert" className="rounded-lg border border-danger/50 bg-danger/10 px-4 py-3 text-sm">
          {error}
        </p>
      )}
      {activity && (
        <JobsView
          activity={activity}
          server={server}
          onError={setError}
          onControl={(job, action) =>
            void call<JobList>('POST', `/manager/activity/${encodeURIComponent(job.id)}/${action}`).then(setActivity, (e) => setError(failure(e).message))
          }
        />
      )}
    </div>
  )
}
