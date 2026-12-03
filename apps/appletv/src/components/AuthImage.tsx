import { Image, type ImageStyle, PixelRatio, type StyleProp } from 'react-native'
import { absolute } from '@lithium/core'
import { useSession } from '@/lib/session'

/**
 * An image from the server, which needs the session token. `width` is the width it's drawn at
 * (points): it's fetched at that × the screen's scale (capped at 2), as WebP (tvOS 14+ reads it).
 */
export function AuthImage({ path, width, style }: { path: string; width: number; style: StyleProp<ImageStyle> }) {
  const { server, token } = useSession()
  if (!server) return null
  const pixels = Math.ceil(width * Math.min(2, PixelRatio.get()))
  const sized = `${path}${path.includes('?') ? '&' : '?'}width=${pixels}`
  const headers: Record<string, string> = { Accept: 'image/webp,image/*' }
  if (token) headers.Authorization = `Bearer ${token}`
  return <Image source={{ uri: absolute(server, sized), headers }} style={style} resizeMode="cover" />
}
