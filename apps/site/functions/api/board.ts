import { hiddenIds, rankBoard, sessionsToRows, type StripeSession } from '../lib/board'
import { type Env, json } from '../lib/env'

// The supporters board, built from Stripe's own records (the site stores nothing), cached 5 minutes.
// shortcut: reads up to 1,000 donations; past that, keep running totals somewhere instead of re-reading Stripe.
const PAGES = 10

export const onRequestGet: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const cache = caches.default
  const key = new Request(new URL('/api/board', request.url))
  const hit = await cache.match(key)
  if (hit) return hit

  const sessions: StripeSession[] = []
  let after: string | undefined
  for (let page = 0; page < PAGES; page++) {
    const url = new URL('https://api.stripe.com/v1/checkout/sessions')
    url.searchParams.set('status', 'complete')
    url.searchParams.set('limit', '100')
    if (after) url.searchParams.set('starting_after', after)
    const res = await fetch(url, { headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } })
    if (!res.ok) {
      console.error('stripe list failed', res.status, await res.text())
      return json({ error: 'The board is unavailable right now.' }, 502)
    }
    const body = (await res.json()) as { data: StripeSession[]; has_more: boolean }
    sessions.push(...body.data)
    if (!body.has_more || !body.data.length) break
    after = body.data[body.data.length - 1]!.id
  }

  const res = json(rankBoard(sessionsToRows(sessions, hiddenIds(env.HIDDEN_DONATIONS))), 200, { 'cache-control': 'public, max-age=300' })
  waitUntil(cache.put(key, res.clone()))
  return res
}
