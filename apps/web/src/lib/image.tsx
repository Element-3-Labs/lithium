import { splitThumbhash } from '@lithium/core'
import { type ComponentProps, type CSSProperties, forwardRef, useCallback, useEffect, useRef, useState } from 'react'
import { thumbHashToDataURL } from 'thumbhash'
import { api, entry } from './servers'
import { cn } from './utils'

/** The widths the server resizes to (`metadata/images.rs` `WIDTHS`): a request rounds up to one. */
const WIDTHS = [48, 96, 160, 240, 320, 480, 640, 960, 1280, 1920]
/** TMDB's renditions (`/t/p/w{N}/`). */
const TMDB = [92, 154, 185, 300, 342, 500, 780, 1280]

/** Image pixels for `css` CSS pixels on this screen: its density, capped at 2 (3x screens get 2x). */
export function imageWidth(css: number, density?: number): number {
  const pixels = devicePixels(css, density)
  return WIDTHS.find((w) => w >= pixels) ?? 1920
}

function devicePixels(css: number, density = typeof window === 'undefined' ? 1 : window.devicePixelRatio): number {
  return Math.ceil(css * Math.min(2, Math.max(1, density || 1)))
}

/**
 * `src` asked at the size it's drawn at (`css` CSS pixels) on this screen: a server image gets
 * `width=`, a TMDB one the smallest rendition that covers it; any other URL is left as is.
 */
export function sizedSrc<T extends string | null | undefined>(src: T, css: number, density?: number): T {
  if (!src) return src
  const pixels = devicePixels(css, density)
  const tmdb = src.match(/^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:original|w\d+)(\/.*)$/)
  if (tmdb) return `${tmdb[1]}w${TMDB.find((w) => w >= pixels) ?? 1280}${tmdb[2]}` as T
  // TVmaze has one small rendition (210×295) besides originals of up to 2 MB: it serves up to 320 px.
  if (pixels <= 320 && src.includes('static.tvmaze.com/uploads/images/original_untouched/')) return src.replace('/original_untouched/', '/medium_portrait/') as T
  // Cover Art Archive: front-250, -500 or -1200.
  const caa = src.match(/^(https:\/\/coverartarchive\.org\/.*\/front)(?:-\d+)?$/)
  if (caa) return `${caa[1]}-${pixels <= 250 ? 250 : pixels <= 500 ? 500 : 1200}` as T
  if (!src.includes('/api/v1/')) return src
  // Without its ThumbHash: the same picture keeps the same address, whoever asks.
  const [path, query = ''] = splitThumbhash<string>(src).url.split('?', 2)
  const params = new URLSearchParams(query)
  params.set('width', String(imageWidth(css, density)))
  return `${path}?${params}` as T
}

/** Blob URLs of server images fetched with a token, keyed by server and path, most recent last. */
const cache = new Map<string, Promise<string>>()
/** The same, once fetched: an image shown again has its URL at once, not a render later. */
const ready = new Map<string, string>()
/** How many pictures show each one now: never let go of while shown (WebKit draws it again from the URL when it drops what it decoded). */
const users = new Map<string, number>()
const LIMIT = 400

/**
 * Pictures shown lately (by server and `src`), with the width they were drawn at: on a page shown
 * again (Back), they come back at once at that size instead of measuring, waiting and fading in.
 */
const shown = new Map<string, number>()
const SHOWN = 3000
function remember(id: string, width: number) {
  shown.delete(id)
  shown.set(id, width)
  if (shown.size > SHOWN) shown.delete(shown.keys().next().value!)
}

function fetchImage(server: string, path: string): Promise<string> {
  const id = `${server} ${path}`
  const hit = cache.get(id)
  if (hit) {
    cache.delete(id)
    cache.set(id, hit)
    return hit
  }
  // The server's API client carries its token; images are plain GETs on that server.
  const client = api(server) as unknown as { GET: (path: string, init: { parseAs: 'blob'; headers: Record<string, string> }) => Promise<{ data?: Blob; response: Response }> }
  // WebP when the server can make it: smaller than JPEG for the same picture.
  const request = client.GET(path, { parseAs: 'blob', headers: { Accept: 'image/webp,image/*' } }).then(({ data, response }) => {
    if (!response.ok || !data) throw new Error(`image ${response.status}`)
    const url = URL.createObjectURL(data)
    ready.set(id, url)
    return url
  })
  request.catch(() => cache.delete(id))
  cache.set(id, request)
  if (cache.size > LIMIT) {
    const oldest = [...cache.keys()].find((key) => !users.get(key))
    const blob = oldest && cache.get(oldest)
    if (oldest && blob) {
      cache.delete(oldest)
      ready.delete(oldest)
      void blob.then(URL.revokeObjectURL, () => {})
    }
  }
  return request
}

