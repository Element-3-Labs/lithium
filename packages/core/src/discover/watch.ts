import { cached } from './cache'
import { image, locale, tmdb, tmdbReady } from './tmdb'

/** A streaming service, as TMDB's watch providers (JustWatch's data) name it. */
export type Platform = { id: number; name: string; logo: string | null }

type Provider = { provider_id: number; provider_name: string; logo_path?: string | null; display_priority?: number; display_priorities?: Record<string, number> }

/** How many services Search offers: the region's main ones. */
const SHOWN = 10

/** The services of the person's region for movies and shows, the main ones first; none without TMDB. */
export async function regionPlatforms(): Promise<Platform[]> {
  if (!(await tmdbReady())) return []
  const { region } = locale()
  const lists = await Promise.all(
    (['movie', 'tv'] as const).map((kind) => tmdb<{ results?: Provider[] }>(`/watch/providers/${kind}`, { watch_region: region }).then((r) => r?.results ?? [], () => [])),
  )
  return mainPlatforms(lists.flat(), region)
}

/**
 * Stores that rent and sell, and JustWatch's own channels: TMDB lists them among the services, but a
 * title never streams there by subscription.
 * shortcut: matched by name, as TMDB doesn't say a service's kind; a new store's name may need adding.
 */
const STORES = /\bstore\b|^justwatch|^amazon video$|^google play|^youtube$|^microsoft store|^vudu|^fandango/i

/** The first services by their priority in `region`, each once (movies and shows list most twice). */
export function mainPlatforms(providers: Provider[], region: string): Platform[] {
  const rank = (p: Provider) => p.display_priorities?.[region] ?? p.display_priority ?? Number.MAX_SAFE_INTEGER
  const seen = new Set<number>()
  return [...providers]
    .sort((a, b) => rank(a) - rank(b))
    .filter((p) => !STORES.test(p.provider_name) && !seen.has(p.provider_id) && !!seen.add(p.provider_id))
    .slice(0, SHOWN)
    .map((p) => ({ id: p.provider_id, name: p.provider_name, logo: p.logo_path ? image(p.logo_path)!.replace('/original', '/w92') : null }))
}

/** The services a title streams on (by subscription) in the person's region; none when TMDB doesn't say. */
export function platformsOf(kind: 'movie' | 'tv', id: string): Promise<number[]> {
  const { region } = locale()
  return cached(`watch ${kind} ${id} ${region}`, async () => {
    const answer = await tmdb<{ results?: Record<string, { flatrate?: Provider[] }> }>(`/${kind}/${id}/watch/providers`)
    return (answer?.results?.[region]?.flatrate ?? []).map((p) => p.provider_id)
  }).catch(() => [])
}

/** At most this many titles asked at once. */
const AT_ONCE = 6

/** The titles that stream on `platform`, in their order; `tmdbOf` gives a title's TMDB id (none: left out). */
export async function onPlatform<T>(titles: T[], platform: number, tmdbOf: (title: T) => { kind: 'movie' | 'tv'; id: string } | null): Promise<T[]> {
  const keep = new Array<boolean>(titles.length).fill(false)
  let next = 0
  const worker = async () => {
    while (next < titles.length) {
      const index = next++
      const ids = tmdbOf(titles[index]!)
      keep[index] = !!ids && (await platformsOf(ids.kind, ids.id)).includes(platform)
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, titles.length) }, worker))
  return titles.filter((_, i) => keep[i])
}
