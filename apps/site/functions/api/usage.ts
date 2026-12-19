import { type Env, json } from '../lib/env'
import { allow, type Limit } from '../lib/limit'

// The servers' anonymous daily usage count (crates/lithium-server/src/usage.rs), stored in PostHog
// (EU) as a personless `server_active` event. Only the fields below are accepted; the IP address
// is used for the hourly limit (as a salted hash) and never forwarded or logged.
const POSTHOG = 'https://eu.i.posthog.com/i/v0/e/'
/** Many servers can share one address (a household, a carrier's NAT). */
export const USAGE: Limit = { name: 'usage', limit: 20 }
const COUNTS = ['tv', 'desktop', 'phone', 'tablet', 'browser', 'other', 'total']
const ENUMS: Record<string, string[]> = { os: ['macos', 'linux', 'windows', 'other'], install: ['desktop', 'server-app', 'docker', 'self', 'manual'] }
const VERSION = /^\d+\.\d+\.\d+([-.+][0-9A-Za-z.-]+)?$/
const MAX = 100_000

/** The count's fields when they are exactly the agreed ones, else null. */
export function checkUsage(body: unknown): Record<string, string | number | boolean> | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const b = body as Record<string, unknown>
  const keys = ['version', 'os', 'install', 'first_this_week', 'first_this_month', ...COUNTS.map((k) => `apps_${k}`)]
  // The month's numbers come with the first count of each month only.
  if (b.first_this_month === true) keys.push(...COUNTS.map((k) => `apps_month_${k}`))
  if (Object.keys(b).length !== keys.length || !keys.every((k) => k in b)) return null
  const ok = keys.every((k) => {
    const v = b[k]
    if (k === 'version') return typeof v === 'string' && v.length <= 64 && VERSION.test(v)
    if (k in ENUMS) return typeof v === 'string' && ENUMS[k]!.includes(v)
    if (k.startsWith('first_')) return typeof v === 'boolean'
    return Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX
  })
  return ok ? (b as Record<string, string | number | boolean>) : null
}

export const onRequestPost: PagesFunction<Env> = ({ request, env }) => handle(request, env, caches.default)

export async function handle(request: Request, env: Env, cache: Pick<Cache, 'match' | 'put'>, send: typeof fetch = fetch): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json({ error: 'The request is not valid.' }, 400)
  }
  const fields = checkUsage(body)
  if (!fields) return json({ error: 'The count is not valid.' }, 400)
  if (!(await allow(cache, request.headers.get('CF-Connecting-IP') ?? 'unknown', Date.now(), USAGE))) return json({ error: 'Too many counts.' }, 429)
  // Previews have no key: accept the count and keep nothing.
  if (!env.POSTHOG_USAGE_KEY) return new Response(null, { status: 204 })
  // Cloudflare says XX when it doesn't know, T1 for Tor.
  const cf = (request as Request & { cf?: { country?: unknown } }).cf
  const country = typeof cf?.country === 'string' && /^[A-Z]{2}$/.test(cf.country) && cf.country !== 'XX' ? cf.country : undefined
  const event = {
    api_key: env.POSTHOG_USAGE_KEY,
    event: 'server_active',
    // A new one each time: events are never tied together.
    distinct_id: crypto.randomUUID(),
    properties: {
      ...fields,
      ...(country && { country, $geoip_country_code: country }),
      $process_person_profile: false,
      $geoip_disable: true,
      $ip: null,
    },
  }
  const res = await send(POSTHOG, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(event) }).catch(() => null)
  return res?.ok ? new Response(null, { status: 204 }) : json({ error: 'The count could not be stored.' }, 502)
}
