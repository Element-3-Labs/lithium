import { currentEntry, type Queue } from './queue'

/** The kinds a radio by sound starts from: their songs' average sound. */
export const SOUND_KINDS = ['artist', 'album', 'track']

/**
 * Where a sonic path to song `to` on `server` starts: the song playing, when it's another song on
 * the same server; otherwise what to tell the person.
 */
export function pathStart(state: Queue | null, server: string, to: number): { from: number } | { problem: string } {
  const now = currentEntry(state)
  if (!now || now.item.kind !== 'track') return { problem: 'Play a song first: the path starts from it.' }
  if (now.server !== server) return { problem: 'Play a song from the same server first: the path starts from it.' }
  if (now.item.id === to) return { problem: 'That song is playing already: pick another one to go to.' }
  return { from: now.item.id }
}
