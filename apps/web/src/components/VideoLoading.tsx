import { useEffect } from 'react'
import { createPortal } from 'react-dom'

/**
 * The full-screen video player's black, while the next video loads: from one video to the next,
 * the screen stays dark instead of showing the page behind for a moment. Escape (Back on a TV) closes it, as it does the player.
 */
export default function VideoLoading({ title, onClose }: { title: string; onClose: () => void }) {
  // On the window: the previous player is gone, and the focus with it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      onClose()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black" role="dialog" aria-modal="true" aria-label={`Loading ${title}`} aria-busy="true" data-player>
      <span className="size-10 animate-spin rounded-full border-4 border-white/20 border-t-white" aria-hidden />
    </div>,
    document.body,
  )
}
