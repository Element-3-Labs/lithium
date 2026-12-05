// Donations are taken in USD only.
export const CURRENCIES = ['usd'] as const
export type Currency = (typeof CURRENCIES)[number]
export const MIN_CENTS = 100
export const MAX_CENTS = 1_000_000
export const NAME_MAX = 40
export const MESSAGE_MAX = 140

export type Donation = { amountCents: number; currency: Currency; name: string; message: string; public: boolean; hideAmount: boolean }
export type Checked = { ok: true; donation: Donation } | { ok: false; error: string }

// Control and format characters (incl. bidi overrides and zero-width) never reach the board.
export const clean = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim() : ''

export function checkDonation(input: unknown): Checked {
  if (typeof input !== 'object' || input === null) return { ok: false, error: 'The request is not valid.' }
  const body = input as Record<string, unknown>
  const amount = body.amount_cents
  if (typeof amount !== 'number' || !Number.isInteger(amount)) return { ok: false, error: 'Enter an amount.' }
  if (amount < MIN_CENTS) return { ok: false, error: 'The minimum donation is 1.00.' }
  if (amount > MAX_CENTS) return { ok: false, error: 'The maximum donation is 10,000.00.' }
  const currency = typeof body.currency === 'string' ? body.currency.toLowerCase() : ''
  if (!(CURRENCIES as readonly string[]).includes(currency)) return { ok: false, error: 'Donations are in USD.' }
  if (typeof body.public !== 'boolean') return { ok: false, error: 'The request is not valid.' }
  if (body.hide_amount !== undefined && typeof body.hide_amount !== 'boolean') return { ok: false, error: 'The request is not valid.' }
  const name = clean(body.name)
  const message = clean(body.message)
  if ([...name].length > NAME_MAX) return { ok: false, error: `Keep your name under ${NAME_MAX} characters.` }
  if ([...message].length > MESSAGE_MAX) return { ok: false, error: `Keep your message under ${MESSAGE_MAX} characters.` }
  if (body.public && !name) return { ok: false, error: 'Add a name to appear on the supporters board.' }
  return { ok: true, donation: { amountCents: amount, currency: currency as Currency, name, message, public: body.public, hideAmount: body.public && body.hide_amount === true } }
}
