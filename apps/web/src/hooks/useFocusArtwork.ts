import type { Schemas } from '@lithium/api-client'
import { providerImage, unwrap } from '@lithium/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Found } from '@/lib/discover/cache'
import { libraryCopy } from '@/lib/discover/servers'
import { api, useServers } from '@/lib/servers'
import { useArtworkTheme } from './useArtworkTheme'

type Item = Schemas['Item']
type Palette = Schemas['Palette']
type Shown = { item: Item; server: string } | { image: string; colors: Palette | null }

/** Palettes of provider artwork, by image URL (the server computes them; asked once). */
const palettes = new Map<string, Promise<Palette | null>>()
function paletteOf(server: string, url: string): Promise<Palette | null> {
  let palette = palettes.get(url)
  if (!palette) {
    palette = unwrap(api(server).GET('/api/v1/artwork/palette', { params: { query: { url } } })).catch(() => null)
    palettes.set(url, palette)
  }
  return palette
}

/**
 * Plex Apple TV / Plexamp behaviour: the focused or hovered item tints the page and shows its backdrop.
 * `feature` takes a library item; `featureTitle` a provider title (Discover, Calendar, Search): its
 * library copy when a server has one, else the provider's artwork and its colours.
 */
export function useFocusArtwork() {
  const servers = useServers()
  const [shown, setShown] = useState<Shown | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** The provider title last hovered: an answer for another one comes too late. */
  const hovered = useRef<string | null>(null)
  const show = useCallback((next: Shown | null) => {
    clearTimeout(timer.current)
    // A short delay keeps fast D-pad or mouse sweeps from flickering the theme.
    timer.current = setTimeout(() => setShown(next), next ? 120 : 400)
  }, [])
  const feature = useCallback((item: Item | null, server: string) => {
    hovered.current = null
    show(item && { item, server })
  }, [show])
  const keys = servers.map((s) => s.key).join(' ')
  const featureTitle = useCallback(
    (title: Found | null) => {
      hovered.current = title?.ref ?? null
      if (!title) return show(null)
      const list = keys.split(' ').filter(Boolean)
      void libraryCopy(list, title).then(async (copy) => {
        if (hovered.current !== title.ref) return
        if (copy) return show(copy)
        const image = providerImage(title.backdrop ?? title.poster, 1280)
        const poster = providerImage(title.poster, 342)
        if (!image || !list[0]) return show(null)
        const colors = poster ? await paletteOf(list[0], poster) : null
        if (hovered.current === title.ref) show({ image, colors })
      })
    },
    [keys, show],
  )
  useArtworkTheme(shown && 'item' in shown ? shown.item.colors : shown?.colors)
  useEffect(() => () => clearTimeout(timer.current), [])
  return {
    featured: shown && 'item' in shown ? shown.item : null,
    featuredServer: shown && 'item' in shown ? shown.server : undefined,
    /** A provider title's artwork (a full URL), when it is the one shown. */
    featuredImage: shown && 'image' in shown ? shown.image : null,
    feature,
    featureTitle,
  }
}
