import { loadSubtitle } from '@lithium/core'
import { useEffect, useRef, useState } from 'react'

/**
 * What a `<track>` loads for the text subtitle at `url`: its cues, fetched here rather than by the
 * element, which can't show the first ones before the rest (`loadSubtitle`), nor let go of a request
 * its player no longer needs (it kept one of the few connections to the server, for as long as the
 * server read the track). `local`: this device's copy, loaded by the element as it is.
 */
export function useSubtitleUrl(url: string | null, local: boolean, position: () => number): string | null {
  const [shown, setShown] = useState<string | null>(null)
  const at = useRef(position)
  at.current = position
  const track = url?.split('?')[0]
  // Another track: the one before goes at once; the same one retimed stays until its new cues come.
  useEffect(() => setShown(null), [track])
  useEffect(() => {
    if (!url || local) return
    const abort = new AbortController()
    loadSubtitle(url, at.current(), abort.signal, (vtt) => setShown(URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' })))).catch(() => {})
    return () => abort.abort()
  }, [url, local])
  // Each one is let go once another takes its place.
  useEffect(() => () => void (shown && URL.revokeObjectURL(shown)), [shown])
  return local ? url : shown
}
