import type { Schemas } from '@lithium/api-client'
import { keptSource } from '@lithium/core'
import { readyLeaf } from './catalog'
import { offlineStore } from './store'
import { fileOf } from './sync'

/** A song's media type by its codec; videos kept are MP4 (copies, or originals the device plays). */
const AUDIO_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  aac: 'audio/mp4',
  alac: 'audio/mp4',
  opus: 'audio/ogg',
  vorbis: 'audio/ogg',
  pcm_s16le: 'audio/wav',
  pcm_s24le: 'audio/wav',
}
const typeOf = (item: { kind: string; audio_codec?: string | null }) =>
  item.kind === 'track' ? (AUDIO_TYPES[item.audio_codec ?? ''] ?? '') : 'video/mp4'

/** The session id of a copy played from this device (no session on the server). */
export const LOCAL_SESSION = 'local'

/**
 * A playback session for item `itemId` of `server` from its copy on this device, or null when it
 * has none, or when its copy is a conversion and the server (`online`) has the better original.
 */
export async function localSession(server: string, itemId: number, online = navigator.onLine): Promise<Schemas['PlaybackSession'] | null> {
  const leaf = readyLeaf(server, itemId)
  if (leaf && keptSource(!!leaf.item.copy, online) === 'server') return null
  // Only a whole copy: one cut short (or gone) plays from the server, and the next sync fetches it again.
  const url = leaf ? await offlineStore()?.url(fileOf(leaf), leaf.item.size, typeOf(leaf.item)) : null
  if (!url) return null
  return { session_id: LOCAL_SESSION, method: 'direct', url, start: 0, duration: null, audio_stream: null, audio_tracks: [], subtitle_tracks: [], reasons: ['Played from this device.'] }
}

/** An item's details from the snapshot this device keeps, for the player when the server can't be reached. */
export function snapshotDetail(server: string, itemId: number): Schemas['ItemDetail'] | null {
  const leaf = readyLeaf(server, itemId)
  if (!leaf) return null
  // shortcut: an offline song's equalizer has only its own genres; the snapshot would need its album's and artist's to fall back on them.
  return { ...leaf.item, files: [], credits: [], local_files: { poster: null, backdrop: null }, match_notes: [], match_checked: false, family_genres: [] }
}
