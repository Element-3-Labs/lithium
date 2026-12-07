import { hiddenLogins, rankBoard } from '../lib/board'
import { type Env, json } from '../lib/env'
import { readSponsors } from '../lib/github'

// The supporters board: public GitHub sponsors in order of what they've given, never the amounts.
// Kept an hour in the Cache API so GitHub is asked at most once an hour per data centre.
export const onRequestGet: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const cache = caches.default
  const key = new Request(new URL('/api/board', request.url).href)
  const hit = await cache.match(key)
  if (hit) {
    const res = new Response(hit.body, hit)
    res.headers.set('cache-control', 'public, max-age=300')
    return res
  }

  let board
  try {
    const { values, sponsorships } = await readSponsors(env.GITHUB_SPONSORS_TOKEN)
    board = rankBoard(values, sponsorships, hiddenLogins(env.HIDDEN_SPONSORS))
  } catch (e) {
    console.error('board:', e instanceof Error ? e.message : e)
    return json({ error: 'The supporters list isn’t available right now.' }, 503)
  }
  const res = json(board, 200, { 'cache-control': 'public, max-age=300' })
  const kept = res.clone()
  kept.headers.set('cache-control', 'public, max-age=3600')
  waitUntil(cache.put(key, kept))
  return res
}
