import { formatDuration } from '@lithium/core'
import { Disc3, MicVocal } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MenuAction } from '@/components/ItemMenu'
import { PreviewTag } from '@/components/QueuePlayer'
import { ServerImg } from '@/lib/image'
import { type Entry, entryLine, entryPoster } from '@/lib/queue'
import { cn } from '@/lib/utils'

/** What a queue row shows of its song: cover, title, artist and album, length. */
export function EntryFace({ entry, now, large, over }: { entry: Entry; now: boolean; /** The playing one, in the full player's list. */ large?: boolean; /** Drawn over its cover. */ over?: ReactNode }) {
  const poster = entryPoster(entry)
  const line = entryLine(entry)
  const length = entry.item.length ?? 0
  return (
    <>
      <span className={cn('relative flex-none overflow-hidden rounded-md bg-surface-raised', large ? 'size-20' : 'size-12')}>
        {poster && <ServerImg server={entry.server} src={poster} width={large ? 80 : 48} alt="" className="size-full object-cover" />}
        {over && <span className="absolute inset-0 grid place-items-center bg-black/55 text-white">{over}</span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className={cn('truncate font-medium', large ? 'text-lg font-semibold' : now && 'text-primary')}>{entry.item.title}</span>
          {entry.preview && <PreviewTag />}
        </span>
        {line && <span className="block truncate text-sm text-muted-foreground">{line}</span>}
      </span>
      {length >= 1 && <span className="flex-none text-sm text-muted-foreground tabular-nums">{formatDuration(length)}</span>}
    </>
  )
}

/** The pages a queue row's menu leads to: its album and its artist. */
export function placesOf(entry: Entry, open: (to: string) => void): MenuAction[] {
  const album = entry.preview ? entry.preview.ref : entry.albumId ? `s-${entry.server}-${entry.albumId}` : null
  return [
    ...(album ? [{ label: 'Go to album', icon: Disc3, onSelect: () => open(`/title/${album}`), group: true }] : []),
    ...(entry.artistId ? [{ label: 'Go to artist', icon: MicVocal, onSelect: () => open(`/title/s-${entry.server}-${entry.artistId}`) }] : []),
  ]
}
