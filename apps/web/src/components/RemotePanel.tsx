import { formatDuration } from '@lithium/core'
import { ArrowDownToLine, ChevronLeft, Laptop, Monitor, Pause, Play, SkipBack, SkipForward, Tv } from 'lucide-react'
import { type CSSProperties, useEffect, useState } from 'react'
import { toast } from 'sonner'
import Scrubber from '@/components/player/Scrubber'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import type { AppCommand } from '@/lib/agentControl'
import { ServerImg } from '@/lib/image'
import { useNav } from '@/lib/nav'
import { command, movers, type OpenApp, otherApps, playingOf, positionNow, remotePanel, sendHere, sendTo, tooOld, useFollowOtherApps } from '@/lib/remote'
import { cn } from '@/lib/utils'

const KIND_ICON = { tv: Tv, browser: Monitor, desktop: Laptop } as const
const kindOf = (app: OpenApp) => ((app.report as { platform?: string } | null)?.platform ?? 'desktop') as keyof typeof KIND_ICON

/** Says an answer that isn't ok (the other app couldn't do it, or didn't answer). */
const tell = (result: Promise<{ ok: boolean; message: string }>) =>
  void result.then((r) => !r.ok && toast.error(r.message || 'It didn’t work')).catch((e: Error) => toast.error(e.message))

/**
 * The Remote panel: this person's other open apps, what each plays, and its controls; "Send here"
 * and "Send to…" move playback between them. Mounted once (it also keeps the list live).
 */
