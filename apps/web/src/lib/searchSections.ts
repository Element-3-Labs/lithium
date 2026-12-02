import type { Schemas } from '@lithium/api-client'
import type { Found } from '@/lib/discover/cache'
import { parseRef, type Source } from '@/lib/titles'

type Item = Schemas['Item']

/** A tile of "More titles": a provider title (flagged when a streaming library has it), or a streaming title the providers didn't return. */
export type MoreTile = { title: Found; stream?: 'stream' | 'checking' } | { group: Source[] }

/** `provider:id` keys of an item's ids (`thetvdb` as titles name it). */
const itemKeys = (item: Item) => Object.entries(item.external_ids ?? {}).map(([provider, id]) => `${provider === 'tvdb' ? 'thetvdb' : provider}:${id}`)
const foundKeys = (title: Found) => {
  const ref = parseRef(title.ref)
  const own = ref?.by === 'provider' ? [`${ref.provider}:${ref.id}`] : []
  return [...own, ...Object.entries(title.ids ?? {}).map(([provider, id]) => `${provider}:${id}`)]
}
const streamOf = (item: Item) => (item.stream_state === 'available' ? 'stream' : item.stream_state === 'pending' ? 'checking' : undefined)

/**
 * Search results, the person's own media first: library titles with a copy of their own, then the
 * providers' titles they don't own, flagged when a streaming library has them, then the streaming
 * titles the providers didn't return. No indexer is searched: flags come from the library results.
 */
export function searchSections(groups: Source[][], isStream: (s: Source) => boolean, found: Found[]): { own: Source[][]; more: MoreTile[] } {
  const own = groups.filter((g) => g.some((s) => !isStream(s)))
  const streams = groups.filter((g) => g.every(isStream))
  const owned = new Set(own.flatMap((g) => g.flatMap((s) => itemKeys(s.item).map((k) => `${s.item.kind} ${k}`))))
  const streamed = new Map<string, Source[]>(streams.flatMap((g) => g.flatMap((s) => itemKeys(s.item).map((k): [string, Source[]] => [`${s.item.kind} ${k}`, g]))))
  const used = new Set<Source[]>()
  const more: MoreTile[] = []
  for (const title of found) {
    const keys = foundKeys(title).map((k) => `${title.kind} ${k}`)
    if (keys.some((k) => owned.has(k))) continue
    const group = keys.map((k) => streamed.get(k)).find(Boolean)
    if (group) used.add(group)
    more.push({ title, stream: group ? streamOf(group[0]!.item) : undefined })
  }
  return { own, more: [...more, ...streams.filter((g) => !used.has(g)).map((group) => ({ group }))] }
}
