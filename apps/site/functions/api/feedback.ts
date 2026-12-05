import { type Env, json } from '../lib/env'
import { checkFeedback, sendFeedback } from '../lib/feedback'
import { verifyTurnstile } from '../lib/turnstile'

// A feature request or an issue report: checked, then emailed to the team. Nothing is stored.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return json({ error: 'The request is not valid.' }, 400)
  }
  const checked = checkFeedback(body)
  if (!checked.ok) return json({ error: checked.error }, 400)
  if (!(await verifyTurnstile(body.turnstile, env.TURNSTILE_SECRET, request.headers.get('CF-Connecting-IP')))) {
    return json({ error: 'Please confirm you’re not a robot, then send again.', check: true }, 400)
  }

  return sendFeedback(env, checked.feedback, 'website')
}
