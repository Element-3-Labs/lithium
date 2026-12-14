import type { Schemas } from '@lithium/api-client'

type Item = Schemas['Item']

/** An item and the server it comes from. */
export type Source<T extends Item = Item> = { server: string; item: T }

/** Provider ids, in the order that best identifies each kind of title. */
const PROVIDERS: Record<string, string[]> = {
  movie: ['tmdb', 'imdb'],
  show: ['thetvdb', 'tvmaze', 'tmdb', 'imdb'],
  artist: ['musicbrainz'],
  album: ['musicbrainz'],
  video: ['tmdb', 'imdb'],
}
const ALL = ['tmdb', 'imdb', 'thetvdb', 'tvmaze', 'musicbrainz']
/** Short names in references (`mb-…`); the rest use the provider's own name. */
const SHORT: Record<string, string> = { musicbrainz: 'mb' }
const LONG: Record<string, string> = { mb: 'musicbrainz' }

/** `tmdb-603`: the best provider id of a top-level item, or `null` when it has none. */
export function providerRef(item: Pick<Item, 'kind' | 'external_ids'>): string | null {
  for (const provider of PROVIDERS[item.kind] ?? ALL) {
    const id = item.external_ids?.[provider]
    if (id) return `${SHORT[provider] ?? provider}-${id}`
  }
  return null
}

/** The page of an item: by provider id when it has one (merged across servers), else on its own server. */
export function titleRef(item: Pick<Item, 'id' | 'kind' | 'external_ids'>, server: string): string {
  return providerRef(item) ?? `s-${server}-${item.id}`
}

/** A season (`~2`) or episode (`~2e5`) inside a show's page. No dots: the server treats them as file names. */
export function childRef(showRef: string, season: number, episode?: number): string {
  return `${showRef}~${season}${episode === undefined ? '' : `e${episode}`}`
}

export type Ref =
  | { by: 'provider'; provider: string; id: string; season?: number; episode?: number }
  | { by: 'server'; server: string; id: number }

/** Reads a title reference; `null` when it isn't one. */
export function parseRef(ref: string): Ref | null {
  const server = /^s-([^-~]+)-(\d+)$/.exec(ref)
  if (server) return { by: 'server', server: server[1]!, id: Number(server[2]) }
  const match = /^([a-z]+)-([^~]+)(?:~(\d+)(?:e(\d+))?)?$/.exec(ref)
  if (!match) return null
  const provider = LONG[match[1]!] ?? match[1]!
  if (!ALL.includes(provider)) return null
  return {
    by: 'provider',
    provider,
    id: match[2]!,
    ...(match[3] !== undefined && { season: Number(match[3]) }),
    ...(match[4] !== undefined && { episode: Number(match[4]) }),
  }
}

/** Whether two items are the same title: same kind and a provider id in common. */
export function sameTitle(a: Pick<Item, 'kind' | 'external_ids'>, b: Pick<Item, 'kind' | 'external_ids'>): boolean {
  if (a.kind !== b.kind) return false
  return ALL.some((p) => !!a.external_ids?.[p] && a.external_ids[p] === b.external_ids?.[p])
}

/** Groups sources that are the same title, keeping the order of first appearance. */
export function mergeTitles<T extends Item>(sources: Source<T>[]): Source<T>[][] {
  const groups: Source<T>[][] = []
  for (const source of sources) {
    const group = providerRef(source.item) ? groups.find((g) => g.some((s) => sameTitle(s.item, source.item))) : undefined
    if (group) group.push(source)
    else groups.push([source])
  }
  return groups
}

/** A season or episode number shared by several sources. */
export type MergedChild<T extends Item = Item> = { index: number | null; title: string; sources: Source<T>[] }

/**
 * The children of a title on every server, merged by number (seasons, episodes, tracks) or, for
 * children without one, by title. Sorted by number.
 */
export function mergeChildren<T extends Item>(lists: { server: string; items: T[] }[]): MergedChild<T>[] {
  const merged: MergedChild<T>[] = []
  for (const { server, items } of lists) {
    for (const item of items) {
      const same = merged.find((m) => (item.index_number != null ? m.index === item.index_number : m.index === null && m.title === item.title))
      if (same) same.sources.push({ server, item })
      else merged.push({ index: item.index_number ?? null, title: item.title, sources: [{ server, item }] })
    }
  }
  return merged.sort((a, b) => (a.index ?? Number.MAX_SAFE_INTEGER) - (b.index ?? Number.MAX_SAFE_INTEGER))
}

/**
 * What Play does with a title's copies, the person's own first: their one copy plays, several of
 * their own ask which (all copies listed, own first), and only without one does a stream play.
 */
export function playChoice<T extends Item>(copies: Source<T>[], isStream: (s: Source<T>) => boolean): { play?: Source<T>; choose?: Source<T>[] } {
  const own = copies.filter((c) => !isStream(c))
  const candidates = own.length ? own : copies
  if (candidates.length === 1) return { play: candidates[0] }
  if (!candidates.length) return {}
  return { choose: [...own, ...copies.filter(isStream)] }
}

/** A file to play and what decides the best one: on the person's own server or a linked one, reachable, its picture. */
export type Copy = { linked: boolean; reachable: boolean; width?: number | null; height?: number | null; hdr: boolean }

/** The copy Play picks: reachable ones only, the person's own before a linked server's, then the most pixels, then HDR. */
export function bestCopy<T extends Copy>(copies: T[]): T | undefined {
  const pixels = (c: Copy) => (c.width ?? 0) * (c.height ?? 0)
  return copies
    .filter((c) => c.reachable)
    .sort((a, b) => Number(a.linked) - Number(b.linked) || pixels(b) - pixels(a) || Number(b.hdr) - Number(a.hdr))[0]
}

/** The source last played and not finished: where "Resume" picks up. */
export function latest<T extends Item>(sources: Source<T>[]): Source<T> | undefined {
  return sources
    .filter((s) => s.item.position > 0 && !s.item.watched && s.item.last_played_at)
    .sort((a, b) => (b.item.last_played_at ?? '').localeCompare(a.item.last_played_at ?? ''))[0]
}

/** Watched on any server. */
export const watchedAnywhere = (sources: Source[]) => sources.some((s) => s.item.watched)
