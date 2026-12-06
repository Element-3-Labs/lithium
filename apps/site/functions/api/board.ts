import { COLLECTIVE, hiddenSlugs, type Member, rankBoard } from '../lib/board'
import { type Env, json } from '../lib/env'

// The supporters board, built from the collective's public backers on Open Collective, cached 5 minutes.
// shortcut: reads the first 1,000 backers; past that, page through members.
const QUERY = `query($slug: String) { account(slug: $slug) { members(role: BACKER, limit: 1000) { nodes {
  account { slug name isIncognito } totalDonations { valueInCents currency } publicMessage createdAt } } } }`

export const onRequestGet: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const cache = caches.default
  const key = new Request(new URL('/api/board', request.url))
  const hit = await cache.match(key)
  if (hit) return hit

  const res = await fetch('https://api.opencollective.com/graphql/v2', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { slug: COLLECTIVE } }),
  })
  const body = res.ok ? ((await res.json()) as { data?: { account?: { members: { nodes: Member[] } } | null } }) : null
  const members = body?.data?.account?.members.nodes
  if (!members) {
    console.error('open collective query failed', res.status, body ? JSON.stringify(body).slice(0, 500) : '')
    return json({ error: 'The board is unavailable right now.' }, 502)
  }

  const board = json(rankBoard(members, hiddenSlugs(env.HIDDEN_BACKERS)), 200, { 'cache-control': 'public, max-age=300' })
  waitUntil(cache.put(key, board.clone()))
  return board
}
