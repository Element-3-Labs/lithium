import { Cast, Globe, Monitor, Tv } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { type CastItem, castTo, type Receiver, receivers } from '@/lib/cast'

type Options = { start?: number; audio_stream?: number | null; subtitle_stream?: number | null }

const KIND_ICONS = { tv: Tv, desktop: Monitor, browser: Globe }
const KIND_LABELS = { tv: 'TV', desktop: 'Desktop app', browser: 'Web browser' }

/**
 * "Play on…": shown when the household has another screen accepting casts. Picking one plays
 * `item` there, from what `options()` says (read when picked), and this device becomes the remote.
 */
export default function CastButton({ server, item, options, onCast, compact }: { server: string; item: CastItem; options: () => Options; onCast?: () => void; compact?: boolean }) {
  const [screens, setScreens] = useState<Receiver[]>([])
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState<number | null>(null)
  const refresh = () =>
    receivers(server).then(
      (list) => setScreens(list.filter((r) => !r.this_device)),
      () => setScreens([]),
    )
  useEffect(() => {
    void refresh()
  }, [server])

  if (!screens.length) return null

  async function pick(receiver: Receiver) {
    setSending(receiver.id)
    try {
      await castTo(server, receiver, item, options())
      setOpen(false)
      onCast?.()
    } catch (e) {
      toast.error(`Couldn’t play on ${receiver.name}: ${(e as Error).message}`)
      void refresh()
    } finally {
      setSending(null)
    }
  }

  return (
    <>
      {compact ? (
        <Button variant="ghost" size="icon-lg" aria-label="Play on another screen" onClick={() => (void refresh(), setOpen(true))}>
          <Cast className="size-5" />
        </Button>
      ) : (
        <Button size="lg" variant="secondary" onClick={() => (void refresh(), setOpen(true))}>
          <Cast /> Play on…
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Play on…</DialogTitle>
            <DialogDescription>{item.title} plays there, and you control it from here.</DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-1">
            {screens.map((receiver) => {
              const Icon = KIND_ICONS[receiver.kind]
              const playingIt = receiver.playing?.item_id === item.id
              return (
                <li key={receiver.id}>
                  <Button variant="ghost" className="h-auto w-full justify-start gap-4 px-4 py-3 text-left" disabled={sending !== null} onClick={() => void pick(receiver)}>
                    <Icon className="size-6 flex-none" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{receiver.name}</span>
                      <span className="block text-sm text-muted-foreground">{sending === receiver.id ? 'Starting…' : playingIt ? 'Playing this now' : KIND_LABELS[receiver.kind]}</span>
                    </span>
                  </Button>
                </li>
              )
            })}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  )
}
