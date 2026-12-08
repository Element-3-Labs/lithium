import type { Schemas } from '@lithium/api-client'
import { useEffect } from 'react'
import { artworkColors } from '@/lib/artworkColors'

type Palette = Schemas['Palette']

const PROPERTIES = { background: '--art-bg', accent: '--art-accent', text: '--art-accent-fg' } as const

/** Applies an artwork palette to the whole page (Plexamp-style); `null` restores the default theme. */
export function applyArtwork(palette: Partial<Palette> | null | undefined) {
  const root = document.documentElement.style
  for (const [key, property] of Object.entries(PROPERTIES)) {
    const value = palette?.[key as keyof Palette]
    if (value) root.setProperty(property, value)
    else root.removeProperty(property)
  }
}

/** The palettes of what's mounted and wants one, oldest first: the newest is applied. */
const layers: Partial<Palette>[] = []

/**
 * Follows `palette` while the calling component is mounted. When it goes, the newest palette still
 * wanted shows (a page's, under the player), else the default theme: never the colours of
 * something already gone, whatever order they close in. Without a palette, the colours around it stay.
 */
export function useArtworkTheme(palette: Palette | null | undefined) {
  // Turned off on this device: the default theme stays everywhere.
  const on = artworkColors.use()
  const { background, accent, text } = (on && palette) || {}
  useEffect(() => {
    if (!background && !accent && !text) return
    const layer = { background, accent, text }
    layers.push(layer)
    applyArtwork(layer)
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      applyArtwork(layers.at(-1) ?? null)
    }
  }, [background, accent, text])
}
