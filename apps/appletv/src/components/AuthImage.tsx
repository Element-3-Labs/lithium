import { absolute, splitThumbhash } from '@lithium/core'
import { Image, type ImageStyle } from 'expo-image'
import { useEffect, useRef, useState } from 'react'
import { PixelRatio, type StyleProp } from 'react-native'
import { useSession } from '@/lib/session'

/** TMDB's poster widths (an image from a provider, for a title not on the server). */
const TMDB = [154, 185, 342, 500, 780]
/** Tries after a failed load (a busy server answering late, a connection dropped while waking). */
const RETRIES = 2

/**
 * An image from the server, which needs the session token (sent as a header, never in the URL).
 * `width` is the width it's drawn at (points): it's fetched at that × the screen's scale (capped at 2),
 * as WebP (tvOS 14+ reads it). `transition` cross-fades a new image over the one shown, once loaded.
 * Until the first one has loaded, its ThumbHash shows, when `path` carries one.
 * A provider's image (an `https://` URL) goes without the token. A failed load is tried again, twice.
 */
export function AuthImage({ path: given, width, style, transition, blurRadius, accessibilityLabel, onLoad, onFail }: { path: string | null; width: number; style: StyleProp<ImageStyle>; transition?: number; blurRadius?: number; accessibilityLabel?: string; onLoad?: () => void; /** It can't be had, its tries over. */ onFail?: () => void }) {
  const { server, token } = useSession()
  const { url: path, hash } = splitThumbhash(given)
  const [attempt, setAttempt] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    setAttempt(0)
    return () => clearTimeout(timer.current)
  }, [path])
  if (!server) return null
  const pixels = Math.ceil(width * Math.min(2, PixelRatio.get()))
  let source: { uri: string; headers?: Record<string, string> } | null = null
  if (path && /^https?:\/\//.test(path)) {
    const tmdb = /^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:original|w\d+)(\/.*)$/.exec(path)
    source = { uri: tmdb ? `${tmdb[1]}w${TMDB.find((w) => w >= pixels) ?? 780}${tmdb[2]}` : path }
  } else if (path) {
    const headers: Record<string, string> = { Accept: 'image/webp,image/*' }
    if (token) headers.Authorization = `Bearer ${token}`
    source = { uri: absolute(server, `${path}${path.includes('?') ? '&' : '?'}width=${pixels}`), headers }
  }
  return (
    <Image
      key={attempt}
      source={source}
      placeholder={hash ? { thumbhash: hash } : null}
      placeholderContentFit="cover"
      style={style}
      contentFit="cover"
      transition={transition}
      blurRadius={blurRadius}
      cachePolicy="memory-disk"
      accessibilityLabel={accessibilityLabel}
      onLoad={onLoad}
      onError={() => {
        if (attempt < RETRIES) timer.current = setTimeout(() => setAttempt((n) => n + 1), 1000 * (attempt + 1))
        else onFail?.()
      }}
    />
  )
}
