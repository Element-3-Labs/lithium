export type Env = {
  TURNSTILE_SECRET: string
  /** The mailer Worker (workers/mailer), which sends feedback emails. */
  MAILER?: Fetcher
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