/** Marks the picture `id` shown until the returned function is called. */
function use(id: string): () => void {
  users.set(id, (users.get(id) ?? 0) + 1)
  return () => {
    const left = (users.get(id) ?? 1) - 1
    if (left) users.set(id, left)
    else users.delete(id)
  }
}

/** The path of `src` on server `key`, when loading it needs that server's token (another origin). */
function tokenPath(src: string, key: string | undefined): string | null {
  const server = entry(key)
  if (!server?.token) return null
  if (src.startsWith('/api/')) return src
  return server.url && src.startsWith(server.url + '/api/') ? src.slice(server.url.length) : null
}

/**
 * The URL to give an `<img>` for an image of server `server` (default: the active one): as is on
 * the page's own server (its cookie), a blob fetched with the token from any other; empty when
 * that one can't be had.
 */
export function useImageSrc(src: string | null | undefined, server?: string): string | undefined {
  const [resolved, setResolved] = useState<string | undefined>(() => {
    const path = src ? tokenPath(src, server) : null
    return path ? ready.get(`${entry(server)!.key} ${path}`) : (src ?? undefined)
  })
  useEffect(() => {
    if (!src) return setResolved(undefined)
    const path = tokenPath(src, server)
    if (!path) return setResolved(src)
    const id = `${entry(server)!.key} ${path}`
    const done = use(id)
    if (ready.has(id)) {
      setResolved(ready.get(id))
      return done
    }
    let live = true
    fetchImage(entry(server)!.key, path).then(
      (blob) => live && setResolved(blob),
      () => live && setResolved(''),
    )
    return () => {
      live = false
      done()
    }
  }, [src, server])
  return resolved
}

/** Blurs made lately (data URLs of about 4 kB), by hash. */
const blurs = new Map<string, string>()
const BLURS = 200
/** Blurs asked for and not made yet, in the page's order. */
const wanted = new Map<symbol, { hash: string; done: (url: string) => void }>()
/** How long blurs may hold a frame (ms): one takes 0.2 ms on a computer, 3 on a TV, and a page has dozens. */
const SLICE = 4

function makeBlurs() {
  const end = performance.now() + SLICE
  for (const [key, { hash, done }] of wanted) {
    wanted.delete(key)
    let url = blurs.get(hash)
    if (url === undefined) {
      try {
        url = thumbHashToDataURL(Uint8Array.from(atob(hash), (c) => c.charCodeAt(0)))
      } catch {
        url = ''
      }
      blurs.set(hash, url)
      if (blurs.size > BLURS) blurs.delete(blurs.keys().next().value!)
    }
    done(url)
    if (performance.now() >= end) break
  }
  if (wanted.size) requestAnimationFrame(makeBlurs)
}

/** A ThumbHash (base64) as a data URL, a few per frame; `null` (the picture is there, or far) asks for none. */
function useBlur(hash: string | null): string | undefined {
  const [made, setMade] = useState<{ hash: string; url: string } | null>(null)
  useEffect(() => {
    if (!hash || blurs.has(hash)) return
    const key = Symbol()
    if (!wanted.size) requestAnimationFrame(makeBlurs)
    wanted.set(key, { hash, done: (url) => setMade({ hash, url }) })
    return () => void wanted.delete(key)
  }, [hash])
  return (hash && (blurs.get(hash) ?? (made?.hash === hash ? made.url : ''))) || undefined
}

/**
 * An `<img>` for server artwork and avatars; `server` is the key of the server it comes from.
 * `width` is the CSS width it's drawn at, so the image is fetched at that size for this screen;
 * `"fill"` measures the box it fills (grids, backdrops) and loads once it has a size.
 * Until it has loaded, its ThumbHash shows in its place, when `src` carries one (else nothing); once
 * it fails, nothing: what's behind it shows.
 */
