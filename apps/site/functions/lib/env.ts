export type Env = {
  TURNSTILE_SECRET: string
  /** The mailer Worker (workers/mailer), which sends feedback emails. */
  MAILER?: Fetcher
  /** A classic token of an Element-3-Labs owner (read:org, read:user), to read the sponsors for the board. */
  GITHUB_SPONSORS_TOKEN?: string
  /** A fine-grained token with Issues: read and write on Element-3-Labs/lithium only, to post feedback as issues. */
  GITHUB_ISSUES_TOKEN?: string
  /** Diagnostic reports of issues posted on GitHub, kept privately for the team and its agent (see `api/reports/[id].ts`). */
  REPORTS?: KVNamespace
  /** The secret that reads a kept report (`Authorization: Bearer …`). */
  REPORTS_TOKEN?: string
  /** GitHub logins kept off the supporters board. */
  HIDDEN_SPONSORS?: string
  /** The PostHog (EU) project key the servers' anonymous usage counts go to (`api/usage.ts`); unset: counts are accepted and dropped. */
  POSTHOG_USAGE_KEY?: string
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
