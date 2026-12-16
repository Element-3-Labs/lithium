import type { Schemas } from '@lithium/api-client'
import { dataFolderHint, formatBytes, storagePartLabel, unwrap } from '@lithium/core'
import { Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { BarList, LiveRow, Panel } from '@/components/overview/charts'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { copyText } from '@/lib/clipboard'
import { api } from '@/lib/connection'
import { Link } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'

const OS: Record<string, string> = { macos: 'macOS', linux: 'Linux', windows: 'Windows' }

/** A value people may need to paste somewhere (a path, an address): selectable, with a Copy button. */
function Copyable({ text, label }: { text: string; label: string }) {
  const field = useRef<HTMLInputElement>(null)
  return (
    <div className="flex items-center gap-2">
      <input ref={field} readOnly value={text} aria-label={label} className="min-w-0 flex-1 truncate rounded-md bg-surface-raised px-3 py-2 font-mono text-sm" onFocus={(e) => e.currentTarget.select()} />
      <Button variant="secondary" size="sm" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void copyText(text, field.current).then((ok) => (ok ? toast('Copied.') : toast('Press Ctrl+C (or ⌘C) to copy it.')))}>
        <Copy /> Copy
      </Button>
    </div>
  )
}

/** The overview's System tab: where the server keeps its data, how it was started, FFmpeg, and its addresses. */
export default function ServerAbout() {
  const key = useServerKey()
  const [about, setAbout] = useState<Schemas['ServerAbout'] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    unwrap(api().GET('/api/v1/stats/server')).then(setAbout, (e: Error) => setError(e.message))
  }, [])
  if (error)
    return (
      <p className="text-danger" role="alert">
        {error}
      </p>
    )
  // Walking the data folder takes a moment the first time: the four panels' shapes meanwhile.
  if (!about)
    return (
      <div className="grid gap-4 @2xl:grid-cols-2" aria-busy="true" aria-label="Loading about this server">
        {['h-80', 'h-80', 'h-96', 'h-72'].map((height, i) => (
          <Skeleton key={i} className={`${height} rounded-xl`} />
        ))}
      </div>
    )
  const { setup, storage, conversion, addresses } = about
  const used = storage.parts.reduce((n, p) => n + p.bytes, 0)
  const { encoders } = conversion
  return (
    <section aria-label="About this server" className="grid gap-4 @2xl:grid-cols-2">
      <Panel title="Data folder" note={storage.free_bytes != null ? `${formatBytes(used)} · ${formatBytes(storage.free_bytes)} free on its disk` : formatBytes(used)}>
        <Copyable text={setup.data_dir} label="Data folder" />
        <p className="text-sm text-muted-foreground">{dataFolderHint(setup.data_dir_source, setup.config_file)}</p>
        <BarList rows={storage.parts.map((p) => ({ label: storagePartLabel(p.name), count: p.bytes }))} format={formatBytes} />
      </Panel>

      <Panel title="Setup">
        <dl className="-my-2.5 flex flex-col">
          <LiveRow label="Version" value={`v${setup.version}`} />
          <LiveRow label="System" value={OS[setup.os] ?? setup.os} detail={setup.arch} />
          <LiveRow label="Listening on" value={setup.listen} detail={setup.listen.startsWith('127.') ? 'this computer only' : undefined} />
          <LiveRow label="Config file" value={setup.config_file ?? 'None, defaults'} />
          <LiveRow label="Log level" value={setup.log_level} />
          <LiveRow label="LAN discovery" value={setup.discovery ? 'On' : 'Off'} />
        </dl>
      </Panel>

      <Panel title="Playback conversion">
        <dl className="-my-2.5 flex flex-col">
          <LiveRow label="FFmpeg" value={conversion.ffmpeg_version?.replace(/^ffmpeg version /, '').split(' ')[0] ?? 'Not working'} detail={conversion.ffmpeg} />
          <LiveRow label="ffprobe" value={conversion.ffprobe_works ? 'Working' : 'Not working'} detail={conversion.ffprobe} />
          <LiveRow label="Hardware acceleration" value={conversion.hardware_acceleration === 'auto' ? 'Auto' : 'Off'} />
          <LiveRow label="Video encoders" value={encoders.h264} detail={encoders.hevc ? `HEVC ${encoders.hevc}` : 'no HEVC'} />
          <LiveRow label="HDR to SDR" value={encoders.tonemap ? 'Available' : 'Washed-out colours'} detail={encoders.tonemap ? undefined : 'install an FFmpeg with zimg'} />
          <LiveRow label="Burned-in subtitles" value={encoders.text_subtitles ? 'Available' : 'Not available'} />
          <LiveRow label="Simultaneous conversions" value={String(conversion.max_transcodes)} />
        </dl>
      </Panel>

      <Panel title="Addresses">
        {addresses.local.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">Apps on your network reach the server at</p>
            {addresses.local.map((url) => (
              <Copyable key={url} text={url} label={`Address ${url}`} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{setup.listen.startsWith('127.') ? 'It listens on this computer only: other devices can’t reach it on the network.' : 'This computer has no network address right now.'}</p>
        )}
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">Server ID</p>
          <Copyable text={addresses.server_id} label="Server ID" />
        </div>
        <p className="text-sm text-muted-foreground">
          Remote access is {addresses.remote_enabled ? 'on' : 'off'}.{' '}
          <Link to={serverPath(key, '/settings/server')} className="underline">
            Change it
          </Link>
        </p>
      </Panel>
    </section>
  )
}
