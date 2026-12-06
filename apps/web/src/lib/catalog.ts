import type { Ctx, IconName } from '@lithium/core'
import {
  Activity,
  ArrowDownToLine,
  ArrowUpToLine,
  Check,
  Compass,
  Disc3,
  ExternalLink,
  Film,
  Gauge,
  History,
  Inbox,
  Library,
  ListMusic,
  ListX,
  type LucideIcon,
  MonitorSmartphone,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  Tv,
  Volume1,
  Volume2,
  X,
} from 'lucide-react'
import { localLevers, playingReport, runCommand } from './agentControl'
import { currentNow } from './mediaSession'
import { current, queue } from './queue'
import { activeKey, api, isAdminOf, type ServerEntry } from './servers'

/** The catalog's icons, drawn with lucide. */
export const CATALOG_ICONS: Record<IconName, LucideIcon> = {
  play: Play,
  pause: Pause,
  next: SkipForward,
  previous: SkipBack,
  shuffle: Shuffle,
  repeat: Repeat,
  louder: Volume2,
  softer: Volume1,
  stop: Square,
  queue: ListMusic,
  clear: ListX,
  devices: MonitorSmartphone,
  download: ArrowDownToLine,
  request: Inbox,
  jobs: Activity,
  gauge: Gauge,
  library: Library,
  wanted: Compass,
  movie: Film,
  show: Tv,
  music: Disc3,
  check: Check,
  refuse: X,
  remove: Trash2,
  top: ArrowUpToLine,
  refresh: RefreshCw,
  continue: History,
  recent: Sparkles,
  open: ExternalLink,
  add: Plus,
}
/** The catalog's context in this app: the signed-in servers, and this app as the player. */
export function catalogCtx(signedIn: ServerEntry[], navigate: (path: string) => unknown): Ctx {
  const levers = localLevers(navigate)
  return {
    servers: signedIn.map((s) => ({ key: s.key, name: s.name || 'This server', admin: isAdminOf(s), api: api(s.key) })),
    app: {
      // Other apps are found through the server of what plays, else the active one.
      server: current(queue.get())?.server ?? activeKey() ?? '',
      send: async (command) => {
        const result = await runCommand(command, levers)
        if (!result.ok) throw new Error(result.message)
        return result.message
      },
      playing: async () => playingReport(currentNow(), queue.get()),
    },
  }
}
