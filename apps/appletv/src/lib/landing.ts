import { useCallback, useState } from 'react'

/**
 * Keys land on content (web lib/focusFirstMedia.ts): the page's first tile takes the focus while it
 * loads, until something has had the focus; then rows loading or changing later don't take it.
 */
export function useLanding() {
  const [arrived, setArrived] = useState(false)
  const arrive = useCallback(() => setArrived(true), [])
  return { landing: !arrived, arrive }
}
