export type Env = {
  DB: D1Database
  STRIPE_SECRET_KEY: string
  STRIPE_WEBHOOK_SECRET: string
  TURNSTILE_SECRET: string
  /** The mailer Worker (workers/mailer), bound once Cloudflare Email is set up. */
  MAILER?: Fetcher
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
