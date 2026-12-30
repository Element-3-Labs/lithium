import type { ApiClient, Schemas } from '@lithium/api-client'
import { providerImage, unwrap } from '@lithium/core'
import type { Found } from '@lithium/core/src/discover/cache'
import { motion } from '@lithium/tokens'
import { useFocusEffect } from 'expo-router'
import { type SharedValue, useSharedValue } from 'react-native-reanimated'
import { claimed, type Held, released } from './artStack'
import { createContext, type ReactNode, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { View, type ViewProps } from 'react-native'
import { colors, surfacesOf } from '@/theme'
import { artworkColors } from './artworkColors'
import { libraryCopy } from './discover'
import { useSettled } from './scene'
import { useSession } from './session'
import { stillIn } from './scrolling'

type Item = Schemas['Item']
type Palette = Schemas['Palette']

/** What a page features: its colours (`item.colors`) and the image behind it (a server path). */
export interface Art {
  palette?: Palette | null
  image?: string | null
  /** The server the image is on (its key); unset: the screen's own (`useSession`). */
  server?: string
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

type Actions = { claim: (owner: object, art: Art | null) => void; release: (owner: object) => void }
// Three contexts, so each change reaches only its readers: a new image only the backdrop, new colours
// only what reads the theme (most of the screen, so only when they really change).
const ArtContext = createContext<Art | null>(null)
const ThemeContext = createContext<Theme | null>(null)
/** The theme on the UI thread: the many tiles follow its colours there, with no render. */
const LiveThemeContext = createContext<SharedValue<Theme> | null>(null)
const ActionsContext = createContext<Actions | null>(null)

/** Holds what the page in front features (web: `useArtworkTheme` on `:root`, and the page's FocusBackdrop). */
export function ArtworkProvider({ children }: { children: ReactNode }) {
  const [held, setHeld] = useState<Held<Art>>([])
  // A transition: the focus moving on (the remote) goes first, the screen's new colours after.
  const claim = useCallback((owner: object, art: Art | null) => startTransition(() => setHeld((now) => claimed(now, owner, art))), [])
  // Only what this owner set goes: the newest still there shows (the next screen may have claimed already).
  const release = useCallback((owner: object) => startTransition(() => setHeld((now) => released(now, owner))), [])
  const art = held.at(-1)?.art ?? null
  // Turned off on this TV: Lithium's own colours stay everywhere (the backdrop still shows).
  const colours = artworkColors.use() ? art?.palette : null
  const theme = useMemo(() => themeOf(colours), [colours?.background, colours?.accent, colours?.text])
  const actions = useMemo(() => ({ claim, release }), [claim, release])
  const live = useSharedValue(theme)
  useEffect(() => {
    live.value = theme
  }, [theme, live])
  return (
    <ActionsContext.Provider value={actions}>
      <LiveThemeContext.Provider value={live}>
        <ThemeContext.Provider value={theme}>
          <ArtContext.Provider value={art}>{children}</ArtContext.Provider>
        </ThemeContext.Provider>
      </LiveThemeContext.Provider>
    </ActionsContext.Provider>
  )
}

function required<T>(value: T | null): T {
  if (!value) throw new Error('outside ArtworkProvider')
  return value
}

/** The colours of `palette` (null: Lithium's own) whatever is featured; `undefined`: the featured ones. For `OwnColors`. */
export function useOwnTheme(palette: Palette | null | undefined): Theme {
  const featured = useTheme()
  const allowed = artworkColors.use()
  return useMemo(() => (palette === undefined ? featured : themeOf(allowed ? palette : null)), [palette, allowed, featured])
}

/** What's inside has the colours of `theme` (`useOwnTheme`): the player, in its logo's or its song's. */
export function OwnColors({ theme, children }: { theme: Theme; children: ReactNode }) {
  const live = useSharedValue(theme)
  useEffect(() => {
    live.value = theme
  }, [theme, live])
  return (
    <LiveThemeContext.Provider value={live}>
      <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
    </LiveThemeContext.Provider>
  )
}

/** The current colours (the artwork's, else the default theme). */
export const useTheme = () => required(useContext(ThemeContext))
/** The current colours as a shared value, for animated styles (`useAnimatedStyle`). */
export const useLiveTheme = () => required(useContext(LiveThemeContext))

/**
 * The screen's colours read in a leaf: only this part redraws when the artwork recolours the screen, not the
 * page around it (a page reading `useTheme()` itself redraws every row at each focus that features a title).
 */
export function Themed({ children }: { children: (theme: Theme) => ReactNode }) {
  return children(useTheme())
}

/** A view filled with one of the screen's surfaces (see `Themed`); its children don't redraw with it. */
export function ThemedView({ surface = 'surface', style, ...props }: ViewProps & { surface?: 'surface' | 'surfaceRaised' }) {
  const theme = useTheme()
  return <View {...props} style={[style, { backgroundColor: theme[surface] }]} />
}
/** What is featured now: the backdrop shows its image. */
export const useFeatured = () => useContext(ArtContext)

/**
 * What a page featured stays until the next page's cross-fade is over and it featured its own: the backdrop
 * changes once (not at all for the title just featured on Home), and not in the animation's frames.
 */
const LINGER = motion.page * 2

/**
 * Features `art` while this screen is in front (web: a page's palette and backdrop, until it unmounts),
 * from the end of its cross-fade (`LINGER`).
 */
export function useArtwork(art: Art | null) {
  const { claim, release } = required(useContext(ActionsContext))
  const { key: server } = useSession()
  const owner = useRef({}).current
  const key = JSON.stringify(art) + server
  const settled = useSettled()
  const lingering = useRef<ReturnType<typeof setTimeout>>(undefined)
  useFocusEffect(
    useCallback(() => {
      if (!settled) return
      clearTimeout(lingering.current)
      claim(owner, art && { server, ...art })
      return () => void (lingering.current = setTimeout(() => release(owner), LINGER))
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `art`
    }, [key, owner, claim, release, settled]),
  )
}

/** Palettes of provider artwork, by image URL (the server computes them; asked once). */
const palettes = new Map<string, Promise<Palette | null>>()
function paletteOf(api: ApiClient, url: string): Promise<Palette | null> {
  let palette = palettes.get(url)
  if (!palette) {
    palette = unwrap(api.GET('/api/v1/artwork/palette', { params: { query: { url } } })).catch(() => null)
    palettes.set(url, palette)
  }
  return palette
}

/**
 * How long focus rests on a tile before it's featured: longer than the web's 120 ms (`motion.featureIn`),
 * as each feature loads a new backdrop and recolours the screen, too much for a TV between presses.
 */
const FEATURE_AFTER = 350

/**
 * The focused tile features its item (web `useFocusArtwork`): after a 350 ms settle, cleared 400 ms after
 * focus leaves, so sweeping a row doesn't flicker. Without one featured, `fallback` (the page's own art) shows.
 * `featureTitle` features a provider title (Discover, Calendar, Search): the library's copy when this server
 * has one, else the provider's artwork and its colours.
 */
export function useFocusArtwork(fallback: Art | null = null) {
  const { api, key: server } = useSession()
  const { claim, release } = required(useContext(ActionsContext))
  // The focused tile is claimed on its own, over the page's art (`useArtwork(fallback)`), straight from
  // the timer: no state of the page's, which would render the whole page (every row) at each feature.
  const owner = useRef({}).current
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wanted = useRef<object | null>(null)
  const show = useCallback(
    (art: Art | null, on: boolean) => {
      clearTimeout(timer.current)
      // The new colours and backdrop wait for the scroll to the tile to be over: a recolour during it makes it stutter.
      const apply = () => {
        const wait = stillIn()
        if (wait) timer.current = setTimeout(apply, wait)
        else if (art) claim(owner, { server, ...art })
        else release(owner)
      }
      timer.current = setTimeout(apply, on ? FEATURE_AFTER : motion.featureOut)
    },
    [claim, release, owner, server],
  )
  /** `item` (on `server`, else the screen's) got the focus (`on`) or lost it; losing it is ignored once another tile has it, whichever event comes first. */
  const feature = useCallback(
    (item: Item, on: boolean, server?: string) => {
      if (!on && wanted.current !== item) return
      wanted.current = on ? item : null
      show(on ? { ...artOf(item), ...(server && { server }) } : null, on)
    },
    [show],
  )
  const featureTitle = useCallback(
    (title: Found, on: boolean) => {
      if (!on) {
        if (wanted.current !== title) return
        wanted.current = null
        return show(null, false)
      }
      wanted.current = title
      void libraryCopy(api, title).then(async (copy) => {
        if (wanted.current !== title) return
        if (copy) return show(artOf(copy), true)
        const image = title.backdrop ?? title.poster
        const poster = providerImage(title.poster, 342)
        const palette = poster ? await paletteOf(api, poster) : null
        if (wanted.current === title) show(image ? { image, palette } : null, true)
      })
    },
    [api, show],
  )
  // Leaving the screen: what it featured goes with it (its tile is focused again when it's back).
  useFocusEffect(
    useCallback(
      () => () => {
        clearTimeout(timer.current)
        wanted.current = null
        timer.current = setTimeout(() => release(owner), LINGER)
      },
      [owner, release],
    ),
  )
  useArtwork(fallback)
  return { feature, featureTitle }
}

/** An item's colours and the image to show behind it: its backdrop, else its poster. */
export const artOf = (item: Item): Art => ({ palette: item.colors, image: item.backdrop_url ?? item.poster_url })
