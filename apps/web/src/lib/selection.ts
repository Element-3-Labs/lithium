import type { Schemas } from '@lithium/api-client'
import { builtinKinds, isMusic, isQueueable, mediaKind } from '@lithium/core'
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MONITORED_KINDS, monitoredNow } from './monitoring'
import { watchStates } from './watchState'

type Item = Schemas['Item']

/** One item of a list, with the server it comes from. */
export type Picked = { server: string; item: Item }

export const pickedKey = (p: Picked) => `${p.server}:${p.item.id}`

/** The item with the watched mark and resume position last known here (lists keep what they loaded). */
export const watchNow = (p: Picked) => ({ ...p.item, ...watchStates.get()[pickedKey(p)] })

/** Several rows of a list picked at once, to act on all of them (the bar under the list). */
export type Selection<T = Picked> = {
  selecting: boolean
  picked: T[]
  has: (p: T) => boolean
  /** Ticks or unticks `p`; `range` ticks everything from the last one ticked to it (Shift). */
  toggle: (p: T, range?: boolean) => void
  start: () => void
  stop: () => void
  all: () => void
  clear: () => void
}

/** The list's selection, for its tiles (`PosterTile`) and its bar (`SelectionBar`). */
export const SelectionContext = createContext<Selection | null>(null)

/** Selecting in `list` (the rows shown, in order; `keyOf` tells them apart). Escape ends it. */
export function useSelection(list: Picked[]): Selection
export function useSelection<T>(list: T[], keyOf: (row: T) => string): Selection<T>
export function useSelection<T>(list: T[], keyOf: (row: T) => string = pickedKey as unknown as (row: T) => string): Selection<T> {
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<Map<string, T>>(new Map())
  const anchor = useRef<string | null>(null)
  const order = useRef(list)
  order.current = list

  const stop = useCallback(() => {
    setSelecting(false)
    setPicked(new Map())
    anchor.current = null
  }, [])

  useEffect(() => {
    if (!selecting) return
    const onKey = (event: KeyboardEvent) => {
      // A dialog or menu open over the list closes first.
      if (event.key !== 'Escape' || document.querySelector('[role="dialog"], [role="menu"], [role="alertdialog"]')) return
      // Handled: Escape doesn't also go back a page (lib/tv).
      event.preventDefault()
      stop()
    }
    // Capture: before a menu's own Escape closes it (and the check above stops seeing it).
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  }, [selecting, stop])

  const key = useRef(keyOf)
  key.current = keyOf
  const toggle = useCallback((p: T, range = false) => {
    const k = key.current(p)
    // Read now: the updater runs later, once the anchor has moved to `key`.
    const last = anchor.current
    setPicked((current) => {
      const next = new Map(current)
      const keys = order.current.map(key.current)
      const from = last ? keys.indexOf(last) : -1
      const to = keys.indexOf(k)
      if (range && from >= 0 && to >= 0) {
        for (const q of order.current.slice(Math.min(from, to), Math.max(from, to) + 1)) next.set(key.current(q), q)
      } else if (next.has(k)) next.delete(k)
      else next.set(k, p)
      return next
    })
    anchor.current = k
  }, [])

  return useMemo(
    () => ({
      selecting,
      picked: [...picked.values()],
      has: (p: T) => picked.has(key.current(p)),
      toggle,
      start: () => setSelecting(true),
      stop,
      all: () => setPicked(new Map(order.current.map((p) => [key.current(p), p]))),
      clear: () => {
        setPicked(new Map())
        anchor.current = null
      },
    }),
    [selecting, picked, toggle, stop],
  )
}

export type SelectionAction = 'play' | 'next' | 'queue' | 'playlist' | 'favorites' | 'later' | 'watched' | 'unwatched' | 'monitor' | 'unmonitor' | 'offline' | 'refresh' | 'fix' | 'move'

const WATCHABLE = ['movie', 'show', 'season', 'episode', 'video']
const OFFLINE_KINDS = ['movie', 'episode', 'video', 'track', 'show', 'season', 'artist', 'album']

/**
 * What can be done to all of `picked` at once, in the order the bar shows it: only actions that
 * fit every item, and the admin's only where the person runs every item's server.
 */
export function selectionActions(
  picked: Picked[],
  { isAdmin, offline, canMove = () => false }: { isAdmin: (server: string) => boolean; offline: boolean; canMove?: (picked: Picked[]) => boolean },
): SelectionAction[] {
  if (!picked.length) return []
  const every = (test: (p: Picked) => boolean) => picked.every(test)
  const some = (test: (p: Picked) => boolean) => picked.some(test)
  const kinds = (list: string[]) => every((p) => list.includes(p.item.kind))
  const oneServer = every((p) => p.server === picked[0]!.server)
  const admin = every((p) => isAdmin(p.server))
  const actions: SelectionAction[] = []
  if (every((p) => isQueueable(p.item.kind))) actions.push('play', 'next', 'queue')
  // A playlist holds one kind of media (music, films, episodes or videos).
  const media = mediaKind(picked[0]!.item.kind)
  if (oneServer && media && every((p) => mediaKind(p.item.kind) === media)) actions.push('playlist')
  if (oneServer && kinds(builtinKinds)) actions.push('favorites', 'later')
  if (kinds(WATCHABLE) && !some((p) => isMusic(p.item.kind))) {
    if (some((p) => !watchNow(p).watched)) actions.push('watched')
    if (some((p) => watchNow(p).watched || watchNow(p).position > 0)) actions.push('unwatched')
  }
  if (admin && kinds(MONITORED_KINDS)) {
    const states = picked.map((p) => monitoredNow(p.server, p.item))
    if (states.includes(false)) actions.push('monitor')
    if (states.includes(true)) actions.push('unmonitor')
  }
  if (offline && every((p) => p.item.can_download) && kinds(OFFLINE_KINDS)) actions.push('offline')
  if (admin && kinds(['movie', 'show'])) actions.push('refresh', 'fix')
  if (admin && oneServer && canMove(picked)) actions.push('move')
  return actions
}
