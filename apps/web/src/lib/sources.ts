import type { Schemas } from '@lithium/api-client'
import { formatBytes } from '@lithium/core'
import { mergeTitles, type Source } from './titles'

type Item = Schemas['Item']

/** One "Continue watching" entry per title across servers: the most recently played copy, most recent first. */
export function continueRows<T extends Item>(sources: Source<T>[]): Source<T>[] {
  const played = (s: Source<T>) => s.item.last_played_at ?? ''
  return mergeTitles(sources)
    .map((group) => group.reduce((best, s) => (played(s) > played(best) ? s : best)))
    .sort((a, b) => played(b).localeCompare(played(a)))
}

/** `4K · HDR · 12 GB`: what tells copies of a title apart, from the first video stream and the file size. */
export function versionLabel(video: Pick<Schemas['VideoStream'], 'width' | 'height' | 'hdr'> | undefined, size: number | undefined): string {
  const width = video?.width ?? 0
  const height = video?.height ?? 0
  // Width too: scope films are 3840×1600 or 1920×800.
  const resolution = width >= 3200 || height >= 2000 ? '4K' : width >= 1800 || height >= 1000 ? '1080p' : width >= 1200 || height >= 700 ? '720p' : height > 0 ? `${height}p` : null
  return [resolution, video?.hdr ? 'HDR' : null, size ? formatBytes(size) : null].filter(Boolean).join(' · ')
}
