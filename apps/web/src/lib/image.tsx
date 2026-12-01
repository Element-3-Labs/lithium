import { type ComponentProps, forwardRef, useEffect, useState } from 'react'
import { api, entry } from './servers'

/** Blob URLs of server images fetched with a token, keyed by server and path, most recent last. */
const cache = new Map<string, Promise<string>>()
const LIMIT = 400

function fetchImage(server: string, path: string): Promise<string> {
  const id = `${server} ${path}`
  const hit = cache.get(id)
  if (hit) {
    cache.delete(id)
    cache.set(id, hit)
    return hit
  }
  // The server's API client carries its token; images are plain GETs on that server.
  const client = api(server) as unknown as { GET: (path: string, init: { parseAs: 'blob' }) => Promise<{ data?: Blob; response: Response }> }
  const request = client.GET(path, { parseAs: 'blob' }).then(({ data, response }) => {
    if (!response.ok || !data) throw new Error(`image ${response.status}`)
    return URL.createObjectURL(data)
  })
  request.catch(() => cache.delete(id))
  cache.set(id, request)
  if (cache.size > LIMIT) {
    const [oldest, blob] = cache.entries().next().value as [string, Promise<string>]
    cache.delete(oldest)
    void blob.then(URL.revokeObjectURL, () => {})
  }
  return request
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
 * the page's own server (its cookie), a blob fetched with the token from any other.
 */
export function useImageSrc(src: string | null | undefined, server?: string): string | undefined {
  const [resolved, setResolved] = useState<string | undefined>(() => (src && !tokenPath(src, server) ? src : undefined))
  useEffect(() => {
    if (!src) return setResolved(undefined)
    const path = tokenPath(src, server)
    if (!path) return setResolved(src)
    let live = true
    fetchImage(entry(server)!.key, path).then(
      (blob) => live && setResolved(blob),
      () => live && setResolved(undefined),
    )
    return () => {
      live = false
    }
  }, [src, server])
  return resolved
}

/**
 * An `<img>` for server artwork and avatars; `server` is the key of the server it comes from.
 * Renders nothing until it loads from a token server, or once it fails: what's behind it shows.
 */
export const ServerImg = forwardRef<HTMLImageElement, ComponentProps<'img'> & { server?: string }>(function ServerImg({ src, server, onError, ...props }, ref) {
  const resolved = useImageSrc(src, server)
  const [failed, setFailed] = useState<string | undefined>(undefined)
  if (!resolved || failed === resolved) return null
  return (
    <img
      ref={ref}
      src={resolved}
      onError={(event) => {
        setFailed(resolved)
        onError?.(event)
      }}
      {...props}
    />
  )
})
