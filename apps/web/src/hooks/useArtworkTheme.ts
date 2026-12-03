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

/**
 * Follows `palette` while the calling component is mounted, then puts back the colours it
 * replaced (a page's, under the player). Without a palette, the colours around it stay.
 */
export function useArtworkTheme(palette: Palette | null | undefined) {
  // Turned off on this device: the default theme stays everywhere.
  const on = artworkColors.use()
  const { background, accent, text } = (on && palette) || {}
  useEffect(() => {
    if (!background && !accent && !text) return
    const style = document.documentElement.style
    const read = () => Object.fromEntries(Object.entries(PROPERTIES).map(([key, property]) => [key, style.getPropertyValue(property)]))
    const before = read()
    applyArtwork({ background, accent, text })
    const mine = JSON.stringify(read())
    return () => {
      // Someone else changed them since (the page under it unmounted first): leave theirs.
      if (JSON.stringify(read()) === mine) applyArtwork(before)
    }
  }, [background, accent, text])
}
