import { throughCache } from '@lithium/core'
import { Capacitor, registerPlugin } from '@capacitor/core'

/**
 * The iPhone app's read-ahead cache (`ReadAhead.swift`): Safari's own HLS (AVPlayer) loads only a
 * minute or so ahead, so a converted video plays from 127.0.0.1, where the next 10 minutes are kept
 * loaded from the server. Elsewhere (browsers, desktop, TVs: hls.js keeps 10 minutes itself) the
 * stream plays from the server.
 */
type Port = { start(): Promise<{ port: number }>; stop(options: { session: string }): Promise<void> }

const plugin = typeof window !== 'undefined' && Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('ReadAhead') ? registerPlugin<Port>('ReadAhead') : null
let port = 0
// Started at once, so it listens before the first film.
void plugin?.start().then((r) => (port = r.port), () => {})

/** A converted stream's URL through the cache in the iPhone app; anything else as it is. */
export const readAheadUrl = (url: string) => throughCache(url, port)

/** The player closed: that session's cached segments go. */
export const stopReadAhead = (session: string) => void plugin?.stop({ session }).catch(() => {})
