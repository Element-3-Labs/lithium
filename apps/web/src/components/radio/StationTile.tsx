import type { Schemas } from '@lithium/api-client'
import { Pencil, Radio, Trash2 } from 'lucide-react'
import { ItemContextMenu, type MenuAction } from '@/components/ItemMenu'
import { ServerImg } from '@/lib/image'

/**
 * A radio station (its logo, else a radio; its country and genres) or a radio of music (its mosaic,
 * "Radio" and its genres). Selecting it plays it; admins also get Edit and Remove, in its context
 * menu (right-click or long press).
 */
export default function StationTile({ station, server, onPlay, onEdit, onRemove }: { station: Schemas['Item']; server: string; onPlay: () => void; onEdit?: () => void; onRemove?: () => void }) {
  const caption = [station.kind === 'mix' ? 'Radio' : station.country, ...station.genres.slice(0, 2)].filter(Boolean).join(' · ')
  const actions: MenuAction[] =
    onEdit && onRemove
      ? [
          { label: 'Edit', icon: Pencil, onSelect: onEdit },
          { label: 'Remove', icon: Trash2, onSelect: onRemove },
        ]
      : []
  return (
    <div className="group/tile relative">
      <ItemContextMenu actions={actions}>
        <button type="button" data-media className="group flex w-full flex-col gap-3 rounded-lg text-left outline-none" aria-label={`Play ${station.title}`} onClick={onPlay}>
          <div className="relative grid aspect-square place-items-center overflow-hidden rounded-lg bg-surface-raised shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)] transition-transform duration-200 group-hover:scale-[1.03] group-focus-visible:scale-[1.05] group-focus-visible:outline-3 group-focus-visible:outline-offset-3 group-focus-visible:outline-[var(--ring)] group-focus-visible:outline-solid">
            {station.poster_url ? (
              <ServerImg server={server} src={station.poster_url} width="fill" alt="" className="size-full object-cover" loading="lazy" />
            ) : (
              <Radio className="size-10 text-muted-foreground opacity-60" />
            )}
          </div>
          <span className="min-w-0">
            <span className="block truncate font-medium">{station.title}</span>
            <span className="block h-5 truncate text-sm text-muted-foreground">{caption}</span>
          </span>
        </button>
      </ItemContextMenu>
    </div>
  )
}
