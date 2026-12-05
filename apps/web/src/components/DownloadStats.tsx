import type { Schemas } from '@lithium/api-client'
import { formatBytes, formatEta, formatSpeed } from '@lithium/core'
import { ArrowDown, ArrowUp, Clock, Sprout, Users } from 'lucide-react'
import { seedLeft } from '@/lib/seedGoal'
import { cn } from '@/lib/utils'

/** Live numbers: speeds, time left, peers; while seeding, what was shared. */
export default function DownloadStats({ d }: { d: Schemas['Download'] }) {
  if (!['downloading', 'seeding', 'queued'].includes(d.state)) return null
  const downloading = d.state !== 'seeding'
  const items = [
    downloading && { icon: ArrowDown, label: 'Download speed', text: formatSpeed(d.download_speed) || '0 B/s' },
    { icon: ArrowUp, label: 'Upload speed', text: formatSpeed(d.upload_speed) || '0 B/s' },
    downloading && d.eta_seconds != null && { icon: Clock, label: 'Time left', text: formatEta(d.eta_seconds) },
    { icon: Users, label: 'Peers', text: `${d.peers} ${d.peers === 1 ? 'peer' : 'peers'} · ${d.seeds} ${d.seeds === 1 ? 'seed' : 'seeds'}` },
    !downloading && { icon: ArrowUp, label: 'Shared', text: `${formatBytes(d.uploaded)} shared · ratio ${d.ratio.toFixed(2)}` },
    !downloading && d.seed_goal && { icon: Sprout, label: 'Seed goal', text: seedLeft(d, d.seed_goal) },
  ].filter((i) => !!i)
  return (
    // Its items join the row's line of facts.
    <ul className="contents">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5" title={i.label}>
          <i.icon className="size-3.5" aria-hidden="true" />
          <span className="sr-only">{i.label}: </span>
          {i.text}
        </li>
      ))}
    </ul>
  )
}

const WAITING: Record<string, string> = { queued: 'Looking for peers', waiting: 'Waiting', paused: 'Paused' }

/** A download in a line: how far it is (or why it waits), its speed, time left and peers. */
export function DownloadLine({ d, className }: { d: Schemas['Download']; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-info tabular-nums', className)}>
      <span>{WAITING[d.state] ?? `${Math.floor(d.progress * 100)}%`}</span>
      <DownloadStats d={d} />
    </div>
  )
}
