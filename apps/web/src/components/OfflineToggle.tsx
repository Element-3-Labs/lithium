import { formatEta } from '@lithium/core'
import { ArrowDownToLine, CircleCheck, Languages, LoaderCircle, TriangleAlert, Trash2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import type { MenuAction } from '@/components/ItemMenu'
import OfflineChoicesDialog from '@/components/OfflineChoicesDialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { keepOffline, offlinePrefs, offlineSupported, removeOffline, rootProgress, setOfflinePrefs } from '@/lib/offline/actions'
import { catalog, type Quality, type Root, rootKey, saveRoot, type VideoChoices } from '@/lib/offline/catalog'
import { syncOffline } from '@/lib/offline/sync'
import { track } from '@/lib/progress'

const QUALITIES: { value: Quality; label: string; help: string }[] = [
  { value: 'original', label: 'Original quality', help: 'The best picture; the most space.' },
  { value: '1080p', label: '1080p', help: 'Full HD, about 4 GB an hour.' },
  { value: '720p', label: '720p', help: 'HD, about 2 GB an hour: most titles on a small disk.' },
]

/**
 * "Keep offline": downloads a title or playlist to this device, to play without a network. Kept,
 * it says how far it is, and its menu removes it. A movie, show or season first asks its languages,
 * subtitles and quality; a playlist of videos asks its quality once (Settings changes it).
 */
export default function OfflineToggle(props: OfflineProps) {
  const { button, dialogs } = useOfflineToggle(props)
  return (
    <>
      {button}
      {dialogs}
    </>
  )
}

type OfflineProps = { server: string; kind: Root['kind']; id: number; title: string; video: boolean }

/**
 * "Keep offline" as a button (with its menu once kept) and as items of a "⋯" menu (phones), with
 * the dialogs either opens: render `dialogs` with whichever is shown.
 */
export function useOfflineToggle({ server, kind, id, title, video }: OfflineProps): { button: ReactNode; actions: MenuAction[]; dialogs: ReactNode } {
  const { roots, leaves } = catalog.use()
  const prefs = offlinePrefs.use()
  const [asking, setAsking] = useState(false)
  const [choosing, setChoosing] = useState(false)
  if (!offlineSupported()) return { button: null, actions: [], dialogs: null }
  const key = rootKey(server, kind, id)
  const root = roots.find((r) => r.key === key)
  const keep = (quality: Quality) => void keepOffline(server, kind, id, title, quality)
  // A title's videos: their languages, subtitles and quality, remembered for the next one.
  const chosen = (quality: Quality, choices: VideoChoices) => {
    setOfflinePrefs({ quality, choices })
    setChoosing(false)
    if (root) {
      void saveRoot({ ...root, quality, choices }).then(() => syncOffline())
    } else void keepOffline(server, kind, id, title, quality, choices)
  }
  const choicesDialog = video && kind === 'item' && (
    <OfflineChoicesDialog
      open={choosing}
      onOpenChange={setChoosing}
      server={server}
      id={id}
      title={title}
      quality={root?.quality ?? prefs.quality ?? 'original'}
      choices={root ? (root.choices ?? null) : null}
      action={root ? 'Save' : 'Keep offline'}
      onConfirm={chosen}
    />
  )

  if (!root) {
    const start = () => (video && kind === 'item' ? setChoosing(true) : video && !prefs.quality ? setAsking(true) : keep(prefs.quality ?? 'original'))
    return {
      button: (
        <Button size="lg" variant="secondary" onClick={start}>
          <ArrowDownToLine /> Keep offline
        </Button>
      ),
      actions: [{ label: 'Keep offline', icon: ArrowDownToLine, onSelect: start, group: true }],
      dialogs: (
      <>
        {choicesDialog}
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
      ),
    }
  }

  const { ready, total, failed, bytes, size } = rootProgress(key)
  const done = total > 0 && ready === total
  const problem = root.error ?? failed
  // Time left: from the bytes still to come, or, while the server still makes its copies, from
  // how far they are (each counts as a thousand steps).
  const preparing = leaves.filter((l) => l.roots.includes(key) && l.state === 'preparing')
  const downloadEta = track(`offline-button:${key}:bytes`, done ? 0 : size - bytes)?.eta
  const prepareEta = track(`offline-button:${key}:copies`, Math.round(preparing.reduce((sum, l) => sum + 1 - (l.progress ?? 0), 0) * 1000))?.eta
  const eta = preparing.length && !bytes ? prepareEta : downloadEta
  const left = eta != null ? ` · ${formatEta(eta)}` : ''
  const state = done ? 'Offline' : total && !(preparing.length && !bytes) ? `Offline · ${ready}/${total}${left}` : `Preparing…${left}`
  const actions: MenuAction[] = [
    { label: problem ? `${state}: ${problem}` : state, icon: done ? CircleCheck : problem ? TriangleAlert : LoaderCircle, onSelect: () => {}, group: true, disabled: true },
    ...(choicesDialog ? [{ label: 'Change offline languages…', icon: Languages, onSelect: () => setChoosing(true) }] : []),
    { label: 'Remove from this device', icon: Trash2, onSelect: () => void removeOffline(key) },
  ]
  return {
    actions,
    dialogs: choicesDialog,
    button: (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="lg" variant="secondary" className="min-w-0" aria-label={`Offline: ${done ? 'on this device' : `${ready} of ${total} ready${left}`}`}>
          {done ? (
            <CircleCheck className="text-success" />
          ) : problem ? (
            <TriangleAlert className="text-warning" />
          ) : (
            <LoaderCircle className="animate-spin text-primary motion-reduce:animate-none" aria-hidden />
          )}
          <span className="truncate">{state}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-72">
        {problem && <p className="px-2 py-1.5 text-sm text-warning">{problem}</p>}
        {choicesDialog && (
          <DropdownMenuItem onSelect={() => setChoosing(true)}>
            <Languages /> Change languages…
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => void removeOffline(key)}>
          <Trash2 /> Remove from this device
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    ),
  }
}
