import type { Schemas } from '@lithium/api-client'
import { NUDGE_MS, offsetLabel, qualities, SUBTITLE_SIZES, type SubtitleSize, subtitleLabel, timingSource, trackLabel } from '@lithium/core'
import { Check } from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useDragToClose } from '@/hooks/useSwipe'
import type { useSubtitleTiming } from '@/lib/subtitleTiming'
import { cn } from '@/lib/utils'

export const subtitleSizes: Record<SubtitleSize, string> = { small: '1em', medium: '1.35em', large: '1.8em' }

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
  /** The shown subtitle's timing; absent without one (none shown, or a copy on this device). */
  timing?: ReturnType<typeof useSubtitleTiming>
  /** Opens subtitle search; absent where search isn't offered. */
  onFind?: () => void
  /** Translates the shown subtitles (or the first text ones) into the person's language; absent where none is missing or no assistant. */
  translate?: { language: string; busy: boolean; run: () => void }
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
  const panel = useRef<HTMLDivElement>(null)
  // A swipe right closes it (touch); the list still scrolls up and down.
  const dragToClose = useDragToClose(panel, () => props.onOpenChange(false), 'right')
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent ref={panel} side="right" closeButton={false} className="w-full touch-pan-y gap-0 overflow-y-auto sm:max-w-sm" onCloseAutoFocus={onCloseAutoFocus} {...dragToClose}>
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
                {subtitleLabel(track)}
                {track.forced && <span className="text-xs text-muted-foreground"> · forced</span>}
              </Option>
            ))}
          </Group>
          {props.onFind && (
            <button type="button" className="-mt-4 rounded-md px-3 py-2.5 pl-10 text-left text-primary hover:bg-foreground/10" onClick={props.onFind}>
              Find subtitles…
            </button>
          )}
          {props.translate && (
            <button type="button" disabled={props.translate.busy} className="-mt-5 rounded-md px-3 py-2.5 pl-10 text-left text-primary hover:bg-foreground/10 disabled:text-muted-foreground" onClick={props.translate.run}>
              {props.translate.busy ? `Translating to ${props.translate.language}…` : `Translate to ${props.translate.language}…`}
            </button>
          )}

          {props.timing && <TimingControls timing={props.timing} />}

          <Group label="Subtitle size">
            {SUBTITLE_SIZES.map((value) => (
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

/** Earlier / later by 0.1 s, the value and where it comes from, Sync to voices, Reset. */
function TimingControls({ timing }: { timing: ReturnType<typeof useSubtitleTiming> }) {
  const offset = timing.timing?.offset_ms ?? 0
  const source = timingSource(timing.timing?.source ?? null)
  const button = 'rounded-md px-3 py-2.5 transition-colors hover:bg-foreground/10 focus-visible:bg-surface-raised disabled:opacity-50'
  return (
    <section className="flex flex-col gap-1" aria-labelledby="subtitle-timing">
      <h3 id="subtitle-timing" className="px-3 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Subtitle timing
      </h3>
      <div className="flex items-center gap-1">
        <button type="button" className={cn(button, 'tabular-nums')} aria-label="Subtitles 0.1 s earlier" onClick={() => timing.nudge(-NUDGE_MS)}>
          −0.1 s
        </button>
        <p className="flex-1 text-center" aria-live="polite">
          <span className="block text-lg font-medium tabular-nums">{offsetLabel(offset)}</span>
          <span className="block text-xs text-muted-foreground">{timing.syncing ? 'Syncing to the voices…' : source}</span>
        </p>
        <button type="button" className={cn(button, 'tabular-nums')} aria-label="Subtitles 0.1 s later" onClick={() => timing.nudge(NUDGE_MS)}>
          +0.1 s
        </button>
      </div>
      <div className="flex gap-1">
        <button type="button" className={cn(button, 'flex-1 text-primary')} disabled={timing.syncing} onClick={() => void timing.syncAgain()}>
          Sync to voices
        </button>
        <button type="button" className={cn(button, 'flex-1')} disabled={!timing.timing} onClick={timing.reset}>
          Reset
        </button>
      </div>
    </section>
  )
}
