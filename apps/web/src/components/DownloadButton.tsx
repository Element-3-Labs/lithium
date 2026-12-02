import { Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { canDownload, download, type DownloadLink, downloadLabel, downloadLink } from '@/lib/mediaDownloads'

/** "Download" on a title page, with the size; nothing for people who can't download. */
/** `can`: the item's own `can_download` (its library may turn downloads off). */
export default function DownloadButton({ server, itemId, can }: { server: string; itemId: number; can: boolean }) {
  const allowed = canDownload(server) && can
  const [link, setLink] = useState<DownloadLink | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!allowed) return
    let live = true
    // Asked once for the size and file count; a fresh link is asked on press (they expire).
    void downloadLink(server, itemId).then(
      (found) => live && setLink(found),
      () => live && setLink(null),
    )
    return () => {
      live = false
    }
  }, [server, itemId, allowed])
  if (!allowed || !link) return null

  async function start() {
    setBusy(true)
    try {
      await download(server, itemId)
    } catch (e) {
      toast.error(`Couldn’t download: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button size="lg" variant="secondary" aria-busy={busy} onClick={() => void start()}>
      <Download /> {busy ? 'Starting…' : downloadLabel(link)}
    </Button>
  )
}
