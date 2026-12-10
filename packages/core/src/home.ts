import type { Schemas } from '@lithium/api-client'
import { formatBytes, plural } from './format'
import { mergeTitles, type Source } from './titles'

type Item = Schemas['Item']

/** One "Continue watching" entry per title across servers: the most recently played copy, most recent first. */
export function continueRows<T extends Item>(sources: Source<T>[]): Source<T>[] {
  const played = (s: Source<T>) => s.item.last_played_at ?? ''
  return mergeTitles(sources)
    .map((group) => group.reduce((best, s) => (played(s) > played(best) ? s : best)))
    .sort((a, b) => played(b).localeCompare(played(a)))
}
export type Badge = Schemas['Badge'] & { server: string }
export type TopRow = Source & { plays: number; viewers: number; badges: Badge[] }
export type RecentRow = Source & { added_at: string; new_episodes: number }
export type NextRow = Source & { episode: Item; season: number }
export type AvailableRow = Source & { request_id: number }

/** One server's answer to `GET /home`. */
export type ServerHome = { server: string; home: Schemas['Home'] }

/** Takes the lists in turn (A1, B1, A2, B2…), so no server fills a row on its own. */
export function interleave<T>(lists: T[][]): T[] {
  const out: T[] = []
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const list of lists) if (i < list.length) out.push(list[i]!)
  return out
}

/** Groups the same title from several servers (by provider id); `T` keeps its extra fields. */
function groups<T extends Source>(rows: T[]): T[][] {
  return mergeTitles(rows) as T[][]
}

/** Top watched (or listened) across servers: counts added up, badges combined (one per name), most viewers first. */
export function mergeTop(homes: ServerHome[], limit = 20, row: 'top' | 'listened' = 'top'): TopRow[] {
  const rows: TopRow[] = homes.flatMap(({ server, home }) =>
    // An older server has no Top listened.
    (home[row] ?? []).map((t) => ({ server, item: t.item, plays: t.plays, viewers: t.viewers, badges: t.badges.map((b) => ({ ...b, server })) })),
  )
  return groups(rows)
    .map((group) => {
      const names = new Set<string>()
      const badges = group.flatMap((r) => r.badges).filter((b) => !names.has(b.name.toLowerCase()) && names.add(b.name.toLowerCase()))
      const best = group.reduce((a, b) => (b.viewers > a.viewers ? b : a))
      return { ...best, plays: group.reduce((n, r) => n + r.plays, 0), viewers: group.reduce((n, r) => n + r.viewers, 0), badges }
    })
    .sort((a, b) => b.viewers - a.viewers || b.plays - a.plays)
    .slice(0, limit)
}

/** Recently added across servers: newest first, a title once (its newest copy). */
export function mergeRecent(homes: ServerHome[], limit = 20): RecentRow[] {
  const rows: RecentRow[] = homes.flatMap(({ server, home }) => home.recent.map((r) => ({ server, item: r.item, added_at: r.added_at, new_episodes: r.new_episodes })))
  return groups(rows)
    .map((group) => {
      const newest = group.reduce((a, b) => (b.added_at > a.added_at ? b : a))
      return { ...newest, new_episodes: Math.max(...group.map((r) => r.new_episodes)) }
    })
    .sort((a, b) => b.added_at.localeCompare(a.added_at))
    .slice(0, limit)
}

/** New episodes across servers, one per show (the first server's), servers taking turns. */
export function mergeNext(homes: ServerHome[], limit = 20): NextRow[] {
  const rows = interleave(homes.map(({ server, home }) => home.next.map((n) => ({ server, item: n.show, episode: n.episode, season: n.season }))))
  return groups(rows)
    .map((group) => group[0]!)
    .slice(0, limit)
}

/** What the person asked for that arrived, servers taking turns (each server's newest first). */
export function mergeAvailable(homes: ServerHome[], limit = 20): AvailableRow[] {
  return interleave(homes.map(({ server, home }) => home.available.map((a) => ({ server, item: a.item, request_id: a.request_id })))).slice(0, limit)
}

/** Rediscover across servers: one copy per title, servers taking turns. */
export function mergeRediscover(homes: ServerHome[], limit = 20): Source[] {
  const rows = interleave(homes.map(({ server, home }) => home.rediscover.map((item) => ({ server, item }))))
  return groups(rows)
    .map((group) => group[0]!)
    .slice(0, limit)
}

/** "Watched by Alex", "Watched by Alex and Sam", "Watched by Alex, Sam and 2 others". */
export function watchedBy(names: string[], viewers: number, verb = 'Watched'): string {
  const others = Math.max(0, viewers - names.length)
  const shown = names.slice(0, 2)
  const rest = others + Math.max(0, names.length - shown.length)
  if (!shown.length) return `${verb} by ${viewers} ${viewers === 1 ? 'person' : 'people'}`
  if (!rest) return `${verb} by ${shown.join(' and ')}`
  return `${verb} by ${shown.join(', ')} and ${rest} ${rest === 1 ? 'other' : 'others'}`
}

const STAT_WORDS = { movies: 'movie', shows: 'show', music: 'artist', other: 'video', radio: 'station', mixes: 'radio' } as const

/** The collection in one line's parts: "1,204 movies", "87 shows"…, then the total size. Empty kinds are left out. */
export function homeStats(libraries: Pick<Schemas['Library'], 'kind' | 'stats'>[]): string[] {
  if (!libraries.length) return []
  const counts = { movies: 0, shows: 0, music: 0, other: 0, radio: 0, mixes: 0 }
  let size = 0
  for (const library of libraries) {
    counts[library.kind] += library.stats.item_count
    // Servers before radios don't send mix_count.
    counts.mixes += library.stats.mix_count ?? 0
    size += library.stats.total_size
  }
  const kinds = (Object.keys(STAT_WORDS) as (keyof typeof STAT_WORDS)[]).filter((kind) => counts[kind] > 0)
  return [...kinds.map((kind) => plural(counts[kind], STAT_WORDS[kind])), ...(size > 0 ? [formatBytes(size)] : [])]
}

/** What a library holds, in words: "1,204 movies"; a Radio library's radios after its stations ("2 stations · 1 radio"). */
export function libraryCount(library: Pick<Schemas['Library'], 'kind' | 'stats'>): string {
  const items = plural(library.stats.item_count, STAT_WORDS[library.kind])
  const mixes = library.stats.mix_count ?? 0
  if (!mixes) return items
  return library.stats.item_count ? `${items} · ${plural(mixes, 'radio')}` : plural(mixes, 'radio')
}
