import { checkDonation } from '../lib/donation'
import { LOGO_URL } from '../lib/emailHtml'
import { type Env, json } from '../lib/env'

// Creates a Stripe Checkout session for the donation and returns its URL.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json({ error: 'The request is not valid.' }, 400)
  }
  const checked = checkDonation(body)
  if (!checked.ok) return json({ error: checked.error }, 400)
  const d = checked.donation
  // Back to the page that asked: behind the local dev proxy, request.url is the functions server, not the site.
  const origin = request.headers.get('origin') ?? new URL(request.url).origin

  const form = new URLSearchParams({
    mode: 'payment',
    submit_type: 'donate',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': d.currency,
    'line_items[0][price_data][unit_amount]': String(d.amountCents),
    'line_items[0][price_data][product_data][name]': 'Donation to Lithium',
    success_url: `${origin}/donate/thanks/`,
    cancel_url: `${origin}/donate/`,
    // Donations are in USD only: no offer to pay in the visitor's local currency.
    'adaptive_pricing[enabled]': 'false',
    // Lithium's name, icon and color, whatever the Stripe account's own branding says.
    'branding_settings[display_name]': 'Lithium',
    'branding_settings[icon][type]': 'url',
    'branding_settings[icon][url]': LOGO_URL,
    'branding_settings[button_color]': '#e5a00d',
    'metadata[name]': d.name,
    'metadata[message]': d.message,
    'metadata[public]': String(d.public),
    'metadata[hide_amount]': String(d.hideAmount),
    // Marks this site's donations, so the board ignores any other payment on the account.
    'metadata[source]': 'lithium-website',
  })
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: form,
  })
  if (!res.ok) {
    console.error('stripe checkout failed', res.status, await res.text())
    return json({ error: 'Payments are unavailable right now. Please try again later.' }, 502)
  }
  const session = (await res.json()) as { url: string }
  return json({ url: session.url })
}
