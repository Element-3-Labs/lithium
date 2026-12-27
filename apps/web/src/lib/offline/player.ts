import type { Schemas } from '@lithium/api-client'
import { loadCatalog, readyLeaf } from './catalog'
import { offlineStore } from './store'
import { fileOf, subtitleOf } from './sync'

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

let known: Promise<unknown> | null = null
/**
 * The catalog read, or 2 s gone (once per start): an iPhone's web view sometimes never opens its database,
 * and the song would wait for it for ever. Read later, it counts from then on.
 */
const catalogKnown = () => (known ??= Promise.race([loadCatalog(), new Promise((resolve) => setTimeout(resolve, 2000))]))

/** A playback session for item `itemId` of `server` from its copy on this device, or null when it has none. */
export async function localSession(server: string, itemId: number): Promise<Schemas['PlaybackSession'] | null> {
  // The catalog may not be read yet (the app just started): asked before the server is.
  if (offlineStore()) await catalogKnown()
  const leaf = readyLeaf(server, itemId)
  // Only a whole copy: one cut short (or gone) plays from the server, and the next sync fetches it again.
  const url = leaf ? await offlineStore()?.url(fileOf(leaf), leaf.item.size, typeOf(leaf.item)) : null
  if (!url || !leaf) return null
  // Its audio languages (switched in the file where the web view can) and the subtitles that are whole.
  const audio_tracks = (leaf.item.audio_tracks ?? []).map((t, index) => ({ index, default: index === 0, language: t.language, title: t.title, name: t.title ?? t.language ?? `Track ${index + 1}` }))
  const subtitle_tracks = []
  for (const [index, s] of (leaf.item.subtitles ?? []).entries()) {
    const at = await offlineStore()?.url(subtitleOf(leaf, s), s.size, 'text/vtt')
    if (at) subtitle_tracks.push({ index, default: false, external: true, forced: s.forced, image: false, language: s.language, title: s.title, url: at })
  }
  return { session_id: LOCAL_SESSION, method: 'direct', url, start: 0, duration: null, audio_stream: audio_tracks.length ? 0 : null, audio_tracks, subtitle_tracks, reasons: ['Played from this device.'] }
}

/** An item's details from the snapshot this device keeps, for the player when the server can't be reached. */
export function snapshotDetail(server: string, itemId: number): Schemas['ItemDetail'] | null {
  const leaf = readyLeaf(server, itemId)
  if (!leaf) return null
  // shortcut: an offline song's equalizer has only its own genres; the snapshot would need its album's and artist's to fall back on them.
  return { ...leaf.item, files: [], credits: [], local_files: { poster: null, backdrop: null }, match_notes: [], match_checked: false, family_genres: [] }
}
