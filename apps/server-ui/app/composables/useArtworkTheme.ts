import type { Schemas } from '@lithium/api-client'

type Palette = Schemas['Palette']

const PROPERTIES = { background: '--art-bg', accent: '--art-accent', text: '--art-accent-fg' } as const

/** Applies an artwork palette to the whole page (Plexamp-style); `null` restores the default theme. */
export function applyArtwork(palette: Palette | null | undefined) {
  const root = document.documentElement.style
  for (const [key, property] of Object.entries(PROPERTIES)) {
    const value = palette?.[key as keyof Palette]
    if (value) root.setProperty(property, value)
    else root.removeProperty(property)
  }
}

/** Follows `palette` while the calling component is mounted, then restores the default theme. */
export function useArtworkTheme(palette: () => Palette | null | undefined) {
  watch(palette, applyArtwork, { immediate: true })
  onBeforeUnmount(() => applyArtwork(null))
}
