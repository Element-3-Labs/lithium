// Feature requests and issue reports: what the website's and the app's forms accept (checked again by lithium.stream).
export const PLATFORMS = ['Web browser', 'macOS', 'Windows', 'Linux', 'iPhone / iPad', 'Android phone / tablet', 'Android TV / Google TV', 'Fire TV', 'Apple TV', 'Samsung TV', 'LG TV', 'Xbox', 'Server'] as const
export type Platform = (typeof PLATFORMS)[number]
export const TITLE_MAX = 120
export const TEXT_MAX = 4000
export const VERSION_MAX = 40
/** The app's diagnostic report attached to an issue, serialized: lithium.stream refuses more. */
export const DIAGNOSTICS_MAX = 256 * 1024

/** Where the apps' forms go. */
export const FEEDBACK_URL = 'https://lithium.stream/api/app-feedback'

/** The public GitHub issue a message was posted as. */
export type FeedbackIssue = { number: number; url: string }

/** Sends to lithium.stream; resolves to why it failed, or, once it reached the team, the GitHub issue it became (if any). */
export async function sendFeedback(body: Record<string, unknown>, fetchImpl: typeof fetch = fetch, url = FEEDBACK_URL): Promise<{ error: string } | { issue?: FeedbackIssue }> {
  let res: Response
  try {
    res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    return { error: 'Couldn’t send. Check your connection and try again.' }
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; issue?: { number?: unknown; url?: unknown } }
  if (!res.ok) return { error: data.error ?? 'Something went wrong. Please try again.' }
  const issue = data.issue
  return typeof issue?.number === 'number' && typeof issue.url === 'string' && issue.url.startsWith('https://github.com/') ? { issue: { number: issue.number, url: issue.url } } : {}
}
