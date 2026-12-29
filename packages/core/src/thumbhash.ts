/**
 * A picture's URL as the server gives it, and the ThumbHash it carries (`h`, base64url): a blurred
 * copy to draw until the picture has loaded. `url` comes without it: the same picture keeps the same
 * address, and its place in the caches, once its hash is made. `hash` is plain base64.
 */
export function splitThumbhash<T extends string | null | undefined>(src: T): { url: T; hash: string | null } {
  const found = src?.includes('/api/v1/') ? /[?&]h=([\w-]+)/.exec(src) : null
  if (!found) return { url: src, hash: null }
  const url = src!.replace(found[0], '').replace(/^([^?&]*)&/, '$1?') as T
  const base64 = found[1]!.replace(/-/g, '+').replace(/_/g, '/')
  return { url, hash: base64.padEnd(Math.ceil(base64.length / 4) * 4, '=') }
}
