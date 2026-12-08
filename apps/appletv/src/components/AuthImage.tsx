import { absolute } from '@lithium/core'
import { Image, type ImageStyle } from 'expo-image'
import { PixelRatio, type StyleProp } from 'react-native'
import { useSession } from '@/lib/session'

/**
 * An image from the server, which needs the session token (sent as a header, never in the URL).
 * `width` is the width it's drawn at (points): it's fetched at that × the screen's scale (capped at 2),
 * as WebP (tvOS 14+ reads it). `transition` cross-fades a new image over the one shown, once loaded.
 */
export function AuthImage({ path, width, style, transition, accessibilityLabel }: { path: string | null; width: number; style: StyleProp<ImageStyle>; transition?: number; accessibilityLabel?: string }) {
  const { server, token } = useSession()
  if (!server) return null
  const pixels = Math.ceil(width * Math.min(2, PixelRatio.get()))
  const headers: Record<string, string> = { Accept: 'image/webp,image/*' }
  if (token) headers.Authorization = `Bearer ${token}`
  const source = path ? { uri: absolute(server, `${path}${path.includes('?') ? '&' : '?'}width=${pixels}`), headers } : null
  return <Image source={source} style={style} contentFit="cover" transition={transition} cachePolicy="memory-disk" accessibilityLabel={accessibilityLabel} />
}
