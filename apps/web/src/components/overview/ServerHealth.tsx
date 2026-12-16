import type { Schemas } from '@lithium/api-client'
import { formatBytes, plural, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { Figure, Gauge, LiveRow, Panel } from '@/components/overview/charts'
import { api } from '@/lib/connection'
import { formatLong } from '@/lib/overview'
import { serverPath, useServerKey } from '@/lib/serverPaths'

type System = Schemas['SystemStats']

/** How often the live numbers refresh (CPU and network are measured between two asks). */
const EVERY_MS = 3000

const rate = (bytesPerSecond: number) => `${formatBytes(Math.round(bytesPerSecond))}/s`
const percent = (value: number) => `${Math.round(value)}%`
const count = (n: number) => n.toLocaleString('en-US')

export type CollectionFigure = { label: string; value: string; detail?: string; /** A headline figure (total size, time): larger, first. */ lead?: boolean }

/**
 * The top of a server's overview, by weight: the machine's gauges and its live numbers first, then
 * small figures for what the server holds (its collection, passed in) and runs.
 */
export default function ServerHealth({ disks = [], collection }: { disks?: Schemas['Disk'][]; collection: CollectionFigure[] }) {
  const key = useServerKey()
  const [system, setSystem] = useState<System | null>(null)
  useEffect(() => {
    let live = true
    const load = () => void unwrap(api().GET('/api/v1/stats/system')).then((s) => live && setSystem(s), () => {})
    load()
    const timer = setInterval(() => {
      // A hidden tab doesn't ask: nobody's looking.
      if (document.visibilityState === 'visible') load()
    }, EVERY_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])

  const collectionPanel = (
    <Panel title="Collection">
      <div className="grid grid-cols-2 gap-x-6">
        {collection
          .filter((f) => f.lead)
          .map((f) => (
            <Figure key={f.label} label={f.label} value={f.value} detail={f.detail} lead />
          ))}
      </div>
      <div className="grid grid-cols-3 gap-x-6 gap-y-4 border-t border-border/60 pt-5 sm:grid-cols-4">
        {collection
          .filter((f) => !f.lead)
          .map((f) => (
            <Figure key={f.label} label={f.label} value={f.value} detail={f.detail} />
          ))}
      </div>
    </Panel>
  )
  if (!system) return collectionPanel

  const { cpu, memory, network, torrents, playing, counts } = system
  const to = (path: string) => serverPath(key, path)
  /** The library disk with the least room left. */
  const fullest = [...disks].sort((a, b) => a.available / Math.max(1, a.total) - b.available / Math.max(1, b.total))[0]
  const otherCpu = Math.max(0, cpu.machine_percent - cpu.server_percent)
  const otherMemory = Math.max(0, memory.used - memory.server)
  return (
    <section aria-labelledby="server-health" className="flex flex-col gap-4">
      <h2 id="server-health" className="sr-only">
        Server
      </h2>
      <div className="grid gap-4 @2xl:grid-cols-3 @4xl:grid-cols-4">
        <Gauge
          label="CPU"
          value={percent(cpu.machine_percent)}
          detail={plural(cpu.cores, 'core')}
          max={100}
          parts={[
            { name: 'Lithium', value: cpu.server_percent, text: percent(cpu.server_percent) },
            { name: 'Other apps', value: otherCpu, text: percent(otherCpu) },
          ]}
        />
        <Gauge
          label="Memory"
          value={percent((memory.used / Math.max(1, memory.total)) * 100)}
          detail={`${formatBytes(memory.used)} of ${formatBytes(memory.total)}`}
          max={memory.total}
          parts={[
            { name: 'Lithium', value: memory.server, text: formatBytes(memory.server) },
            { name: 'Other apps', value: otherMemory, text: formatBytes(otherMemory) },
          ]}
        />
        {fullest ? (
          <Gauge
            label={disks.length > 1 ? 'Fullest disk' : 'Disk'}
            value={percent(((fullest.total - fullest.available) / Math.max(1, fullest.total)) * 100)}
            detail={`${formatBytes(fullest.available)} free of ${formatBytes(fullest.total)}`}
            max={fullest.total}
            parts={[{ name: 'Used', value: fullest.total - fullest.available, text: formatBytes(fullest.total - fullest.available) }]}
          />
        ) : (
          <Panel title="Disk">
            <p className="text-sm text-muted-foreground">The library folders can’t be reached right now.</p>
          </Panel>
        )}
        <Panel title="Live" className="@2xl:col-span-3 @4xl:col-span-1">
          <dl className="-my-2.5 flex flex-col">
            <LiveRow label="Network" value={`↓ ${rate(network.received_per_second)}`} detail={`↑ ${rate(network.sent_per_second)}`} />
            <LiveRow label="Torrents" value={`↓ ${rate(torrents.download_per_second)}`} detail={`↑ ${rate(torrents.upload_per_second)}`} />
            <LiveRow label="Transfers" value={`${torrents.downloading} active`} detail={`${torrents.seeding} seeding`} />
            <LiveRow label="Playing" value={count(playing.sessions)} detail={playing.transcoding ? `${playing.transcoding} converting` : undefined} />
            <LiveRow label="Up for" value={formatLong(system.uptime_seconds)} detail={`v${system.version}`} />
          </dl>
        </Panel>
      </div>
      <div className="grid gap-4 @2xl:grid-cols-2">
        {collectionPanel}
        <Panel title="Server">
          <div className="grid grid-cols-2 gap-x-6">
            <Figure lead label="Users" value={count(counts.users)} detail={counts.friends ? plural(counts.friends, 'friend') : undefined} to={to('/users')} />
            <Figure lead label="Libraries" value={count(counts.libraries)} detail={counts.streaming_libraries ? `${counts.streaming_libraries} streaming` : undefined} to={to('/libraries')} />
          </div>
          <div className="grid grid-cols-3 gap-x-6 gap-y-4 border-t border-border/60 pt-5 sm:grid-cols-4">
            <Figure label="Indexers" value={count(counts.indexers)} detail={counts.indexers ? `${counts.indexers_enabled} on` : undefined} to={to('/settings/indexers')} />
            <Figure label="Downloading" value={count(counts.downloads_active)} to={to('/downloads')} />
            <Figure label="Wanted" value={count(counts.wanted)} to={to('/wanted')} />
            <Figure label="Requests waiting" value={count(counts.requests_pending)} to={to('/requests')} attention={counts.requests_pending > 0} />
          </div>
        </Panel>
      </div>
    </section>
  )
}
