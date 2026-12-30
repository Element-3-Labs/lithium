import { type RefObject, useEffect, useState } from 'react'

/**
 * Long lists build their rows as they come near the screen: `shown` grows by `step` when the
 * `sentinel` (put after the last built row) nears the view, or the `root` scroll box when it scrolls
 * itself. At least `minimum` rows from the start (the playing one, say). Rows built stay built, so
 * the D-pad, Find and dragging keep working on them.
 */
export function useProgressive(total: number, { minimum = 0, step = 150, root }: { minimum?: number; step?: number; root?: RefObject<HTMLElement | null> } = {}) {
  const [count, setCount] = useState(() => Math.max(step, minimum + step / 2))
  // A callback ref: the list may appear later (a panel opening), and the watch starts then.
  const [sentinel, setSentinel] = useState<HTMLLIElement | null>(null)
  useEffect(() => {
    if (minimum >= count) setCount(minimum + step)
  }, [minimum])
  useEffect(() => {
    const element = sentinel
    if (!element || count >= total) return
    const watcher = new IntersectionObserver(([entry]) => entry?.isIntersecting && setCount((c) => c + step), { root: root?.current ?? null, rootMargin: '1500px' })
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [count, total, step, sentinel])
  // `minimum` at once, not a render later: a list opening at a far row finds it.
  return { shown: Math.min(Math.max(count, minimum), total), sentinel: setSentinel }
}

/**
 * Rows off screen skip layout and paint (64 px rows until drawn). They never shrink: undrawn, a row
 * has no minimum height, and a flex column (the queue panel's) squeezed them to nothing, hiding the
 * end of a long list.
 */
export const LIGHT_ROW = 'shrink-0 [content-visibility:auto] [contain-intrinsic-size:auto_64px]'
