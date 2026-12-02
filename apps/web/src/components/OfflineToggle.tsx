import { ArrowDownToLine, CircleCheck, TriangleAlert, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { keepOffline, offlinePrefs, offlineSupported, removeOffline, rootProgress, setOfflinePrefs } from '@/lib/offline/actions'
import { catalog, type Quality, type Root, rootKey } from '@/lib/offline/catalog'

const QUALITIES: { value: Quality; label: string; help: string }[] = [
  { value: 'original', label: 'Original quality', help: 'The best picture; the most space.' },
  { value: '1080p', label: '1080p', help: 'Full HD, about 4 GB an hour.' },
  { value: '720p', label: '720p', help: 'HD, about 2 GB an hour: most titles on a small disk.' },
]

/**
 * "Keep offline": downloads a title or playlist to this device, to play without a network. Kept,
 * it says how far it is, and its menu removes it. Videos ask their quality once (Settings changes it).
 */
export default function OfflineToggle({ server, kind, id, title, video }: { server: string; kind: Root['kind']; id: number; title: string; video: boolean }) {
  const { roots } = catalog.use()
  const prefs = offlinePrefs.use()
  const [asking, setAsking] = useState(false)
  if (!offlineSupported()) return null
  const key = rootKey(server, kind, id)
  const root = roots.find((r) => r.key === key)
  const keep = (quality: Quality) => void keepOffline(server, kind, id, title, quality)

  if (!root)
    return (
      <>
        <Button size="lg" variant="secondary" onClick={() => (video && !prefs.quality ? setAsking(true) : keep(prefs.quality ?? 'original'))}>
          <ArrowDownToLine /> Keep offline
        </Button>
        <Dialog open={asking} onOpenChange={setAsking}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Quality on this device</DialogTitle>
              <DialogDescription>Videos kept offline download in this quality. You can change it in Settings.</DialogDescription>
            </DialogHeader>
            <ul className="flex flex-col gap-1">
              {QUALITIES.map((q, i) => (
                <li key={q.value}>
                  <Button
                    variant="ghost"
                    autoFocus={i === 0}
                    className="h-auto w-full flex-col items-start gap-0.5 px-4 py-3 text-left"
                    onClick={() => {
                      setOfflinePrefs({ quality: q.value })
                      setAsking(false)
                      keep(q.value)
                    }}
                  >
                    <span className="font-medium">{q.label}</span>
                    <span className="text-sm text-muted-foreground">{q.help}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </DialogContent>
        </Dialog>
      </>
    )

  const { ready, total, failed } = rootProgress(key)
  const done = total > 0 && ready === total
  const problem = root.error ?? failed
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="lg" variant="secondary" aria-label={`Offline: ${done ? 'on this device' : `${ready} of ${total} ready`}`}>
          {done ? <CircleCheck className="text-success" /> : problem ? <TriangleAlert className="text-warning" /> : <ArrowDownToLine className="animate-pulse" />}
          {done ? 'Offline' : total ? `Offline · ${ready}/${total}` : 'Preparing…'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        {problem && <p className="px-2 py-1.5 text-sm text-warning">{problem}</p>}
        <DropdownMenuItem onSelect={() => void removeOffline(key)}>
          <Trash2 /> Remove from this device
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
