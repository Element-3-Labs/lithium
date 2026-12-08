import type { Schemas } from '@lithium/api-client'
import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/servers'
import { cn } from '@/lib/utils'

type Lyrics = Schemas['Lyrics']

/** Where a song's lyrics stand: its own are being read, found, missing (none of its own), or LRCLIB had none / failed. */
export type LyricsStatus = 'checking' | 'found' | 'missing' | 'none' | 'failed'

/**
 * The song's lyrics from its server. With `download`, a song without lyrics of its own gets them
 * from LRCLIB through the server (which keeps them); `missing` then means it's looking.
 */
export function useLyrics(server: string | undefined, itemId: number | undefined, download: boolean): { lyrics: Lyrics | null; status: LyricsStatus } {
  const [lyrics, setLyrics] = useState<Lyrics | null>(null)
  const [status, setStatus] = useState<LyricsStatus>('checking')
  useEffect(() => {
    setLyrics(null)
    setStatus('checking')
    if (itemId == null) return
    let live = true
    api(server)
      .GET('/api/v1/items/{id}/lyrics', { params: { path: { id: itemId } } })
      .then(({ data, response }) => live && (data ? (setLyrics(data), setStatus('found')) : setStatus(response.status === 404 ? 'missing' : 'failed')))
      .catch(() => live && setStatus('failed'))
    return () => {
      live = false
    }
  }, [server, itemId])
  useEffect(() => {
    if (!download || status !== 'missing' || itemId == null) return
    let live = true
    api(server)
      .POST('/api/v1/items/{id}/lyrics', { params: { path: { id: itemId } } })
      .then(({ data, response }) => live && (data ? (setLyrics(data), setStatus('found')) : setStatus(response.status === 404 ? 'none' : 'failed')))
      .catch(() => live && setStatus('failed'))
    return () => {
      live = false
    }
  }, [download, status, server, itemId])
  return { lyrics, status }
}

/** What the Lyrics panel says while it has no words to show. */
export function lyricsNote(status: LyricsStatus): string {
  if (status === 'none') return 'No lyrics found for this song.'
  if (status === 'failed') return 'Lyrics can’t be fetched right now.'
  return 'Looking for lyrics…'
}

/** The synced line sung at `ms`: the last one started, or -1 before the first. */
export function currentLine(lines: { at_ms: number }[], ms: number): number {
  let found = -1
  for (const [index, line] of lines.entries()) {
    if (line.at_ms > ms) break
    found = index
  }
  return found
}

/**
 * The words: synced lines light up as they're sung and stay in view; tapping one plays from
 * there. Plain lyrics just scroll.
 */
export default function LyricsPanel({ lyrics, position, onSeek }: { lyrics: Lyrics; position: number; onSeek: (seconds: number) => void }) {
  const list = useRef<HTMLOListElement>(null)
  const lines = lyrics.synced ?? []
  const now = currentLine(lines, position * 1000)
  useEffect(() => {
    const box = list.current
    const line = box?.children[now] as HTMLElement | undefined
    if (!box || !line) return
    box.scrollTo({ top: line.offsetTop - box.clientHeight / 2 + line.clientHeight / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [now])
  if (!lines.length) return <p className="max-h-[50dvh] overflow-y-auto text-base leading-relaxed whitespace-pre-line">{lyrics.plain}</p>
  return (
    <ol ref={list} aria-label="Lyrics" className="relative flex max-h-[50dvh] flex-col overflow-y-auto">
      {lines.map((line, index) => (
        <li key={`${line.at_ms}-${index}`}>
          <button
            type="button"
            aria-current={index === now || undefined}
            className={cn('w-full rounded-md px-2 py-1.5 text-left text-lg font-medium transition-colors hover:text-foreground', index === now ? 'text-foreground' : 'text-muted-foreground/70', !line.text && 'min-h-9')}
            onClick={() => onSeek(line.at_ms / 1000)}
          >
            {line.text || <span className="sr-only">Instrumental</span>}
          </button>
        </li>
      ))}
    </ol>
  )
}
