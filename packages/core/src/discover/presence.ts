import { parseRef } from '../titles'
import type { Found } from './cache'

/** Titles `POST /items/presence` checks at once. */
export const PRESENT_BATCH = 1000

/** How a title is on the person's servers: their own copy wins over a stream, a stream over one being checked. */
/** `watched`: the person has it (their copy or a stream) and has watched it. */
export type Presence = 'here' | 'stream' | 'checking' | 'watched'
const RANK: Record<Presence, number> = { checking: 1, stream: 2, here: 3, watched: 4 }

/** What a title is across servers, given what one more server says. */
export function betterPresence(was: Presence | undefined, answer: Presence | 'none'): Presence | undefined {
  return answer !== 'none' && (!was || RANK[answer] > RANK[was]) ? answer : was
}

/** What a server is asked about a provider title (`/items/presence`, `/items/lookup`): its kind and ids; null for other references. */
export function presenceQuery(title: Found): Record<string, string> | null {
  const ref = parseRef(title.ref)
  return ref?.by === 'provider' ? { kind: title.kind, ...title.ids, [ref.provider]: ref.id } : null
}

/** The request a tile stands for, when its id is the one requests use (not TMDB shows: TVmaze). */
export const requestKey = (t: Found) => (t.ref.startsWith('thetvdb-') || t.kind === 'artist' ? null : `${t.kind} ${t.providerId}`)

/** What a tile shows for a title, given how it's had and the person's request for it. */
export function tileStatus<R>(has: Presence | undefined, request: R | undefined) {
  // `here`: the person's own copy; a streaming copy is `stream` (streams or is being checked). Watched: they have it, either way.
  return { here: has === 'here' || has === 'watched', watched: has === 'watched', request, stream: has === 'stream' || has === 'checking' ? has : undefined }
}
