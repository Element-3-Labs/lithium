import type { Schemas } from '@lithium/api-client'
import { plural } from '@lithium/core'

const SOURCES: Record<string, string> = {
  webdl: 'WEB-DL',
  webrip: 'WEBRip',
  bluray: 'Blu-ray',
  remux: 'Remux',
  hdtv: 'HDTV',
  dvd: 'DVD',
  sdtv: 'SDTV',
}

/** "1080p Blu-ray" for the server's `bluray-1080p`. */
export function qualityName(id: string): string {
  const [source = '', resolution] = id.split('-')
  return [resolution, SOURCES[source] ?? source].filter(Boolean).join(' ')
}

/** What a streaming library's title streams from, in a line: "Streams · 1080p WEB-DL · 40 seeders". */
export function streamLine(stream: Schemas['StreamInfo']): string {
  switch (stream.state) {
    case 'pending':
      return 'Checking sources…'
    case 'available':
      return ['Streams', stream.quality && qualityName(stream.quality), stream.seeders != null && plural(stream.seeders, 'seeder')].filter(Boolean).join(' · ')
    default:
      return 'No release right now'
  }
}

/** The player's words for a stream starting (`item.stream` events). */
export const STREAM_STEPS: Record<string, string> = {
  searching: 'Finding a source…',
  connecting: 'Connecting to peers…',
  buffering: 'Buffering…',
}
