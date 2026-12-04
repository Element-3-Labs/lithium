export type Env = { DB: D1Database; STRIPE_SECRET_KEY: string; STRIPE_WEBHOOK_SECRET: string }

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
