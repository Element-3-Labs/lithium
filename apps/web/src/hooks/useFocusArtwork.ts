import type { Schemas } from '@lithium/api-client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useArtworkTheme } from './useArtworkTheme'

type Item = Schemas['Item']

/**
 * Plex Apple TV / Plexamp behaviour: the focused or hovered item tints the page and shows its backdrop.
 * Returns the item to show behind the grid (and its server's key) and a handler for tiles.
 */
export function useFocusArtwork() {
  const [shown, setShown] = useState<{ item: Item; server: string } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const feature = useCallback((item: Item | null, server: string) => {
    clearTimeout(timer.current)
    // A short delay keeps fast D-pad or mouse sweeps from flickering the theme.
    timer.current = setTimeout(() => setShown(item && { item, server }), item ? 120 : 400)
  }, [])
  useArtworkTheme(shown?.item.colors)
  useEffect(() => () => clearTimeout(timer.current), [])
  return { featured: shown?.item ?? null, featuredServer: shown?.server, feature }
}
