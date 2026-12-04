import { formatBytes, formatEta } from '@lithium/core'
import { ArrowDownToLine, Play, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTitle } from '@/lib/head'
import { offlineSupported, removeOffline, rootProgress } from '@/lib/offline/actions'
import { catalog, loadCatalog, type Root } from '@/lib/offline/catalog'
import { offlineStore } from '@/lib/offline/store'
import { syncOffline } from '@/lib/offline/sync'
import { Link } from '@/lib/nav'
import { track } from '@/lib/progress'
import { type Entry, playNow } from '@/lib/queue'

/** What a root's line says: ready, downloading, being prepared on the server, or its problem. */
function status(root: Root): string {
  const { ready, total, bytes, size, failed } = rootProgress(root.key)
  const preparing = catalog.get().leaves.filter((l) => l.roots.includes(root.key) && l.state === 'preparing')
  if (root.error && !total) return `Couldn’t sync: ${root.error}`
  if (!total) return 'Getting ready…'
  // How long the download and the server's preparing have left, at their pace so far.
  const eta = (task: string, left: number) => {
    const seconds = track(`offline:${root.key}:${task}`, left)?.eta
    return seconds == null ? '' : ` · ${formatEta(seconds)}`
  }
  if (ready === total) {
    eta('download', 0)
    eta('prepare', 0)
    return `On this device · ${total === 1 ? '1 title' : `${total} titles`} · ${formatBytes(size)}`
  }
  if (preparing.length && ready + preparing.length === total) {
    const progress = preparing.reduce((sum, l) => sum + (l.progress ?? 0), 0) / preparing.length
    return `Preparing on the server (${Math.round(progress * 100)}%) · ${ready} of ${total} ready${eta('prepare', Math.round((1 - progress) * 1000))}`
  }
  if (failed) return `${ready} of ${total} ready · ${failed}`
  return `Downloading · ${ready} of ${total} ready · ${formatBytes(bytes)} of ${formatBytes(size)}${eta('download', size - bytes)}`
}

/** Everything kept on this device to play without a network; works without the server. */
export default function Page() {
  useTitle('Offline · Lithium')
  const { loaded, roots, leaves } = catalog.use()
  const [usage, setUsage] = useState<{ used: number; free: number | null } | null>(null)
  const ready = leaves.filter((l) => l.state === 'ready').length
  useEffect(() => {
    void loadCatalog()
    void offlineStore()?.usage().then(setUsage, () => {})
  }, [ready, roots.length])

  if (!offlineSupported())
    return (
      <div className="rounded-xl bg-surface p-10">
        <h1 className="text-xl font-semibold">Offline isn’t available here</h1>
        <p className="mt-2 max-w-prose text-muted-foreground">This browser can’t keep files. Use the Lithium app, or a recent Chrome, Edge, Firefox or Safari.</p>
      </div>
    )

  /** The root's ready titles, as a queue: music plays in the bar, videos full screen. */
  const play = (root: Root) => {
    const entries: Entry[] = leaves
      .filter((l) => l.roots.includes(root.key) && l.state === 'ready')
      .map((l) => ({ key: `${l.server} ${l.item.id}`, server: l.server, item: l.item, album: l.item.album, albumId: l.item.album_id, artist: l.item.artist, artistId: l.item.artist_id }))
    playNow(entries)
  }
  const sorted = [...roots].sort((a, b) => a.title.localeCompare(b.title))

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Offline</h1>
          <p className="mt-2 text-muted-foreground">
            Titles kept on this device play without a network.
            {usage && ` ${formatBytes(usage.used)} used${usage.free != null ? ` · ${formatBytes(usage.free)} free` : ''}.`}
          </p>
        </div>
        {roots.length > 0 && (
          <Button variant="secondary" onClick={() => void syncOffline()}>
            <RefreshCw /> Sync now
          </Button>
        )}
      </header>

      {loaded && !roots.length && (
        <div className="rounded-xl bg-surface p-10">
          <h2 className="text-xl font-semibold">Nothing kept yet</h2>
          <p className="mt-2 max-w-prose text-muted-foreground">
            On a movie, show, album or playlist, press <span className="inline-flex items-center gap-1 font-medium text-foreground"><ArrowDownToLine className="size-4" /> Keep offline</span>. It downloads to this device and plays without a network.
          </p>
        </div>
      )}

      <ul data-arrival className="flex flex-col gap-2">
        {sorted.map((root) => {
          const to = root.kind === 'playlist' ? `/playlists/${root.server}/${root.id}` : `/title/s-${root.server}-${root.id}`
          const { ready } = rootProgress(root.key)
          return (
            <li key={root.key} className="flex items-center gap-4 rounded-lg bg-surface px-5 py-4">
              <div className="min-w-0 flex-1">
                <Link to={to} className="block truncate font-medium hover:underline">
                  {root.title}
                </Link>
                <p className="truncate text-sm text-muted-foreground" aria-live="polite">
                  {status(root)}
                </p>
              </div>
              <Button size="icon" variant="ghost" aria-label={`Play ${root.title}`} disabled={!ready} onClick={() => play(root)}>
                <Play className="fill-current" />
              </Button>
              <Button size="icon" variant="ghost" aria-label={`Remove ${root.title} from this device`} onClick={() => void removeOffline(root.key).then(() => offlineStore()?.usage().then(setUsage, () => {}))}>
                <Trash2 />
              </Button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