export const ServerImg = forwardRef<HTMLImageElement, ComponentProps<'img'> & { server?: string; width?: number | 'fill'; /** It can't be had, whether the browser or the token's request failed. */ onFail?: () => void }>(function ServerImg(
  { src: given, server, width, onError, onLoad, onFail, ...props },
  ref,
) {
  const { url: src, hash } = splitThumbhash(given)
  const id = `${server ?? ''} ${src ?? ''}`
  // Shown lately: drawn at once at its last size (see `shown`).
  const [seen] = useState(() => shown.get(id))
  const [box, setBox] = useState(seen ?? 0)
  // Follows the box (the image, or the placeholder before it) when the size comes from the layout.
  const observe = useCallback(
    (element: HTMLElement | null) => {
      if (!element || width !== 'fill' || typeof ResizeObserver === 'undefined') return
      // Only ever a larger size: a shrinking box keeps the image it has.
      const observer = new ResizeObserver(([entry]) => entry && setBox((was) => Math.max(was, Math.round(entry.contentRect.width))))
      observer.observe(element)
      return () => observer.disconnect()
    },
    [width],
  )
  const css = width === 'fill' ? box : width
  const sized = css ? sizedSrc(src, css) : width === 'fill' ? undefined : src
  // Shown only near the screen, and let go of far from it (its box stays): a page of rows mounts hundreds
  // of tiles, and every picture scrolled past stayed decoded (about 1.4 MB a poster on a phone). A long
  // scroll through a large library took the iPhone's web view to 1.5 GB, and iOS killed it. Pages kept
  // out of sight (the phone's page stack) are far from the screen too.
  const [near, setNear] = useState(seen !== undefined)
  /** The picture drawn (its `resolved` URL): its blur is no longer needed. */
  const [loaded, setLoaded] = useState<string | undefined>(undefined)
  /** The box the picture had when let go of: its placeholder keeps it, so nothing moves. */
  const [held, setHeld] = useState<{ width: number; height: number } | null>(null)
  const watching = typeof IntersectionObserver !== 'undefined'
  const watch = useCallback(
    (element: HTMLElement | null) => {
      if (!element || !watching) return
      // Two screens around the window, and (where supported) past the edges of the rows that scroll sideways.
      const options = { rootMargin: '200% 100%', scrollMargin: '0px 100%' } as IntersectionObserverInit
      const observer = new IntersectionObserver(([entry]) => {
        if (!entry) return
        if (!entry.isIntersecting && element instanceof HTMLImageElement) setHeld({ width: entry.boundingClientRect.width, height: entry.boundingClientRect.height })
        setNear(entry.isIntersecting)
        if (!entry.isIntersecting) setLoaded(undefined)
      }, options)
      observer.observe(element)
      return () => observer.disconnect()
    },
    [watching],
  )
  const measure = useCallback(
    (img: HTMLImageElement | null) => {
      if (typeof ref === 'function') ref(img)
      else if (ref) ref.current = img
      const unobserve = observe(img)
      const unwatch = watch(img)
      return () => (unobserve?.(), unwatch?.())
    },
    [ref, observe, watch],
  )
  const waiting = !!sized && !near && watching
  const resolved = useImageSrc(waiting ? undefined : sized, server)
  const [failed, setFailed] = useState<string | undefined>(undefined)
  const gone = resolved === '' || (!!failed && failed === resolved)
  const tell = useRef(onFail)
  tell.current = onFail
  useEffect(() => {
    if (gone) tell.current?.()
  }, [gone])
  const placeholder = useCallback(
    (element: HTMLElement | null) => {
      const unobserve = observe(element)
      const unwatch = watch(element)
      return () => (unobserve?.(), unwatch?.())
    },
    [observe, watch],
  )
  // Only near the screen, and only while the picture isn't there: one that loads first costs nothing.
  const blurUrl = useBlur(waiting || (!!resolved && loaded === resolved) ? null : hash)
  // Fills its box, like the `object-cover` picture to come.
  const blur: CSSProperties | undefined = blurUrl ? { backgroundImage: `url(${blurUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined
  if (gone) return null
  // Measuring, waiting to come near, or fetching: a box (its blur, or empty) takes the image's place.
  // Not an <img>: one without a picture gets a white border in Safari and the desktop app (WebKit).
  if (!resolved) return (width === 'fill' && !css) || waiting || blur ? <span ref={placeholder} aria-hidden data-thumbhash={blur && ''} className={cn('block', props.className)} style={{ ...props.style, ...held, ...blur }} /> : null
  return (
    <img
      ref={measure}
      src={resolved}
      loading={seen === undefined ? 'lazy' : 'eager'}
      // Decoded off the main thread: a picture arriving doesn't hold up a scroll frame. One shown
      // lately is still decoded: drawn with the page rather than a frame after it.
      decoding={seen === undefined ? 'async' : 'auto'}
      onLoad={(event) => {
        if (src) remember(id, width === 'fill' ? box : 0)
        // The blur goes once the picture can be drawn, not a frame before.
        const drawn = () => setLoaded(resolved)
        if (hash) (event.currentTarget.decode?.() ?? Promise.resolve()).then(drawn, drawn)
        onLoad?.(event)
      }}
      onError={(event) => {
        setFailed(resolved)
        onError?.(event)
      }}
      {...props}
      data-thumbhash={blur && ''}
      style={{ ...props.style, ...blur }}
    />
  )
})
