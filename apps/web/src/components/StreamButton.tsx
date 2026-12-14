import { unwrap } from '@lithium/core'
import { ChevronDown, Radio } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useLibraries } from '@/lib/libraries'
import { api, useAllServers } from '@/lib/servers'
import { versionLabel } from '@/lib/sources'
import { streamLine } from '@/lib/stream'
import type { Source } from '@/lib/titles'

/** The version of one copy: resolution, HDR and size of its first file; a stream's release. */
async function version({ server, item }: Source): Promise<string> {
  const detail = await unwrap(api(server).GET('/api/v1/items/{id}', { params: { path: { id: item.id } } }))
  const file = detail.files[0]
  // A streaming library's copy: its release (quality, seeders) or its check.
  if (!file) return detail.stream ? streamLine(detail.stream) : 'No file'
  const info = await unwrap(api(server).GET('/api/v1/files/{id}/info', { params: { path: { id: file.id } } })).catch(() => null)
  return versionLabel(info?.video[0], file.size)
}

const STATE_LINE: Record<string, string> = { pending: 'Checking sources…', unavailable: 'No release right now' }

/**
 * "Stream from…": one button for every streaming copy of a title, opening a menu of them (library,
 * then what it streams: quality and seeders, or its check). The main button only without a copy of
 * the person's own. A copy without a release (yet) is listed but can't be chosen.
 */
export default function StreamButton({ copies, primary, onPick }: { copies: Source[]; primary: boolean; onPick: (copy: Source) => void }) {
  const { libraries } = useLibraries()
  const servers = useAllServers()
  const [lines, setLines] = useState<Record<string, string>>({})
  if (!copies.length) return null
  const key = (c: Source) => `${c.server} ${c.item.id}`
  // What each copy streams, read when the menu opens (the release is in the item's detail).
  const load = (open: boolean) => {
    if (open) for (const copy of copies) void version(copy).then((line) => setLines((current) => ({ ...current, [key(copy)]: line })), () => {})
  }
  return (
    <DropdownMenu onOpenChange={load}>
      <DropdownMenuTrigger asChild>
        <Button size="lg" variant={primary ? 'default' : 'secondary'}>
          <Radio /> Stream from… <ChevronDown className="opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-72">
        {copies.map((copy) => {
          const library = libraries.find((l) => l.server === copy.server && l.id === copy.item.library_id)
          const server = servers.length > 1 ? servers.find((s) => s.key === copy.server)?.name : undefined
          const state = copy.item.stream_state ?? 'available'
          return (
            <DropdownMenuItem key={key(copy)} disabled={state !== 'available'} onSelect={() => onPick(copy)} className="items-start gap-3 py-2.5">
              <Radio className="mt-0.5 size-5" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{[library?.name ?? 'Streaming library', server].filter(Boolean).join(' · ')}</span>
                <span className="block truncate text-muted-foreground">{lines[key(copy)] ?? STATE_LINE[state] ?? 'Streams'}</span>
              </span>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
