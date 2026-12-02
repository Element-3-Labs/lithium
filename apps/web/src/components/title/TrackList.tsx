import { formatDuration } from '@lithium/core'
import { Pause, Play } from 'lucide-react'
import { ItemContextMenu, ItemMenuButton, type MenuAction } from '@/components/ItemMenu'
import { PreviewTag } from '@/components/QueuePlayer'
import { cn } from '@/lib/utils'

/** One track as a list shows it; `playable: false` is a Discover track without a preview. */
export type TrackRow = { key: string; number: number | null; title: string; length: number | null | undefined; preview?: boolean; playable?: boolean; quality?: string; /** Shown over the format on hover: bitrate, sample rate, channels. */ details?: string }

const FORMATS: Record<string, string> = { mp3: 'MP3', flac: 'FLAC', aac: 'AAC', alac: 'ALAC', opus: 'Opus', vorbis: 'Vorbis', wmav2: 'WMA', ape: 'APE', wavpack: 'WavPack' }

/** "FLAC", "MP3"… from a probed codec; empty when unknown. */
export function audioFormat(codec: string | null | undefined): string {
  return codec ? (FORMATS[codec] ?? (codec.startsWith('pcm_') ? 'WAV' : codec.toUpperCase())) : ''
}

const CHANNELS: Record<number, string> = { 1: 'Mono', 2: 'Stereo', 6: '5.1', 8: '7.1' }

/** "1,411 kbps · 44.1 kHz · Stereo" from a file's probed bitrate (bits/s), sample rate (Hz) and channels; unknowns left out. */
export function audioDetails(bitrate: number | null | undefined, sampleRate: number | null | undefined, channels: number | null | undefined): string {
  return [
    bitrate && bitrate > 0 && `${Math.round(bitrate / 1000).toLocaleString('en-US')} kbps`,
    sampleRate && sampleRate > 0 && `${(sampleRate / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} kHz`,
    channels && channels > 0 && (CHANNELS[channels] ?? `${channels} channels`),
  ]
    .filter(Boolean)
    .join(' · ')
}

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
                  'group flex w-full items-center gap-5 rounded-lg px-5 py-3 text-left transition-colors outline-none hover:bg-foreground/10 focus-visible:bg-surface-raised focus-visible:outline-3 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:pointer-events-none disabled:opacity-50',
                  isCurrent ? 'bg-surface-raised' : 'bg-surface/80',
                )}
              >
                <span className="grid w-8 flex-none place-items-center text-muted-foreground tabular-nums">
                  <span className={cn(isCurrent ? 'hidden' : 'group-hover:hidden group-focus-visible:hidden')}>{row.number}</span>
                  <Icon className={cn('size-4 fill-current text-primary', !isCurrent && 'hidden group-hover:block group-focus-visible:block')} aria-hidden />
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">{row.title}</span>
                {row.preview && <PreviewTag />}
                {disabled && <span className="flex-none text-sm text-muted-foreground">No preview</span>}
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
            {disabled ? <span className="size-9 flex-none" /> : <ItemMenuButton actions={actions(index)} label={`More for ${row.title}`} tabIndex={-1} />}
          </li>
        )
      })}
    </ol>
  )
}
