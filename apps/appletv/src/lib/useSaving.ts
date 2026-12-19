import { useCallback, useEffect, useRef, useState } from 'react'

export type SaveState = 'idle' | 'saving' | 'saved'
export type Saving = ReturnType<typeof useSaving>

/** How long a save button says "Saved" before it reads "Save" again. */
export const SAVED_FOR_MS = 2000

/**
 * web hooks/useSaving.ts. The state of one save button: `track(request)` shows "Saving…" while the request runs, then
 * "Saved" for 2 s. A failed request goes straight back to idle and rethrows, so the page shows
 * its error as before.
 */
export function useSaving() {
  const [state, setState] = useState<SaveState>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const track = useCallback(async <T,>(request: Promise<T>): Promise<T> => {
    clearTimeout(timer.current)
    setState('saving')
    try {
      const result = await request
      setState('saved')
      timer.current = setTimeout(() => setState('idle'), SAVED_FOR_MS)
      return result
    } catch (e) {
      setState('idle')
      throw e
    }
  }, [])

  return { state, track }
}
