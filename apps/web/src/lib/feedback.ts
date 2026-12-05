import type { Platform } from '@lithium/core'
import { shell } from './connection'
import { createStore } from './store'

export const FEEDBACK_URL = import.meta.env.VITE_FEEDBACK_URL ?? 'https://lithium.stream/api/app-feedback'

/** Where an issue happens, as the feedback form's "Where?" list names it. */
export function feedbackPlatform(current = shell(), ua = navigator.userAgent): Platform {
  switch (current?.platform) {
    case undefined:
      return 'Web browser'
    case 'desktop':
      return /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : 'Linux'
    // Amazon's Fire TV models all start with AFT.
    case 'android':
      return /\bAFT/.test(ua) ? 'Fire TV' : 'Android TV / Google TV'
    case 'tizen':
      return 'Samsung TV'
    case 'webos':
      return 'LG TV'
    case 'xbox':
      return 'Xbox'
  }
}

export type FeedbackKind = 'feature' | 'issue'

/** The open feedback dialog (one, in the default layout) and what gets focus back when it closes. */
export const feedbackOpen = createStore<{ kind: FeedbackKind; opener: Element | null } | null>(null)

export const openFeedback = (kind: FeedbackKind, opener: Element | null = document.activeElement) => feedbackOpen.set({ kind, opener })

/** Sends to lithium.stream; resolves to an error message, or null once it reached the team. */
export async function sendFeedback(body: Record<string, string>, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  let res: Response
  try {
    res = await fetchImpl(FEEDBACK_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    return 'Couldn’t send. Check your connection and try again.'
  }
  if (res.ok) return null
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  return data.error ?? 'Something went wrong. Please try again.'
}
