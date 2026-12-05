// At most LIMIT app messages an hour from one IP address, counted in the Cache API.
// The key holds a salted SHA-256 of the address, never the address, and expires with its window.
// shortcut: the cache is per data centre and read-then-write, so a burst can slip a few extra messages through; move the counter to a Durable Object if the endpoint is abused.
export const LIMIT = 5
const HOUR = 3_600_000
const SALT = 'lithium-app-feedback'

type Window = { count: number; start: number }

export async function limitKey(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${SALT}:${ip}`))
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `https://lithium.stream/_limit/app-feedback/${hex}`
}

/** Counts one message from `ip`; false when it is over the limit for the current hour. */
export async function allow(cache: Pick<Cache, 'match' | 'put'>, ip: string, now = Date.now()): Promise<boolean> {
  const key = await limitKey(ip)
  const hit = await cache.match(key)
  let w = hit ? ((await hit.json().catch(() => null)) as Window | null) : null
  if (!w || typeof w.count !== 'number' || typeof w.start !== 'number' || now >= w.start + HOUR) w = { count: 0, start: now }
  if (w.count >= LIMIT) return false
  w.count++
  const left = Math.max(1, Math.ceil((w.start + HOUR - now) / 1000))
  await cache.put(key, new Response(JSON.stringify(w), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${left}` } }))
  return true
}
