import { clean, MESSAGE_MAX, NAME_MAX } from '../lib/donation'
import { type Env, json } from '../lib/env'
import { verifyStripeSignature } from '../lib/stripe'

type Session = {
  id: string
  amount_total: number | null
  currency: string | null
  payment_status: string
  metadata: Record<string, string> | null
}

// Records a paid Checkout session. Only signed, fresh events count; retries insert once.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const payload = await request.text()
  if (!(await verifyStripeSignature(payload, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET))) {
    return json({ error: 'invalid signature' }, 400)
  }
  const event = JSON.parse(payload) as { type: string; data: { object: Session } }
  if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') return json({ received: true })
  const s = event.data.object
  if (s.payment_status !== 'paid' || !s.amount_total || !s.currency) return json({ received: true })

  // Metadata came from the visitor through our checkout endpoint; check it again before storing.
  const name = [...clean(s.metadata?.name)].slice(0, NAME_MAX).join('')
  const message = [...clean(s.metadata?.message)].slice(0, MESSAGE_MAX).join('')
  const isPublic = s.metadata?.public === 'true' && name !== ''

  await env.DB.prepare(
    'INSERT OR IGNORE INTO donations (id, name, message, amount_cents, currency, public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(s.id, name, message, s.amount_total, s.currency.toLowerCase(), isPublic ? 1 : 0, new Date().toISOString())
    .run()
  return json({ received: true })
}
