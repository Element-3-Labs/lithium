import { formatDuration, unwrap } from '@lithium/core'
import { Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useLibraries } from '@/lib/libraries'
import { api, useAllServers } from '@/lib/servers'
import { versionLabel } from '@/lib/sources'
import { streamLine } from '@/lib/stream'
import type { Source } from '@/lib/titles'

/** The version of one source: resolution, HDR and size of its first file. */
export async function version({ server, item }: Source): Promise<string> {
  const detail = await unwrap(api(server).GET('/api/v1/items/{id}', { params: { path: { id: item.id } } }))
  const file = detail.files[0]
  // A streaming library's copy: its release (quality, seeders) or its check.
  if (!file) return detail.stream ? streamLine(detail.stream) : 'No file'
  const info = await unwrap(api(server).GET('/api/v1/files/{id}/info', { params: { path: { id: file.id } } })).catch(() => null)
  return versionLabel(info?.video[0], file.size)
}

/** Asks which copy of a title to play when several servers (or libraries) have it. Opens while `sources` is set. */
export default function SourcePicker({ sources, onPick, onClose }: { sources: Source[] | null; onPick: (source: Source) => void; onClose: () => void }) {
  const servers = useAllServers()
  const { libraries } = useLibraries()
  const [versions, setVersions] = useState<string[]>([])

  useEffect(() => {
    setVersions([])
    if (!sources) return
    let live = true
    sources.forEach((source, i) =>
      void version(source).then(
        (label) => live && setVersions((current) => Object.assign([...current], { [i]: label })),
        () => {},
      ),
    )
    return () => {
      live = false
    }
  }, [sources])

  return (
    <Dialog open={!!sources} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Play from</DialogTitle>
          <DialogDescription>{sources?.[0]?.item.title} is in more than one place.</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-2">
          {sources?.map((source, i) => {
            const { server, item } = source
            const where = [servers.find((s) => s.key === server)?.name, libraries.find((l) => l.server === server && l.id === item.library_id)?.name].filter(Boolean).join(' · ')
            const resume = item.position > 0 && !item.watched ? `Resume from ${formatDuration(item.position)}` : null
            return (
              <li key={`${server} ${item.id}`}>
                <button
                  type="button"
                  autoFocus={i === 0}
                  className="flex w-full items-center gap-4 rounded-lg bg-surface px-5 py-4 text-left transition-colors outline-none hover:bg-foreground/10 focus-visible:bg-surface-raised focus-visible:outline-3 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                  onClick={() => onPick(source)}
                >
                  <Play className="size-5 flex-none fill-current" />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">
                      {where || 'Unknown server'}
                      {versions[i] && <span className="text-muted-foreground"> — {versions[i]}</span>}
                    </span>
                    {resume && <span className="text-sm text-muted-foreground">{resume}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