export default function RemotePanel() {
  useFollowOtherApps()
  const { open, sending } = remotePanel.use()
  const apps = otherApps.use() ?? []
  const [chosen, setChosen] = useState<number | null>(null)
  const navigate = useNav()
  const move = movers((ref) => void navigate(`/title/${ref}?do=play`))
  const app = apps.find((a) => a.id === chosen) ?? null
  // The position moves on between reports.
  const [clock, setClock] = useState(() => Date.now())
  useEffect(() => {
    if (!open) return
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [open])
  const close = () => {
    remotePanel.set({ open: false })
    setChosen(null)
  }

  const title = sending ? 'Send to…' : app ? app.device : 'Your other apps'
  return (
    <Sheet open={open} onOpenChange={(next) => !next && close()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 bg-surface p-0 sm:max-w-sm">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          {app && !sending && (
            <Button variant="ghost" size="icon" aria-label="All your apps" onClick={() => setChosen(null)}>
              <ChevronLeft className="size-5" />
            </Button>
          )}
          <SheetTitle className="truncate">{title}</SheetTitle>
        </div>
        <SheetDescription className="sr-only">{sending ? 'Choose the app to play this on.' : 'See what your other apps play and control them.'}</SheetDescription>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {!apps.length ? (
            <p className="px-2 py-6 text-sm text-muted-foreground">No other app is open. Open Lithium on another computer, browser or TV with your account to control it from here.</p>
          ) : app && !sending ? (
            <Controls app={app} clock={clock} onSendHere={() => tell(sendHere(app, move).then((r) => (r.ok && close(), r)))} />
          ) : (
            <ul className="flex flex-col gap-1">
              {apps.map((a, index) => (
                <li key={a.id}>
                  <AppRow
                    app={a}
                    clock={clock}
                    first={index === 0}
                    onChoose={() => (sending ? tell(sendTo(a, move).then((r) => (r.ok && close(), r))) : setChosen(a.id))}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function AppRow({ app, clock, first, onChoose }: { app: OpenApp; clock: number; first: boolean; onChoose: () => void }) {
  const playing = playingOf(app)
  const Icon = KIND_ICON[kindOf(app)] ?? Laptop
  const line = tooOld(app) ? 'Update this app to control it' : playing ? `${playing.paused ? 'Paused' : 'Playing'} · ${playing.title}` : 'Nothing playing'
  return (
    <button
      type="button"
      data-arrival={first || undefined}
      disabled={tooOld(app)}
      className="flex w-full items-center gap-3 rounded-lg p-2 text-left outline-none hover:bg-foreground/5 focus-visible:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      onClick={onChoose}
    >
      <span className="flex size-12 flex-none items-center justify-center overflow-hidden rounded-md bg-surface-raised">
        {playing?.poster ? <ServerImg src={playing.poster} width={48} alt="" className="size-full object-cover" /> : <Icon className="size-5 text-muted-foreground" aria-hidden />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-medium">
          <Icon className="size-3.5 flex-none text-muted-foreground" aria-hidden />
          <span className="truncate">{app.device}</span>
        </span>
        <span className="block truncate text-sm text-muted-foreground">{line}</span>
        {playing && playing.duration > 0 && (
          <span className="mt-1 block h-1 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
            <span className="block h-full bg-primary" style={{ width: `${Math.min(100, (positionNow(playing, clock) / playing.duration) * 100)}%` }} />
          </span>
        )}
      </span>
    </button>
  )
}

function Controls({ app, clock, onSendHere }: { app: OpenApp; clock: number; onSendHere: () => void }) {
  const playing = playingOf(app)
  const send = (body: AppCommand) => tell(command(app.id, body))
  if (!playing) return <p className="px-2 py-6 text-sm text-muted-foreground">Nothing is playing on {app.device}.</p>
  const position = positionNow(playing, clock)
  return (
    <div className="flex flex-col gap-5 p-2">
      <div className="flex items-center gap-3">
        <span className={cn('flex-none overflow-hidden rounded-md bg-surface-raised', playing.kind === 'music' ? 'size-20' : 'h-24 w-16')}>
          {playing.poster && <ServerImg src={playing.poster} width={96} alt="" className="size-full object-cover" />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-lg font-medium">{playing.title}</span>
          {playing.subtitle && <span className="block truncate text-sm text-muted-foreground">{playing.subtitle}</span>}
        </span>
      </div>
      {playing.can?.seek && (
        <div className="flex items-center gap-3 text-sm text-muted-foreground tabular-nums">
          <span>{formatDuration(position)}</span>
          <div className="min-w-0 flex-1">
            <Scrubber position={position} duration={playing.duration} buffered={[]} onSeek={(seconds) => send({ type: 'player', command: 'seek', position: Math.max(0, seconds) })} />
          </div>
          <span>{formatDuration(playing.duration)}</span>
        </div>
      )}
      <div className="flex items-center justify-center gap-3">
        <Button variant="ghost" size="icon" aria-label="Previous" onClick={() => send({ type: 'player', command: 'previous' })}>
          <SkipBack className="size-5" />
        </Button>
        <Button data-arrival size="icon" className="size-12 rounded-full" aria-label={playing.paused ? 'Play' : 'Pause'} onClick={() => send({ type: 'player', command: 'toggle' })}>
          {playing.paused ? <Play className="size-5 fill-current" /> : <Pause className="size-5 fill-current" />}
        </Button>
        <Button variant="ghost" size="icon" aria-label="Next" disabled={!playing.can?.next} onClick={() => send({ type: 'player', command: 'next' })}>
          <SkipForward className="size-5" />
        </Button>
      </div>
      <label className="flex items-center gap-3 text-sm text-muted-foreground">
        Volume
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          defaultValue={playing.volume}
          key={playing.volume}
          aria-valuetext={`${Math.round(playing.volume * 100)}%`}
          aria-keyshortcuts="Enter"
          aria-description="Press OK to change"
          className="player-range player-volume flex-1"
          style={{ '--fill': `${playing.volume * 100}%` } as CSSProperties}
          // Sent once let go (or per arrow press), not at every step of a drag.
          onPointerUp={(e) => send({ type: 'player', command: 'volume', level: Number(e.currentTarget.value) })}
          onKeyUp={(e) => /^(Arrow|Home|End|Page)/.test(e.key) && send({ type: 'player', command: 'volume', level: Number(e.currentTarget.value) })}
        />
      </label>
      <Button variant="secondary" onClick={onSendHere}>
        <ArrowDownToLine className="size-4" />
        Send here
      </Button>
    </div>
  )
}
