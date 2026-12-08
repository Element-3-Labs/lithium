import { useEffect, useRef } from 'react'

/** Screens' own uses of Menu, newest first: one that returns true took the press (the layout goes back otherwise). */
const handlers: { current: () => boolean }[] = []

export const menuTaken = () => handlers.some((h) => h.current())

/** Menu does `handle` first while this screen is up (a slider being adjusted cancels instead of leaving). */
export function useMenuKey(handle: () => boolean) {
  const ref = useRef(handle)
  ref.current = handle
  useEffect(() => {
    handlers.unshift(ref)
    return () => void handlers.splice(handlers.indexOf(ref), 1)
  }, [])
}
