export type Env = {
  STRIPE_SECRET_KEY: string
  TURNSTILE_SECRET: string
  /** Stripe session ids taken off the supporters board (comma or line separated). */
  HIDDEN_DONATIONS?: string
  /** The mailer Worker (workers/mailer), which sends feedback emails. */
  MAILER?: Fetcher
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
