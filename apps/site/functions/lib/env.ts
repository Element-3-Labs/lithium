export type Env = {
  TURNSTILE_SECRET: string
  /** Open Collective account slugs taken off the supporters board (comma or line separated). */
  HIDDEN_BACKERS?: string
  /** The mailer Worker (workers/mailer), which sends feedback emails. */
  MAILER?: Fetcher
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
