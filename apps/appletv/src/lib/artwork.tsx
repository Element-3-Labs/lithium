import type { Schemas } from '@lithium/api-client'
import { motion } from '@lithium/tokens'
import { useFocusEffect } from 'expo-router'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { colors, surfacesOf } from '@/theme'

type Item = Schemas['Item']
type Palette = Schemas['Palette']

/** What a page features: its colours (`item.colors`) and the image behind it (a server path). */
export interface Art {
  palette?: Palette | null
  image?: string | null
}

/** The colours everything reads: the web's `--background`, `--surface`, … with an artwork palette applied. */
export type Theme = ReturnType<typeof themeOf>
function themeOf(palette: Palette | null | undefined) {
  const ground = palette?.background || colors.background
  return {
    ...colors,
    background: ground,
    ...surfacesOf(ground),
    accent: palette?.accent || colors.accent,
    accentForeground: palette?.text || colors.accentForeground,
  }
}

const Context = createContext<{ art: Art | null; theme: Theme; claim: (owner: object, art: Art | null) => void; release: (owner: object) => void } | null>(null)

/** Holds what the page in front features (web: `useArtworkTheme` on `:root`, and the page's FocusBackdrop). */
export function ArtworkProvider({ children }: { children: ReactNode }) {
  const [held, setHeld] = useState<{ owner: object; art: Art | null } | null>(null)
  const claim = useCallback((owner: object, art: Art | null) => setHeld({ owner, art }), [])
  // Only the screen that set it clears it: the next one may have claimed it already.
  const release = useCallback((owner: object) => setHeld((now) => (now?.owner === owner ? null : now)), [])
  const art = held?.art ?? null
  const theme = useMemo(() => themeOf(art?.palette), [art?.palette?.background, art?.palette?.accent, art?.palette?.text])
  const value = useMemo(() => ({ art, theme, claim, release }), [art, theme, claim, release])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

function useArtworkContext() {
  const context = useContext(Context)
  if (!context) throw new Error('outside ArtworkProvider')
  return context
}

/** The current colours (the artwork's, else the default theme). */
export const useTheme = () => useArtworkContext().theme
/** What is featured now: the backdrop shows its image. */
export const useFeatured = () => useArtworkContext().art

/** Features `art` while this screen is in front (web: a page's palette and backdrop, until it unmounts). */
export function useArtwork(art: Art | null) {
  const { claim, release } = useArtworkContext()
  const owner = useRef({}).current
  const key = JSON.stringify(art)
  useFocusEffect(
    useCallback(() => {
      claim(owner, art)
      return () => release(owner)
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `art`
    }, [key, owner, claim, release]),
  )
}

/**
 * The focused tile features its item (web `useFocusArtwork`): after a 120 ms settle, cleared 400 ms after
 * focus leaves, so sweeping a row doesn't flicker. Without one featured, `fallback` (the page's own art) shows.
 */
export function useFocusArtwork(fallback: Art | null = null) {
  const [featured, setFeatured] = useState<Item | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wanted = useRef<Item | null>(null)
  /** `item` got the focus (`on`) or lost it; losing it is ignored once another tile has it, whichever event comes first. */
  const feature = useCallback((item: Item, on: boolean) => {
    if (!on && wanted.current !== item) return
    const next = on ? item : null
    wanted.current = next
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setFeatured(next), on ? motion.featureIn : motion.featureOut)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  useArtwork(featured ? artOf(featured) : fallback)
  return { featured, feature }
}

/** An item's colours and the image to show behind it: its backdrop, else its poster. */
export const artOf = (item: Item): Art => ({ palette: item.colors, image: item.backdrop_url ?? item.poster_url })
