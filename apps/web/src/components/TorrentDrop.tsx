import { FileUp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { isImportable } from '@/lib/importFiles'
import { canImport, importDialog, openImport } from '@/lib/mediaImport'
import { useNav } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
import { activeKey, entry, inUse, isAdminOf, servers } from '@/lib/servers'
import { droppedTorrents, isTorrent } from '@/lib/torrentDrop'

/** The server a dropped torrent goes to: the one being administered, else the active one, else any the user runs. */
function target(): string | null {
  const here = location.pathname.match(/^\/server\/([^/]+)/)?.[1]
  const candidates = [here && decodeURIComponent(here), activeKey(), ...servers.get().filter(inUse).map((s) => s.key)]
  return candidates.find((key) => key && isAdminOf(entry(key))) ?? null
}

/**
 * Drop files anywhere: an overlay covers the window while they're dragged. `.torrent` files open the
 * Downloads page, which asks where they go before downloading; videos and music open "Import media"
 * (where it's offered). Admins only.
 */
export default function TorrentDrop() {
  const [shown, setShown] = useState(false)
  const nav = useNav()
  const navRef = useRef(nav)
  navRef.current = nav

  useEffect(() => {
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const over = (e: DragEvent) => {
      if (!files(e)) return
      // Always: a file dropped on the page must not replace the app.
      e.preventDefault()
      const ours = !!target()
      e.dataTransfer!.dropEffect = ours ? 'copy' : 'none'
      setShown(ours)
    }
    const leave = (e: DragEvent) => {
      // Leaving the window (no element to go to).
      if (!e.relatedTarget) setShown(false)
    }
    const hide = () => setShown(false)
    // Nothing in the app is draggable: a poster or link dragged out of the page must not look like a file drop.
    const start = (e: DragEvent) => e.preventDefault()
    const drop = (e: DragEvent) => {
      if (!files(e)) return
      e.preventDefault()
      setShown(false)
      const key = target()
      if (!key) return
      const torrents = [...e.dataTransfer!.files].filter(isTorrent)
      if (!torrents.length) {
        const dropped = [...e.dataTransfer!.files]
        if (canImport() && dropped.some((f) => isImportable(f.name))) return openImport(importDialog.get()?.server ?? key, importDialog.get()?.library, dropped)
        return void toast.error(canImport() ? 'Drop a .torrent file, videos or music.' : 'Drop a .torrent file.')
      }
      droppedTorrents.set((waiting) => [...waiting, ...torrents])
      navRef.current(serverPath(key, '/downloads'))
    }
    addEventListener('dragstart', start)
    addEventListener('dragover', over)
    addEventListener('dragleave', leave)
    addEventListener('dragend', hide)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('dragstart', start)
      removeEventListener('dragover', over)
      removeEventListener('dragleave', leave)
      removeEventListener('dragend', hide)
      removeEventListener('drop', drop)
    }
  }, [])

  if (!shown) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-[100] bg-background/85 p-4 backdrop-blur-sm" aria-hidden="true">
      <div className="flex h-full items-center justify-center rounded-2xl border-2 border-dashed border-primary">
        <p className="flex items-center gap-3 text-xl font-medium">
          <FileUp className="size-6 text-primary" /> {canImport() ? 'Drop media to import it, or .torrent files to download them' : 'Drop .torrent files to download them'}
        </p>
      </div>
    </div>
  )
}
