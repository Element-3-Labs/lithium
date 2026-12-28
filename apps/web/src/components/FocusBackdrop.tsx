import type { Schemas } from '@lithium/api-client'
import { splitThumbhash } from '@lithium/core'
import { useEffect, useRef, useState } from 'react'
import { ServerImg } from '@/lib/image'
import { cn } from '@/lib/utils'

type Layer = { id: string; url: string; server?: string }

/** How long an image fades in or out. */
const FADE_MS = 250
const IMAGE = 'absolute top-0 right-0 h-[70vh] w-full object-cover transition-opacity duration-[250ms] lg:w-[70%]'

/** One image, shown or faded out; it says when its picture is there (or can't be). */
function BackdropLayer({ layer, shown, onReady }: { layer: Layer; shown: boolean; onReady: (id: string) => void }) {
  return (
    <ServerImg
      server={layer.server}
      src={layer.url}
      width="fill"
      alt=""
      onLoad={() => onReady(layer.id)}
      onError={() => onReady(layer.id)}
      className={cn(IMAGE, shown ? 'opacity-30' : 'opacity-0')}
    />
  )
}

/**
 * Full-page artwork behind content, faded into the background colour; `server` is the item's
 * server. Without artwork, the website's amber glow lights the top-right corner instead.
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
  const { url: address, hash } = splitThumbhash(url)
  const id = url ? `${server ?? ''} ${address}` : null
  // One layer per image, each keeping its element and its loaded picture. The one showing stays
  // until the next has loaded, then they cross-fade: never a gap, never a picture loaded again.
  const [layers, setLayers] = useState<Layer[]>(() => (url && id ? [{ id, url, server }] : []))
  // The layers whose picture is there (or can't be).
  const [ready, setReady] = useState<ReadonlySet<string>>(new Set())
  const markReady = (layer: string) => setReady((now) => (now.has(layer) ? now : new Set(now).add(layer)))
  useEffect(() => {
    if (!url || !id) return
    setLayers((now) => (now.some((l) => l.id === id) ? now : [...now, { id, url, server }]))
  }, [id])
  // The new one there (or none wanted): the others fade out, then go.
  const settled = id === null || ready.has(id)
  const lastShown = useRef<string | null>(settled ? id : null)
  if (settled) lastShown.current = id
  useEffect(() => {
    if (!settled) return
    const timer = setTimeout(() => {
      setLayers((now) => now.filter((l) => l.id === id))
      setReady((now) => new Set([...now].filter((l) => l === id)))
    }, FADE_MS + 50)
    return () => clearTimeout(timer)
  }, [settled, id])
  // Until then the one shown last stays; with none, the new one's blur shows (ServerImg).
  const showing = settled ? id : (lastShown.current ?? (hash ? id : null))

  return (
    <div data-backdrop={isFallback ? 'fallback' : 'page'} className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      {layers.map((layer) => (
        <BackdropLayer key={layer.id} layer={layer} shown={layer.id === showing} onReady={markReady} />
      ))}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,var(--background)_30%,transparent),linear-gradient(to_top,var(--background)_35%,transparent)]" />
      {!url && (
        <>
          <div className="glow absolute -top-[25vh] -right-[10%] h-[60vh] w-[60%] rounded-full transition-opacity duration-[250ms] starting:opacity-0" />
          <div className="grain absolute -top-[25vh] -right-[10%] h-[80vh] w-[70%] [--grain:0.04]" />
        </>
      )}
    </div>
  )
}
