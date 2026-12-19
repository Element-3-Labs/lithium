// At most `limit` requests an hour from one IP address to one endpoint (`name`), counted in the Cache API.
// The key holds a salted SHA-256 of the address, never the address, and expires with its window.
// shortcut: the cache is per data centre and read-then-write, so a burst can slip a few extra messages through; move the counter to a Durable Object if the endpoint is abused.
export const LIMIT = 5
const HOUR = 3_600_000

export type Limit = { name: string; limit: number }
/** App feedback: a few messages an hour. */
export const APP_FEEDBACK: Limit = { name: 'app-feedback', limit: LIMIT }

type Window = { count: number; start: number }

export async function limitKey(ip: string, name = APP_FEEDBACK.name): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`lithium-${name}:${ip}`))
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `https://lithium.stream/_limit/${name}/${hex}`
}

/** Counts one request from `ip`; false when it is over the limit for the current hour. */
export async function allow(cache: Pick<Cache, 'match' | 'put'>, ip: string, now = Date.now(), { name, limit }: Limit = APP_FEEDBACK): Promise<boolean> {
  const key = await limitKey(ip, name)
  const hit = await cache.match(key)
  let w = hit ? ((await hit.json().catch(() => null)) as Window | null) : null
  if (!w || typeof w.count !== 'number' || typeof w.start !== 'number' || now >= w.start + HOUR) w = { count: 0, start: now }
  if (w.count >= limit) return false
  w.count++
  const left = Math.max(1, Math.ceil((w.start + HOUR - now) / 1000))
  await cache.put(key, new Response(JSON.stringify(w), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${left}` } }))
  return true
}
