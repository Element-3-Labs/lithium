import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'

/**
 * The end of a list that has more: the next page loads as this nears the screen (scrolling, or a
 * D-pad moving focus down), and its button does the same for keyboards, remotes and after an error.
 * Renders nothing once there's no more.
 */
export default function LoadMore({ more, loading, failed = false, onMore }: { more: boolean; loading: boolean; failed?: boolean; onMore: () => void }) {
  const end = useRef<HTMLDivElement>(null)
  const latest = useRef(onMore)
  latest.current = onMore
  // Watched afresh after each page, so a page too short to fill the screen loads the next one.
  useEffect(() => {
    const target = end.current
    if (!more || loading || failed || !target) return
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && latest.current(), { rootMargin: '800px 0px' })
    observer.observe(target)
    return () => observer.disconnect()
  }, [more, loading, failed])
  if (!more) return null
  return (
    <div ref={end} className="flex flex-col items-center gap-2">
      {failed && (
        <p className="text-sm text-danger" role="alert">
          The next titles couldn’t be loaded.
        </p>
      )}
      <Button variant="secondary" size="lg" disabled={loading} onClick={onMore}>
        {loading ? 'Loading…' : failed ? 'Try again' : 'Load more'}
      </Button>
    </div>
  )
}
