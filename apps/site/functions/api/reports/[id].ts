import { type Env, json } from '../../lib/env'

/** A reference as `sendFeedback` makes them (a UUID). */
const REF = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Compares two secrets in constant time (their digests, so their lengths don't show either). */
async function same(a: string, b: string): Promise<boolean> {
  const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  const [x, y] = await Promise.all([digest(a), digest(b)])
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!
  return diff === 0
}

// A posted issue's diagnostic report, by the reference its issue gives, for the team and its agent:
// `Authorization: Bearer <REPORTS_TOKEN>`. Never public: without the secret, nothing is said about it.
export const onRequestGet: PagesFunction<Env, 'id'> = ({ request, env, params }) => handle(request, env, String(params.id))

export async function handle(request: Request, env: Env, id: string): Promise<Response> {
  const given = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1]
  if (!env.REPORTS_TOKEN || !given || !(await same(given, env.REPORTS_TOKEN))) return json({ error: 'Not allowed.' }, 401)
  if (!REF.test(id) || !env.REPORTS) return json({ error: 'No such report.' }, 404)
  const report = await env.REPORTS.get(id)
  return report === null ? json({ error: 'No such report (kept 90 days).' }, 404) : new Response(report, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
}
