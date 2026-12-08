import type { ApiClient } from '@lithium/api-client'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { entryLine } from '@lithium/core'
import { queue } from './queue'
import { createStore } from './store'

export type FeedbackKind = 'feature' | 'issue'

/** The open feedback dialog (web lib/feedback.ts `feedbackOpen`), mounted once in the shell. */
export const feedbackOpen = createStore<FeedbackKind | null>(null)

/** This app's version, as an issue reports it (app.json). */
export const appVersion = () => Constants.expoConfig?.version ?? 'unknown'

/**
 * The diagnostic report an issue carries when "Include diagnostics" is on (web lib/diagnostics.ts,
 * for what a TV app knows): the app and device, what plays, and the server's state.
 * shortcut: no recent pages, buttons or errors; the web records them as the person goes, which this
 * app doesn't yet.
 */
export async function buildReport(api: ApiClient, server: string | null): Promise<Record<string, unknown>> {
  const playing = queue.get()
  const entry = playing?.items[playing.index]
  // Within 5 s, as the web asks (AbortSignal.timeout isn't in every React Native).
  const late = new Promise<Record<string, unknown>>((done) => setTimeout(() => done({ error: 'no answer within 5 s' }), 5000))
  const asked = api
    .GET('/api/v1/diagnostics')
    .then(({ data, response }): Record<string, unknown> => data ?? { error: `HTTP ${response.status}` })
    .catch((e: unknown) => ({ error: String(e) }))
  const diagnostics = await Promise.race([asked, late])
  return {
    app: { platform: 'Apple TV', version: appVersion() },
    device: { os: Platform.OS, version: Platform.Version, tv: Platform.isTV },
    playing: entry && playing ? { title: entry.item.title, line: entryLine(entry), paused: playing.paused } : null,
    server: { address: server ? (/^https:/.test(server) ? 'https' : 'http') : null, diagnostics },
  }
}
