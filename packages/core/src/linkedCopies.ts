import type { Schemas } from '@lithium/api-client'
import { formatBytes, plural } from './format'

type Copy = Pick<Schemas['LinkedCopy'], 'state' | 'error' | 'size' | 'received' | 'files' | 'files_done' | 'library'>

const percent = (copy: Copy) => (copy.size ? Math.floor((copy.received / copy.size) * 100) : 0)

/** Where a download from a linked server is, in a line. */
export function copyStatus(copy: Copy): string {
  const far = `${percent(copy)}% · ${formatBytes(copy.received)} of ${formatBytes(copy.size)}${copy.files > 1 ? ` · ${copy.files_done} of ${copy.files} files` : ''}`
  switch (copy.state) {
    case 'queued':
      return 'Starts after the others'
    case 'running':
      return far
    case 'waiting':
      return `${copy.error ?? 'Its server can’t be reached now'}. It goes on by itself · ${far}`
    case 'paused':
      return `Paused · ${far}`
    case 'failed':
      return `Failed: ${copy.error ?? 'unknown reason'}`
    case 'done':
      return `In ${copy.library} · ${formatBytes(copy.size)}`
  }
}

/** The title page's button: what it starts, or how far it is. */
export function copyLabel(server: string, current?: Copy | null): string {
  switch (current?.state) {
    case 'queued':
    case 'running':
      return `Downloading to ${server} · ${percent(current)}%`
    case 'waiting':
      return 'Download waiting'
    case 'paused':
      return 'Download paused'
    case 'failed':
      return 'Download failed'
    default:
      return `Download to ${server}`
  }
}

const UNITS: Partial<Record<Schemas['ItemKind'], string>> = { artist: 'song', album: 'song', track: 'song', show: 'episode', season: 'episode', episode: 'episode', movie: 'movie' }

/** What would come: "From Nicolas · 12 songs · 480 MB". */
export const copyPlanLine = (plan: Pick<Schemas['CopyPlan'], 'servers' | 'files' | 'size'>, kind: Schemas['ItemKind']) =>
  `From ${plan.servers.join(' and ')} · ${plural(plan.files, UNITS[kind] ?? 'video')} · ${formatBytes(plan.size)}`
