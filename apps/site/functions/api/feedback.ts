import { type Env, json } from '../lib/env'
import { checkFeedback, feedbackEmail } from '../lib/feedback'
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

  const f = checked.feedback
  const id = crypto.randomUUID()
  const unsent = json({ error: 'Your message couldn’t be sent right now. Please try again in a few minutes.' }, 502)
  if (!env.MAILER) return unsent
  try {
    const res = await env.MAILER.fetch('https://mailer/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, ...feedbackEmail(f, id), replyTo: f.email || undefined }),
    })
    if (!res.ok) {
      console.error('mailer refused', res.status, await res.text())
      return unsent
    }
  } catch (e) {
    console.error('mailer unreachable', e)
    return unsent
  }
  return json({ ok: true })
}
