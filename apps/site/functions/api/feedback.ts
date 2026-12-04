import { type Env, json } from '../lib/env'
import { checkFeedback, feedbackEmail } from '../lib/feedback'
import { verifyTurnstile } from '../lib/turnstile'

// A feature request or an issue report: checked, saved, then emailed when the mailer is bound.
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
  await env.DB.prepare('INSERT INTO feedback (id, kind, fields, email, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, f.kind, JSON.stringify(f), f.email, new Date().toISOString())
    .run()

  // It's saved: a mail failure is logged, never shown as a failure to the visitor.
  if (env.MAILER) {
    try {
      const res = await env.MAILER.fetch('https://mailer/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, ...feedbackEmail(f, id), replyTo: f.email || undefined }),
      })
      if (res.ok) await env.DB.prepare('UPDATE feedback SET mailed = 1 WHERE id = ?').bind(id).run()
      else console.error('mailer refused', res.status, await res.text())
    } catch (e) {
      console.error('mailer unreachable', e)
    }
  }
  return json({ ok: true })
}
