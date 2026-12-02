import type { Schemas } from '@lithium/api-client'
import { languageName } from '@lithium/core'
import { Check } from 'lucide-react'
import type { ReactNode } from 'react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

export const qualities = [
  { label: 'Original', value: null },
  { label: '20 Mb/s', value: 20_000_000 },
  { label: '8 Mb/s', value: 8_000_000 },
  { label: '4 Mb/s', value: 4_000_000 },
  { label: '2 Mb/s', value: 2_000_000 },
]

export const subtitleSizes = { small: '1em', medium: '1.35em', large: '1.8em' } as const
export type SubtitleSize = keyof typeof subtitleSizes

export function trackLabel(track: { language?: string | null; title?: string | null }, fallback: string) {
  return [languageName(track.language), track.title].filter(Boolean).join(' · ') || fallback
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  session: Schemas['PlaybackSession'] | null
  audioOnly: boolean
  audio: number | null
  subtitle: number | null
  quality: number | null
  size: SubtitleSize
  onAudio: (index: number) => void
  onSubtitle: (index: number | null) => void
  onQuality: (value: number | null) => void
  onSize: (size: SubtitleSize) => void
  /** Opens subtitle search; absent where search isn't offered. */
  onFind?: () => void
  /** Where focus goes back to on close (the panels open without a trigger). */
  onCloseAutoFocus: (event: Event) => void
}

function Option({ checked, onSelect, children, autoFocus }: { checked: boolean; onSelect: () => void; children: ReactNode; autoFocus?: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      autoFocus={autoFocus}
      className={cn('flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-foreground/10 focus-visible:bg-surface-raised', checked && 'text-primary')}
      onClick={onSelect}
    >
      <Check className={cn('size-4 flex-none', !checked && 'invisible')} />
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="px-3 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</h3>
      <div role="radiogroup" aria-label={label} className="flex flex-col">
        {children}
      </div>
    </section>
  )
}

/** One panel for audio, subtitles (with search and size) and quality. */
export default function SettingsPanel(props: Props) {
  const { session, audio, subtitle, quality, size, onCloseAutoFocus } = props
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent side="right" closeButton={false} className="w-full gap-0 overflow-y-auto sm:max-w-sm" onCloseAutoFocus={onCloseAutoFocus}>
        <SheetHeader className="p-6 pb-2">
          <SheetTitle className="text-xl">Settings</SheetTitle>
          <SheetDescription className="sr-only">Audio, subtitles and quality</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-6 px-3 pb-8">
          {session && session.audio_tracks.length > 1 && (
            <Group label="Audio">
              {session.audio_tracks.map((track) => (
                <Option key={track.index} checked={track.index === audio} onSelect={() => props.onAudio(track.index)}>
                  <span className="block">{trackLabel(track, track.name)}</span>
                  <span className="block text-xs text-muted-foreground">{track.name}</span>
                </Option>
              ))}
            </Group>
          )}

          <Group label="Subtitles">
            <Option checked={subtitle === null} autoFocus onSelect={() => props.onSubtitle(null)}>
              Off
            </Option>
            {session?.subtitle_tracks.map((track) => (
              <Option key={track.index} checked={track.index === subtitle} onSelect={() => props.onSubtitle(track.index)}>
                {track.external ? (languageName(track.language) ?? track.title) : trackLabel(track, `Track ${track.index}`)}
                {track.forced && <span className="text-xs text-muted-foreground"> · forced</span>}
              </Option>
            ))}
          </Group>
          {props.onFind && (
            <button type="button" className="-mt-4 rounded-md px-3 py-2.5 pl-10 text-left text-primary hover:bg-foreground/10" onClick={props.onFind}>
              Find subtitles…
            </button>
          )}

          <Group label="Subtitle size">
            {(Object.keys(subtitleSizes) as SubtitleSize[]).map((value) => (
              <Option key={value} checked={value === size} onSelect={() => props.onSize(value)}>
                {value[0]!.toUpperCase() + value.slice(1)}
              </Option>
            ))}
          </Group>

          {!props.audioOnly && (
            <Group label="Quality">
              {qualities.map((q) => (
                <Option key={q.label} checked={q.value === quality} onSelect={() => props.onQuality(q.value)}>
                  {q.label}
                </Option>
              ))}
            </Group>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
