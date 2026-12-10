import type { ApiClient } from '@lithium/api-client'
import { type Equalizer, OFF, PRESETS, unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { useServerEvents } from '@/lib/events'
import { createStore } from '@/lib/store'

export { type Equalizer, OFF }

/** The presets to choose for all music: built-in, the person's own, and their own curve (made on another device). */
export const presetOptions = (eq: Equalizer) => [
  ...PRESETS.map((p) => ({ value: p.id, label: p.name })),
  ...(eq.custom ?? []).map((p) => ({ value: p.id, label: p.name })),
  { value: 'custom', label: 'Custom (your own curve)' },
]

/**
 * The person's music equalizer on each server (web lib/equalizer.ts), by server key. The server
 * applies it to songs while converting them: AVPlayer has no equalizer of its own.
 */
export const equalizers = createStore<Record<string, Equalizer>>({})

function load(server: string, api: ApiClient) {
  // Unreadable: songs play without it rather than not at all.
  unwrap(api.GET('/api/v1/me/equalizer')).then(
    (eq) => equalizers.set((all) => ({ ...all, [server]: eq })),
    () => equalizers.set((all) => ({ ...all, [server]: all[server] ?? OFF })),
  )
}

/**
 * The person's equalizer on server `server` (a key): read once, and again when their data changes
 * there (set on another device: `me.synced`). Undefined until first read.
 */
export function useEqualizer(server: string, api: ApiClient): Equalizer | undefined {
  const all = equalizers.use()
  useEffect(() => {
    if (!equalizers.get()[server]) load(server, api)
  }, [server, api])
  useServerEvents((event) => {
    if (event.type === 'me.synced') load(server, api)
  }, server)
  return all[server]
}
