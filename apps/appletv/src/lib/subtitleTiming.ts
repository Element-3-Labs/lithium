import type { ApiClient, Schemas } from '@lithium/api-client'
import { SAVE_AFTER_MS, SYNC_OUTCOME_MS, SYNC_QUIET_MS, trackName, unwrap } from '@lithium/core'
import { useEffect, useRef, useState } from 'react'

type Timing = Schemas['Timing']
type Track = Schemas['SubtitleTrack']

/**
 * The shown subtitle track's timing (web lib/subtitleTiming.ts): a subtitle file not synced yet is
 * synced to the voices when chosen, with a notice while it runs; nudges are saved after a pause;
 * each change bumps `version`, which fetches the track again (served retimed).
 */
export function useSubtitleTiming(api: ApiClient | null, session: string | undefined, track: Track | null | undefined) {
  const [timing, setTiming] = useState<Timing | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [outcome, setOutcome] = useState<Timing | null>(null)
  const [version, setVersion] = useState(0)
  const save = useRef<ReturnType<typeof setTimeout>>(undefined)
  const name = track?.url ? trackName(track.url) : null
  const at = api && session && name && track?.url?.includes('/api/v1/playback/') ? { session, name } : null
  const key = at ? `${at.session}/${at.name}` : null
  const keyRef = useRef(key)
  keyRef.current = key

  async function sync(again: boolean) {
    if (!at || !api) return
    const asked = key
    let shown = false
    const quiet = setTimeout(() => ((shown = true), setSyncing(true)), again ? 0 : SYNC_QUIET_MS)
    try {
      const next = await unwrap(api.POST('/api/v1/playback/{session}/subtitles/{name}/sync', { params: { path: at }, body: { again } }))
      if (keyRef.current !== asked) return
      setTiming(next)
      setVersion((v) => v + 1)
      if (shown) setOutcome(next)
    } catch {
      // Not synced: the track stays as served.
    } finally {
      clearTimeout(quiet)
      setSyncing(false)
    }
  }

  useEffect(() => {
    setTiming(null)
    setOutcome(null)
    clearTimeout(save.current)
    if (!at || !api) return
    const abort = new AbortController()
    if (track?.external) void sync(false)
    // Stopped with the track: a request left behind holds one of the few connections to the server.
    else void unwrap(api.GET('/api/v1/playback/{session}/subtitles/{name}/timing', { params: { path: at }, signal: abort.signal })).then((found) => !abort.signal.aborted && setTiming(found), () => {})
    return () => abort.abort()
  }, [key])

  useEffect(() => {
    if (!outcome) return
    const hide = setTimeout(() => setOutcome(null), SYNC_OUTCOME_MS)
    return () => clearTimeout(hide)
  }, [outcome])

  function nudge(ms: number) {
    if (!at || !api) return
    const offset = (timing?.offset_ms ?? 0) + ms
    setTiming({ offset_ms: offset, speed: timing?.speed ?? 1, source: 'hand' })
    clearTimeout(save.current)
    save.current = setTimeout(() => {
      void unwrap(api.PUT('/api/v1/playback/{session}/subtitles/{name}/timing', { params: { path: at }, body: { offset_ms: offset } }))
        .then(() => setVersion((v) => v + 1))
        .catch(() => {})
    }, SAVE_AFTER_MS)
  }

  function reset() {
    if (!at || !api) return
    clearTimeout(save.current)
    setTiming(null)
    void unwrap(api.DELETE('/api/v1/playback/{session}/subtitles/{name}/timing', { params: { path: at } }))
      .then(() => setVersion((v) => v + 1))
      .catch(() => {})
  }

  return { available: !!at, timing, syncing, outcome, version, nudge, reset, syncAgain: () => sync(true) }
}
