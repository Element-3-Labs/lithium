import { Laptop, Monitor, Tv, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { ServerImg } from '@/lib/image'
import { controlling, type OpenApp, otherApps, playingOf, positionNow, releaseControl, remotePanel, takeControl, tooOld, useFollowOtherApps } from '@/lib/remote'

const KIND_ICON = { tv: Tv, browser: Monitor, desktop: Laptop } as const
const kindOf = (app: OpenApp) => ((app.report as { platform?: string } | null)?.platform ?? 'desktop') as keyof typeof KIND_ICON

/**
 * The Remote panel: this person's other open apps and what each plays. Choosing one makes this
 * app's player bar and queue drive it. Mounted once (it also keeps the list live).
 */
export default function RemotePanel() {
  useFollowOtherApps()
  const { open } = remotePanel.use()
  const apps = otherApps.use() ?? []
  const held = controlling.use()
  // The position moves on between reports.
  const [clock, setClock] = useState(() => Date.now())
  useEffect(() => {
    if (!open) return
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [open])
  const close = () => remotePanel.set({ open: false })

  return (
    <Sheet open={open} onOpenChange={(next) => !next && close()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 bg-surface p-0 sm:max-w-sm">
        <div className="border-b border-border px-4 py-3">
          <SheetTitle>Your other apps</SheetTitle>
        </div>
        <SheetDescription className="sr-only">Choose an app: the player bar and queue here then control it.</SheetDescription>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {!apps.length ? (
            <p className="px-2 py-6 text-sm text-muted-foreground">No other app is open. Open Lithium on another computer, browser or TV with your account to control it from here.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {held && (
                <li>
                  <button
                    type="button"
                    data-arrival
                    className="flex w-full items-center gap-3 rounded-lg p-2 text-left outline-none hover:bg-foreground/5 focus-visible:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => (releaseControl(), close())}
                  >
                    <span className="flex size-12 flex-none items-center justify-center rounded-md bg-surface-raised">
                      <Undo2 className="size-5 text-muted-foreground" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">This app</span>
                      <span className="block truncate text-sm text-muted-foreground">Back to its own player</span>
                    </span>
                  </button>
                </li>
              )}
              {apps.map((a, index) => (
                <li key={a.id}>
                  <AppRow app={a} clock={clock} first={index === 0 && !held} controlled={a.id === held?.id} onChoose={() => takeControl(a)} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function AppRow({ app, clock, first, controlled, onChoose }: { app: OpenApp; clock: number; first: boolean; controlled: boolean; onChoose: () => void }) {
  const playing = playingOf(app)
  const Icon = KIND_ICON[kindOf(app)] ?? Laptop
  const state = tooOld(app) ? 'Update this app to control it' : playing ? `${playing.paused ? 'Paused' : 'Playing'} · ${playing.title}` : 'Nothing playing'
  const line = controlled ? `Controlling · ${state}` : state
  // Too old: still focusable (not `disabled`), so a remote or a screen reader reaches the reason.
  const old = tooOld(app)
  return (
    <button
      type="button"
      data-arrival={first || undefined}
      aria-disabled={old || undefined}
      aria-current={controlled || undefined}
      className="flex w-full items-center gap-3 rounded-lg p-2 text-left outline-none hover:bg-foreground/5 focus-visible:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring aria-disabled:opacity-60"
      onClick={old ? undefined : onChoose}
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
