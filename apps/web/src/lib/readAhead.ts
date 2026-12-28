import { throughCache } from '@lithium/core'
import { Capacitor, registerPlugin } from '@capacitor/core'

/**
 * The iPhone app's read-ahead cache (`ReadAhead.swift`): Safari's own HLS (AVPlayer) loads only a
 * minute or so ahead, so a converted video plays from 127.0.0.1, where the next 10 minutes are kept
 * loaded from the server. Elsewhere (browsers, desktop, TVs: hls.js keeps 10 minutes itself) the
 * stream plays from the server.
 */
type Port = {
  start(): Promise<{ port: number }>
  state(options: { session: string; position: number }): Promise<{ gone: boolean; stale: boolean; due: boolean; held: number }>
  stop(options: { session: string }): Promise<void>
}

const plugin = typeof window !== 'undefined' && Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('ReadAhead') ? registerPlugin<Port>('ReadAhead') : null
// Started at once, so it listens before the first film.
void plugin?.start().catch(() => {})

/**
 * A converted stream's URL through the cache in the iPhone app; anything else as it is. The cache is
 * asked each time whether it answers: iOS closes its socket while the app is away.
 */
export async function readAheadUrl(url: string): Promise<string> {
  const port = await plugin?.start().then((r) => r.port, () => 0)
  return throughCache(url, port ?? 0)
}

/** Whether the server no longer has the stream, whether AVPlayer opened it before its conversion was finished (`stale`: opened again, it's an ordinary film) and is about to stop loading it (`due`, `ReadAhead.swift`), and the seconds past `position` that still play; null without the cache. */
export const streamState = async (session: string, position: number) => (await plugin?.state({ session, position }).catch(() => null)) ?? null

/** The player closed: that session's cached segments go. */
export const stopReadAhead = (session: string) => void plugin?.stop({ session }).catch(() => {})
