import { throughCache } from '@lithium/core'
import { requireOptionalNativeModule } from 'expo'

/**
 * The read-ahead cache (modules/read-ahead): AVPlayer loads only a minute or so ahead, so a converted
 * stream plays from 127.0.0.1, where the next 10 minutes are kept loaded from the server. Missing in
 * a build without it, in Expo Go and on Android TV: the stream then plays from the server, as before.
 */
type StreamState = { gone: boolean; ended: boolean; stale: boolean; due: boolean }
const native = requireOptionalNativeModule<{ start(): Promise<number>; held(session: string, position: number): number; state(session: string): StreamState; answers(session: string): { failed: number; idle: number }; stop(session: string): void }>('ReadAhead')

let port = 0

/**
 * Makes sure the cache answers: at launch, before each film and when the app comes back (tvOS closes
 * its socket while the app is away). Milliseconds when it does.
 */
export async function startReadAhead() {
  port = (await native?.start().catch(() => 0)) ?? 0
}

/** A converted stream's URL through the cache when it's there; anything else as it is. */
export const readAheadUrl = (url: string, hls: boolean) => (hls ? throughCache(url, port) : url)

/** Seconds the cache holds past `position` (seconds in the stream), or null without the cache. */
export const held = (session: string, position: number): number | null => (native && port ? native.held(session, position) : null)

/**
 * `gone`: the server no longer has the stream (what's held still plays); `ended`: all of it is
 * converted, seeks stay in it. `stale`: AVPlayer opened it before that, and its loader stops at some
 * point (`ReadAhead.swift`); `due`: that point is about to come. Opened again, it plays to its end.
 */
export const streamState = (session: string): StreamState => (native && port ? native.state(session) : { gone: false, ended: false, stale: false, due: false })

/** For the wait report: the files the cache failed to give the player, and how long ago it last asked for one. */
export function cacheAnswers(session: string) {
  if (!native || !port) return {}
  const { failed, idle } = native.answers(session)
  return { cache_failed: failed, cache_idle_ms: Math.max(0, Math.round(idle * 1000)) }
}

/** The player closed: that session's cached segments go. */
export const stopReadAhead = (session: string) => native?.stop(session)
