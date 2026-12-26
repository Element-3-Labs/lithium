import { throughCache } from '@lithium/core'
import { requireOptionalNativeModule } from 'expo'

/**
 * The read-ahead cache (modules/read-ahead): AVPlayer loads only a minute or so ahead, so a converted
 * stream plays from 127.0.0.1, where the next 10 minutes are kept loaded from the server. Missing in
 * a build without it, in Expo Go and on Android TV: the stream then plays from the server, as before.
 */
const native = requireOptionalNativeModule<{ start(): Promise<number>; held(session: string, position: number): number; stop(session: string): void }>('ReadAhead')

let port = 0

/** Starts the cache at launch, so it listens before the first film. */
export async function startReadAhead() {
  port = (await native?.start().catch(() => 0)) ?? 0
}

/** A converted stream's URL through the cache when it's there; anything else as it is. */
export const readAheadUrl = (url: string, hls: boolean) => (hls ? throughCache(url, port) : url)

/** Seconds the cache holds past `position` (seconds in the stream), or null without the cache. */
export const held = (session: string, position: number): number | null => (native && port ? native.held(session, position) : null)

/** The player closed: that session's cached segments go. */
export const stopReadAhead = (session: string) => native?.stop(session)
