import type { Schemas } from '@lithium/api-client'
import { formatBytes, languageName, unwrap } from '@lithium/core'
import { Fragment, useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, entry } from '@/lib/servers'
import { versionLabel } from '@/lib/sources'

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

const METHOD = { direct: 'Direct play', remux: 'Direct stream', transcode: 'Converting' } as const

const channels = (n: number | null | undefined) => (n == null ? null : ({ 1: 'Mono', 2: 'Stereo', 6: '5.1', 8: '7.1' } as Record<number, string>)[n] ?? `${n} channels`)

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

  const video = info?.video[0]
  const audio = info?.audio.find((a) => a.index === session?.audio_stream) ?? info?.audio[0]
  const rows: [string, string | null | undefined][] = [
    ['Playback', session ? METHOD[session.method] : null],
    ['Why', session?.reasons.join(' ')],
    ['Quality', quality],
    ['Server', entry(server)?.name],
    ['Container', info?.container.toUpperCase()],
    ['Video', video ? [video.codec.toUpperCase(), video.width && video.height ? `${video.width}×${video.height}` : null, versionLabel({ ...video, hdr: null }, undefined)].filter(Boolean).join(' · ') : null],
    ['HDR', video ? (video.hdr ?? 'No') : null],
    ['Audio', audio ? [audio.codec.toUpperCase(), channels(audio.channels), languageName(audio.language)].filter(Boolean).join(' · ') : null],
    ['Bitrate', info?.bitrate ? `${(info.bitrate / 1_000_000).toFixed(1)} Mb/s` : null],
    ['Size', size ? formatBytes(size) : null],
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-8 sm:max-w-lg" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle className="text-xl">Stream info</DialogTitle>
          <DialogDescription className="sr-only">How this is playing</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[7rem_1fr] gap-x-6 gap-y-2.5 text-sm">
          {rows
            .filter((row): row is [string, string] => !!row[1])
            .map(([label, value]) => (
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
