import { type Env, json } from '../lib/env'
import { checkFeedback, sendFeedback } from '../lib/feedback'
import { allow } from '../lib/limit'

// A feature request or an issue report from the app. Turnstile can't run in the apps (their origins
// can't be registered), so instead of a robot check this endpoint takes a few messages an hour per IP.
// No cookie or credential is used, so any origin may call it.
export const CORS = { 'access-control-allow-origin': '*' }

export const onRequestOptions: PagesFunction<Env> = async () =>
  new Response(null, {
    status: 204,
    headers: { ...CORS, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' },
  })

export const onRequestPost: PagesFunction<Env> = ({ request, env }) => handle(request, env, caches.default)

export async function handle(request: Request, env: Env, cache: Pick<Cache, 'match' | 'put'>): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json({ error: 'The request is not valid.' }, 400, CORS)
  }
  const checked = checkFeedback(body, { diagnostics: true })
  if (!checked.ok) return json({ error: checked.error }, 400, CORS)
  if (!(await allow(cache, request.headers.get('CF-Connecting-IP') ?? 'unknown'))) {
    return json({ error: 'You sent several messages in a short time. Please try again later.' }, 429, CORS)
  }
  return sendFeedback(env, checked.feedback, 'app', CORS)
}
