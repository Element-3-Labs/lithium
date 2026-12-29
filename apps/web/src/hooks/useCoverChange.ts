import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { nowPlaying } from '@/lib/nowPlaying'

/** A cover the full player draws: its picture, and its place in the queue. */
export interface Art {
  server?: string
  poster?: string | null
  index: number
}
/** From one cover to the next: the one that leaves, whether it goes back, and whether a finger already slid the new one in. */
export interface CoverChange {
  from: Art
  back: boolean
  slid: boolean
}

/** How long the change waits for the new pictures; later (a slow server), it goes without them. */
const WAIT_MS = 800
/** How long the cover that leaves stays drawn: the wait, then its fade (500 ms). */
const DRAWN_MS = 1600

/**
 * The cover the open player drew last. Kept here: a preview between two songs takes the player away,
 * and the next one learns from it what to leave. Closed, there's nothing to leave.
 */
let drawn: Art | null = null
nowPlaying.subscribe(() => {
  if (!nowPlaying.get()) drawn = null
})

/** The cover drag went through: the next cover is already in place, only what's behind it fades. */
let slid = false
export const coverSlid = () => void (slid = true)

export const pictureOf = (art: Pick<Art, 'server' | 'poster'>) => `${art.server ?? ''} ${art.poster ?? ''}`

/**
 * The change of cover under way in the open player, null once it's over, or when the picture is the
 * same (the next song of an album). `back`: the way the queue says it went; else its index tells.
 */
export function useCoverChange(open: boolean, art: Art, back?: boolean): CoverChange | null {
  const picture = pictureOf(art)
  const change = useMemo(
    // shortcut: from the index alone, wrapping around (Repeat all) reads as the other way; another app's report would have to say.
    () => (open && drawn && pictureOf(drawn) !== picture ? { from: drawn, back: back ?? art.index < drawn.index, slid } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- decided once, as the picture changes
    [open, picture],
  )
  useEffect(() => {
    if (open) drawn = art
    slid = false
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `picture` and the index stand for `art`
  }, [open, picture, art.index])
  const [over, setOver] = useState<CoverChange | null>(null)
  useEffect(() => {
    if (!change) return
    const done = setTimeout(() => setOver(change), DRAWN_MS)
    return () => clearTimeout(done)
  }, [change])
  return change === over ? null : change
}

/** The pictures a change waits for: the cover (unless it's already in place, or not drawn) and the blurred one. */
export type Part = 'cover' | 'backdrop'

/**
 * Whether `change` may move: once the new pictures are decoded, so that what slides in is the picture
 * and never its empty frame. `arrived` is called by each picture when it can be drawn.
 */
export function useArrival(change: CoverChange | null, art: Art, needs: Part[]) {
  const picture = pictureOf(art)
  const [there, setThere] = useState<Partial<Record<Part, string>>>({})
  const [begun, setBegun] = useState<CoverChange | null>(null)
  const arrived = useCallback((part: Part) => setThere((was) => (was[part] === picture ? was : { ...was, [part]: picture })), [picture])
  const ready = needs.every((part) => there[part] === picture)
  useLayoutEffect(() => {
    if (!change) return
    if (ready) return setBegun(change)
    const late = setTimeout(() => setBegun(change), WAIT_MS)
    return () => clearTimeout(late)
  }, [change, ready])
  return { moving: !!change && begun === change, arrived }
}

/**
 * Pictures in a list, each with a key that follows it from one place to another (the next cover
 * becomes the playing one, the playing one leaves): its element stays, already decoded. The first
 * of `list` have first claim on a picture there several times. Sorted, so none is moved in the page
 * (that would start its animation again).
 */
export function keyed<T extends Pick<Art, 'server' | 'poster'>>(list: T[]): (T & { key: string })[] {
  const count = new Map<string, number>()
  return list
    .map((art) => {
      const picture = pictureOf(art)
      const n = count.get(picture) ?? 0
      count.set(picture, n + 1)
      return { ...art, key: `${picture}#${n}` }
    })
    .sort((a, b) => (a.key < b.key ? -1 : 1))
}
