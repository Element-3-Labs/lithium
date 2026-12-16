import { formatDuration } from '@lithium/core'
import TileBadge from '@/components/TileBadge'
import { Pause, Play } from 'lucide-react'
import { ItemContextMenu, type MenuAction } from '@/components/ItemMenu'
import { PreviewTag } from '@/components/QueuePlayer'
import { cn } from '@/lib/utils'

/** One track as a list shows it; `playable: false` is a Discover track without a preview. */
export type TrackRow = { key: string; number: number | null; title: string; length: number | null | undefined; preview?: boolean; playable?: boolean; quality?: string; /** Shown over the format on hover: bitrate, sample rate, channels. */ details?: string; /** Kept on this device. */ offline?: boolean; /** Under the title: whose it is, when the list mixes artists. */ line?: string }

export { audioDetails, audioFormat } from '@lithium/core'

/**
 * An album's tracks, the same in a library and on Discover: each row is one control that plays the
 * album from it, or pauses and resumes it when it's `current`; the number turns into a play icon on
 * hover or focus; the length on the right; one "⋯" (also by right-click or a long press).
 */
export default function TrackList({ rows, current, sounding, onActivate, actions }: { rows: TrackRow[]; current: number | null; sounding: boolean; onActivate: (index: number) => void; actions: (index: number) => MenuAction[] }) {
  return (
    <ol className="flex flex-col gap-1">
      {rows.map((row, index) => {
        const isCurrent = current === index
        const playing = isCurrent && sounding
        const Icon = playing ? Pause : Play
        const disabled = row.playable === false
        return (
          <li key={row.key} className="flex items-center gap-1">
            <ItemContextMenu actions={disabled ? [] : actions(index)}>
              <button
                type="button"
                aria-pressed={isCurrent}
                aria-label={`${playing ? 'Pause' : 'Play'} ${row.title}${row.preview ? ' (preview)' : ''}`}
                disabled={disabled}
                onClick={() => onActivate(index)}
                className={cn(
                  'group flex w-full min-w-0 items-center gap-5 rounded-lg px-5 py-3 max-md:gap-3 max-md:px-3 text-left transition-colors outline-none hover:bg-foreground/10 focus-visible:bg-surface-raised focus-visible:outline-3 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:pointer-events-none disabled:opacity-50',
                  isCurrent ? 'bg-surface-raised' : 'bg-surface/80',
                )}
              >
                <span className="grid w-8 flex-none place-items-center text-muted-foreground tabular-nums">
                  <span className={cn(isCurrent ? 'hidden' : 'group-hover:hidden group-focus-visible:hidden')}>{row.number}</span>
                  <Icon className={cn('size-4 fill-current text-primary', !isCurrent && 'hidden group-hover:block group-focus-visible:block')} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{row.title}</span>
                  {row.line && <span className="block truncate text-sm text-muted-foreground">{row.line}</span>}
                </span>
                {row.preview && <PreviewTag />}
                {disabled && <span className="flex-none text-sm text-muted-foreground">No preview</span>}
                {row.offline && <TileBadge state="offline" inline row />}
                {row.quality && (
                  <span className="group/format relative hidden flex-none text-sm text-muted-foreground tabular-nums sm:block">
                    {row.quality}
                    {row.details && (
                      <span role="tooltip" className="pointer-events-none absolute -right-2 bottom-full z-20 mb-3 hidden rounded-lg border border-foreground/10 bg-popover px-3.5 py-2.5 text-sm whitespace-nowrap text-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.7)] group-hover/format:block">
                        {row.details}
                        {/* The arrow, pointing at the format. */}
                        <span aria-hidden className="absolute top-full right-4 -mt-[5px] size-2.5 rotate-45 border-r border-b border-foreground/10 bg-popover" />
                      </span>
                    )}
                  </span>
                )}
                {(row.length ?? 0) >= 1 ? <span className="ml-auto flex-none text-right text-sm text-muted-foreground tabular-nums">{formatDuration(row.length!)}</span> : null}
              </button>
            </ItemContextMenu>
          </li>
        )
      })}
    </ol>
  )
}
