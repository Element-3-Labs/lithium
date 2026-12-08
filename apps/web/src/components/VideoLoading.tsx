import { createPortal } from 'react-dom'

/**
 * The full-screen video player's black, while the next video loads: from one video to the next,
 * the screen stays dark instead of showing the page behind for a moment.
 */
export default function VideoLoading({ title }: { title: string }) {
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black" role="dialog" aria-modal="true" aria-label={`Loading ${title}`} aria-busy="true" data-player>
      <span className="size-10 animate-spin rounded-full border-4 border-white/20 border-t-white" aria-hidden />
    </div>,
    document.body,
  )
}
