import { FEEDBACK_URL as LITHIUM_STREAM, type Platform, sendFeedback as send } from '@lithium/core'
import { shell } from './connection'
import { api, servers } from './servers'
import { createStore } from './store'

export const FEEDBACK_URL = import.meta.env.VITE_FEEDBACK_URL ?? LITHIUM_STREAM

/** Where an issue happens, as the feedback form's "Where?" list names it. */
export function feedbackPlatform(current = shell(), ua = navigator.userAgent): Platform {
  switch (current?.platform) {
    case undefined:
      return 'Web browser'
    case 'desktop':
      return /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : 'Linux'
    // Amazon's Fire TV models all start with AFT.
    case 'android':
      return !current.tv ? 'Android phone / tablet' : /\bAFT/.test(ua) ? 'Fire TV' : 'Android TV / Google TV'
    case 'ios':
      return 'iPhone / iPad'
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

/** Sends to lithium.stream (or the build's own address); see core. */
export const sendFeedback = (body: Record<string, unknown>, fetchImpl: typeof fetch = fetch) => send(body, fetchImpl, FEEDBACK_URL)

/** Each signed-in server's diagnostics (`/api/v1/diagnostics`), or why it couldn't say, within 5 s. */
export async function serverDiagnostics(list = servers.get().filter((s) => s.user)): Promise<Record<string, unknown>> {
  const answers = await Promise.all(
    list.map(async (s): Promise<[string, unknown]> => {
      try {
        const { data, response } = await api(s.key).GET('/api/v1/diagnostics', { signal: AbortSignal.timeout(5000) })
        return [s.key, data ?? { error: `HTTP ${response.status}` }]
      } catch (e) {
        return [s.key, { error: String(e) }]
      }
    }),
  )
  return Object.fromEntries(answers)
}
