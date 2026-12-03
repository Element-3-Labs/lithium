import type { Schemas } from '@lithium/api-client'
import { useEffect, useRef, useState } from 'react'
import fallback from '@/assets/background.jpg'
import { ServerImg } from '@/lib/image'

type Shown = { url: string; server?: string }

/**
 * Full-page artwork behind content, faded into the background colour; `server` is the item's
 * server. Without artwork, the Lithium background takes its place.
 */
export default function FocusBackdrop({
  item,
  server,
  image,
  fallback: isFallback,
}: {
  item: Schemas['Item'] | null
  server?: string
  /** A provider's artwork (a full URL) instead of the item's. */
  image?: string | null
  /** The layout's: shown on pages without a backdrop of their own. */
  fallback?: boolean
}) {
  const source = item?.backdrop_url ?? item?.poster_url
  const url = image ?? source ?? null
  // Two servers can use the same path for different images.
  const id = url ? `${server ?? ''} ${url}` : null
  // The image being replaced fades out for 200 ms while the new one fades in.
  const [leaving, setLeaving] = useState<Shown | null>(null)
  const last = useRef<Shown | null>(url ? { url, server } : null)
  useEffect(() => {
    const previous = last.current
    if ((previous ? `${previous.server ?? ''} ${previous.url}` : null) === id) return
    setLeaving(previous)
    last.current = url ? { url, server } : null
    const timer = setTimeout(() => setLeaving(null), 200)
    return () => clearTimeout(timer)
  }, [id])

  return (
    <div data-backdrop={isFallback ? 'fallback' : 'page'} className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      {leaving && (
        <ServerImg
          key={`leaving-${leaving.server} ${leaving.url}`}
          server={leaving.server}
          src={leaving.url}
          width="fill"
          alt=""
          className="absolute top-0 right-0 h-[70vh] w-full object-cover opacity-0 transition-opacity duration-200 starting:opacity-30 lg:w-[70%]"
        />
      )}
      {url ? (
        <ServerImg key={id} server={server} src={url} width="fill" alt="" className="absolute top-0 right-0 h-[70vh] w-full object-cover opacity-30 transition-opacity duration-200 starting:opacity-0 lg:w-[70%]" />
      ) : (
        <img key="fallback" src={fallback} alt="" className="absolute top-0 right-0 h-[70vh] w-full object-cover opacity-30 grayscale transition-opacity duration-200 starting:opacity-0 lg:w-[70%]" />
      )}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,var(--background)_30%,transparent),linear-gradient(to_top,var(--background)_35%,transparent)]" />
    </div>
  )
}
