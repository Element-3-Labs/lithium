import type { Schemas } from '@lithium/api-client'
import { streamInfoRows, unwrap } from '@lithium/core'
import { Fragment, useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, entry } from '@/lib/servers'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  session: Schemas['PlaybackSession'] | null
  server: string | null
  /** The library file playing; downloads have none, so no source details. */
  fileId?: number
  size?: number
  quality: string
  onCloseAutoFocus: (event: Event) => void
}

/** How this plays: the server's method and reasons, the source file's streams, and the server. */
export default function StreamInfo({ open, onOpenChange, session, server, fileId, size, quality, onCloseAutoFocus }: Props) {
  const [info, setInfo] = useState<Schemas['MediaInfo'] | null>(null)

  useEffect(() => {
    if (!open || fileId == null) return
    let live = true
    unwrap(api(server).GET('/api/v1/files/{id}/info', { params: { path: { id: fileId } } })).then(
      (found) => live && setInfo(found),
      () => {},
    )
    return () => {
      live = false
    }
  }, [open, fileId, server])

  const rows = streamInfoRows(session, info, { quality, server: entry(server)?.name, size })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-8 sm:max-w-lg" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle className="text-xl">Stream info</DialogTitle>
          <DialogDescription className="sr-only">How this is playing</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[7rem_1fr] gap-x-6 gap-y-2.5 text-sm">
          {rows.map(([label, value]) => (
            <Fragment key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{value}</dd>
            </Fragment>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}
