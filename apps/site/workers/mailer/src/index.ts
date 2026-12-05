// Sends the site's feedback to the team with Cloudflare Email (send_email binding).
// Only reachable through the Pages project's service binding: it has no public route.
import { EmailMessage } from 'cloudflare:email'
import { type Attachment, buildMime } from '../../../functions/lib/mime'

type Env = { MAIL: SendEmail; FROM: string; TO: string }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
    const m = (await request.json().catch(() => null)) as { id?: unknown; subject?: unknown; text?: unknown; html?: unknown; replyTo?: unknown; attachments?: unknown } | null
    if (!m || typeof m.id !== 'string' || typeof m.subject !== 'string' || typeof m.text !== 'string') return new Response('Bad request', { status: 400 })
    const replyTo = typeof m.replyTo === 'string' ? m.replyTo : undefined
    const html = typeof m.html === 'string' ? m.html : undefined
    const attachments = Array.isArray(m.attachments)
      ? m.attachments.filter((a): a is Attachment => typeof a?.filename === 'string' && typeof a?.contentType === 'string' && typeof a?.content === 'string')
      : undefined
    const raw = buildMime({ from: env.FROM, to: env.TO, subject: m.subject, text: m.text, html, attachments, replyTo, messageId: `${m.id}@lithium.stream` })
    try {
      await env.MAIL.send(new EmailMessage(env.FROM, env.TO, raw))
    } catch (e) {
      return new Response(`Not sent: ${e instanceof Error ? e.message : String(e)}`, { status: 502 })
    }
    return new Response(null, { status: 204 })
  },
}
