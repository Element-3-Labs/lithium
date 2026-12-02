import type { Schemas } from '@lithium/api-client'
import { formatBytes, plural, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { Gauge, StatTile } from '@/components/overview/charts'
import { api } from '@/lib/connection'
import { formatLong } from '@/lib/overview'

type System = Schemas['SystemStats']

/** How often the live numbers refresh (CPU and network are measured between two asks). */
const EVERY_MS = 3000

const rate = (bytesPerSecond: number) => `${formatBytes(Math.round(bytesPerSecond))}/s`
const percent = (value: number) => `${Math.round(value)}%`
const count = (n: number) => n.toLocaleString('en-US')

/** The server's machine (CPU, memory, network, torrents, what plays) and what it holds, live. */
export default function ServerHealth({ disks = [] }: { disks?: Schemas['Disk'][] }) {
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
  if (!system) return null
  const { cpu, memory, network, torrents, playing, counts } = system
  /** The library disk with the least room left. */
  const fullest = [...disks].sort((a, b) => a.available / Math.max(1, a.total) - b.available / Math.max(1, b.total))[0]
  return (
    <section aria-labelledby="server-health" className="flex flex-col gap-4">
      <h2 id="server-health" className="sr-only">
        Server
      </h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <Gauge
          label="CPU"
          value={percent(cpu.machine_percent)}
          detail={plural(cpu.cores, 'core')}
          max={100}
          parts={[
            { name: 'Lithium', value: cpu.server_percent, text: percent(cpu.server_percent) },
            { name: 'Other apps', value: Math.max(0, cpu.machine_percent - cpu.server_percent), text: percent(Math.max(0, cpu.machine_percent - cpu.server_percent)) },
          ]}
        />
        <Gauge
          label="Memory"
          value={percent((memory.used / Math.max(1, memory.total)) * 100)}
          detail={`${formatBytes(memory.used)} of ${formatBytes(memory.total)}`}
          max={memory.total}
          parts={[
            { name: 'Lithium', value: memory.server, text: formatBytes(memory.server) },
            { name: 'Other apps', value: Math.max(0, memory.used - memory.server), text: formatBytes(Math.max(0, memory.used - memory.server)) },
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
          <StatTile label="Disk" value="—" detail="The library folders can’t be reached" />
        )}
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4" aria-live="off">
        <StatTile label="Network in" value={rate(network.received_per_second)} detail={`Out ${rate(network.sent_per_second)}`} />
        <StatTile
          label="Torrents in"
          value={rate(torrents.download_per_second)}
          detail={`Out ${rate(torrents.upload_per_second)} · ${torrents.downloading} active, ${torrents.seeding} seeding`}
        />
        <StatTile label="Playing now" value={count(playing.sessions)} detail={playing.transcoding ? `${playing.transcoding} converting` : 'None converting'} />
        <StatTile label="Up for" value={formatLong(system.uptime_seconds)} detail={`Version ${system.version}`} />
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
        <StatTile label="Users" value={count(counts.users)} detail={counts.friends ? plural(counts.friends, 'friend') : undefined} />
        <StatTile label="Libraries" value={count(counts.libraries)} detail={counts.streaming_libraries ? `${counts.streaming_libraries} streaming` : undefined} />
        <StatTile label="Indexers" value={count(counts.indexers)} detail={counts.indexers ? `${counts.indexers_enabled} on` : undefined} />
        <StatTile label="Downloading" value={count(counts.downloads_active)} />
        <StatTile label="Wanted" value={count(counts.wanted)} />
        <StatTile label="Requests" value={count(counts.requests_pending)} detail="waiting" />
      </div>
    </section>
  )
}
