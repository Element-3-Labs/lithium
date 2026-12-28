import { useEffect, useMemo, useState } from 'react'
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

/** How long the cover that leaves stays drawn: the wait for the new picture, then its fade (500 ms). */
const DRAWN_MS = 1600

/**
 * The cover the open player drew last. Kept here: each song draws the player again, so the new one
 * learns from it what to leave. Closed, there's nothing to leave.
 */
let drawn: Art | null = null
nowPlaying.subscribe(() => {
  if (!nowPlaying.get()) drawn = null
})

/** The cover drag went through: the next cover is already in place, only what's behind it fades. */
let slid = false
export const coverSlid = () => void (slid = true)

const pictureOf = (art: Art) => `${art.server ?? ''} ${art.poster ?? ''}`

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
