// Feature requests and issue reports: what the website's and the app's forms accept (checked again by lithium.stream).
export const PLATFORMS = ['Web browser', 'macOS', 'Windows', 'Linux', 'Android TV / Google TV', 'Fire TV', 'Apple TV', 'Samsung TV', 'LG TV', 'Xbox', 'Server'] as const
export type Platform = (typeof PLATFORMS)[number]
export const TITLE_MAX = 120
export const TEXT_MAX = 4000
export const VERSION_MAX = 40
/** The app's diagnostic report attached to an issue, serialized: lithium.stream refuses more. */
export const DIAGNOSTICS_MAX = 256 * 1024

/** Where the apps' forms go. */
export const FEEDBACK_URL = 'https://lithium.stream/api/app-feedback'

/** Sends to lithium.stream; resolves to an error message, or null once it reached the team. */
export async function sendFeedback(body: Record<string, unknown>, fetchImpl: typeof fetch = fetch, url = FEEDBACK_URL): Promise<string | null> {
  let res: Response
  try {
    res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    return 'Couldn’t send. Check your connection and try again.'
  }
  if (res.ok) return null
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  return data.error ?? 'Something went wrong. Please try again.'
}
